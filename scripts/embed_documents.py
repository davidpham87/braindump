#!/usr/bin/env python3
"""Generate EmbeddingGemma 2 document embeddings, clusters, 3D UMAP layout, and BDVB blobs.

Reads all .org files via org_parser.build_vault_index (strictly excluding generated
'See also (generated)' sections to avoid feedback leakage), embeds them in both
clustering and search instruction spaces, computes top-5 cosine neighbors, sweeps
cosine AgglomerativeClustering (k=5..10 by silhouette score), projects to 3D via UMAP,
and writes:
  - data/embeddings_768d.npz
  - data/semantic_neighbors.json
  - docs/graph/blobs/vectors_{128,256,512,768}d_{int8,float16}.bin.gz
  - docs/graph/blobs/vectors_768d_float32.bin.gz
"""

from __future__ import annotations

import argparse
import hashlib
import inspect
import json
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

import numpy as np
from sklearn.cluster import AgglomerativeClustering
from sklearn.decomposition import PCA
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics import silhouette_score

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from org_parser import (  # noqa: E402
    BLOCK_BEGIN_RE,
    BLOCK_END_RE,
    HEADING_RE,
    ORG_LINK_RE,
    SEE_ALSO_TITLE,
    OrgDocument,
    VaultIndex,
    build_vault_index,
    normalize_tag_key,
)
from vector_blob import (  # noqa: E402
    truncate_and_normalize,
    write_bdvb_gz,
)

MODEL_ID = "google/embeddinggemma-2"
ONNX_MODEL_ID = "onnx-community/embeddinggemma-2-ONNX"

ORG_COMMENT_RE = re.compile(r"^[ \t]*#(?:[ \t].*|$)")
PLANNING_RE = re.compile(r"^[ \t]*(?:CLOSED|SCHEDULED|DEADLINE):[ \t]+.*$")

ONNX_FILES = {
    "q8": ("onnx/model_quantized.onnx", "onnx/model_quantized.onnx_data"),
    "q4": ("onnx/model_q4.onnx", "onnx/model_q4.onnx_data"),
    "fp32": ("onnx/model.onnx", "onnx/model.onnx_data"),
}

CLUSTER_PALETTE = [
    "#38bdf8",  # sky cyan
    "#f59e0b",  # amber gold
    "#a78bfa",  # violet
    "#34d399",  # emerald
    "#fb7185",  # rose
    "#60a5fa",  # blue
    "#facc15",  # yellow
    "#f472b6",  # pink
    "#2dd4bf",  # teal
    "#fb923c",  # orange
    "#c084fc",  # purple
    "#4ade80",  # lime green
]

STOP_LABEL_TERMS = {
    "notes",
    "note",
    "read",
    "reading",
    "readings",
    "general",
    "intro",
    "index",
    "todo",
    "none",
    "file",
    "org",
    "https",
    "http",
    "www",
    "com",
    "github",
}

BLOB_SPECS: List[Tuple[int, str]] = [
    (128, "int8"),
    (128, "float16"),
    (256, "int8"),
    (256, "float16"),
    (512, "int8"),
    (512, "float16"),
    (768, "int8"),
    (768, "float16"),
    (768, "float32"),
]


def _unwrap_org_links(line: str) -> str:
    """Replace [[target][label]] -> label (or cleaned target) on non-code lines."""

    def _repl(match: re.Match[str]) -> str:
        raw_target = match.group(1).strip()
        label = match.group(2)
        if label is not None and label.strip():
            return label.strip()
        if raw_target.startswith("file:"):
            return raw_target[5:].strip()
        if raw_target.startswith("id:"):
            return raw_target[3:].strip()
        return raw_target

    return ORG_LINK_RE.sub(_repl, line)


def extract_clean_org_text(doc: OrgDocument) -> str:
    """Extract clean text from doc.body_lines with See also (generated) stripped."""
    out: List[str] = []
    in_block: Optional[str] = None
    in_see_also = False
    see_also_level: Optional[int] = None

    for line in doc.body_lines:
        if in_block is not None:
            m_end = BLOCK_END_RE.match(line)
            if m_end and m_end.group(1).lower() == in_block:
                if in_block == "src" and not in_see_also:
                    out.append("```")
                in_block = None
                continue
            if not in_see_also:
                out.append(line)
            continue

        if in_see_also:
            m_h = HEADING_RE.match(line)
            if m_h and see_also_level is not None and len(m_h.group(1)) <= see_also_level:
                in_see_also = False
            else:
                continue

        m_begin = BLOCK_BEGIN_RE.match(line)
        if m_begin:
            in_block = m_begin.group(2).lower()
            block_args = (m_begin.group(3) or "").strip()
            if in_block == "src":
                lang = block_args.split()[0] if block_args else ""
                out.append(f"```{lang}")
            continue

        if ORG_COMMENT_RE.match(line) or PLANNING_RE.match(line):
            continue

        m_head = HEADING_RE.match(line)
        if m_head:
            level = len(m_head.group(1))
            htext = m_head.group(2).strip()
            if htext == SEE_ALSO_TITLE:
                in_see_also = True
                see_also_level = level
                continue
            out.append(f"{'#' * level} {_unwrap_org_links(htext)}")
            continue

        out.append(_unwrap_org_links(line))

    collapsed: List[str] = []
    for ln in out:
        stripped = ln.rstrip()
        if stripped == "" and (not collapsed or collapsed[-1] == ""):
            continue
        collapsed.append(stripped)
    while collapsed and collapsed[-1] == "":
        collapsed.pop()
    return "\n".join(collapsed)


def make_excerpt(clean_text: str, title: str, max_chars: int = 600) -> str:
    """Create a readable multi-line plain-text excerpt from cleaned document text."""
    lines: List[str] = []
    in_fence = False
    title_norm = title.strip().lower()
    for raw_ln in clean_text.splitlines():
        s = raw_ln.strip()
        if s.startswith("```"):
            in_fence = not in_fence
            continue
        if in_fence or not s:
            continue
        if s.startswith("#"):
            heading = re.sub(r"[ \t]+", " ", s.lstrip("#")).strip()
            if not lines and heading.lower() == title_norm:
                continue
            if heading:
                lines.append(heading)
        else:
            # Strip simple LaTeX wrapper environments for cleaner UI display
            if s.startswith(("\\begin{", "\\end{", "\\footnotesize")):
                continue
            s = re.sub(r"\\paragraph\{([^}]+)\}", r"\1:", s)
            s = re.sub(r"\\(?:emph|textbf|textit)\{([^}]+)\}", r"\1", s)
            s = re.sub(r"^[-+*]\s+(?:\[[ Xx-]\]\s+)?", "• ", s)
            s = re.sub(r"[ \t]+", " ", s).strip()
            if s:
                lines.append(s)

    joined = "\n".join(lines).strip()
    if len(joined) <= max_chars:
        return joined
    cut = joined[:max_chars].rsplit(" ", 1)[0].strip()
    if not cut:
        cut = joined[:max_chars].strip()
    return f"{cut}..."


def resolve_doc_url(root: Path, rel_path: str) -> Optional[str]:
    """Return relative URL from docs/graph/ to compiled HTML page if it exists on disk."""
    if rel_path == "README.org":
        return "../" if (root / "docs" / "index.html").exists() else None
    if rel_path == "decks/index.org":
        return "../decks/" if (root / "docs" / "decks" / "index.html").exists() else None
    stem_path = Path(rel_path).with_suffix("")
    candidate = root / "docs" / stem_path / "index.html"
    if candidate.exists():
        return f"../{stem_path.as_posix()}/"
    return None


def doc_category(rel_path: str) -> str:
    """Return doc category ('cards', 'decks', 'blog', or 'root')."""
    if "/" not in rel_path:
        return "root"
    return Path(rel_path).parts[0]


def format_clustering_prompt(doc: OrgDocument, clean_body: str) -> str:
    tags = ", ".join(doc.tags) if doc.tags else "none"
    return f"task: clustering | query: {doc.title}\nTags: {tags}\n\n{clean_body}"


def format_search_prompt(doc: OrgDocument, clean_body: str) -> str:
    title = doc.title.strip() if doc.title and doc.title.strip() else "none"
    return f"title: {title} | text: {clean_body}"


def compute_content_hash(clustering_prompt: str, search_prompt: str) -> str:
    """Compute a deterministic SHA-256 hex digest for a document's embedding inputs."""
    payload = f"{clustering_prompt}\x00{search_prompt}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def encode_onnx(
    texts: Sequence[str],
    onnx_dtype: str = "q8",
    max_tokens: int = 2048,
    label: str = "texts",
    initial_vectors: Optional[np.ndarray] = None,
    initial_done: Optional[np.ndarray] = None,
    on_checkpoint: Optional[Any] = None,
) -> np.ndarray:
    """Encode texts using onnx-community/embeddinggemma-2-ONNX via CPUExecutionProvider."""
    import onnxruntime as ort
    from huggingface_hub import hf_hub_download
    from tokenizers import Tokenizer

    model_file, data_file = ONNX_FILES[onnx_dtype]
    tok_path = hf_hub_download(ONNX_MODEL_ID, "tokenizer.json")
    model_path = hf_hub_download(ONNX_MODEL_ID, model_file)
    hf_hub_download(ONNX_MODEL_ID, data_file)

    tok = Tokenizer.from_file(tok_path)
    tok.enable_truncation(max_length=max_tokens)

    sess_opts = ort.SessionOptions()
    sess = ort.InferenceSession(model_path, sess_options=sess_opts, providers=["CPUExecutionProvider"])
    input_names = {inp.name for inp in sess.get_inputs()}

    empty_feats = np.zeros((0, 512), dtype=np.float32)
    vectors = (
        initial_vectors.astype(np.float32, copy=True)
        if initial_vectors is not None
        else np.zeros((len(texts), 768), dtype=np.float32)
    )
    done = (
        initial_done.astype(bool, copy=True)
        if initial_done is not None
        else np.zeros((len(texts),), dtype=bool)
    )

    t0 = time.perf_counter()
    total_tokens = 0
    for idx, text in enumerate(texts):
        if done[idx]:
            continue
        enc = tok.encode(text)
        total_tokens += len(enc.ids)
        feeds: Dict[str, np.ndarray] = {
            "input_ids": np.asarray([enc.ids], dtype=np.int64),
            "attention_mask": np.asarray([enc.attention_mask], dtype=np.int64),
        }
        if "image_features" in input_names:
            feeds["image_features"] = empty_feats
        if "video_features" in input_names:
            feeds["video_features"] = empty_feats
        if "audio_features" in input_names:
            feeds["audio_features"] = empty_feats

        emb = sess.run(["sentence_embedding"], feeds)[0][0]
        if np.isnan(emb).any():
            raise ValueError(f"NaN detected in ONNX embedding at doc index {idx}")
        norm = float(np.linalg.norm(emb))
        if norm > 0.0:
            emb = emb / norm
        vectors[idx] = emb.astype(np.float32)
        done[idx] = True

        if (idx + 1) % 15 == 0 or (idx + 1) == len(texts):
            if on_checkpoint is not None:
                on_checkpoint(vectors, done)
            elapsed = time.perf_counter() - t0
            print(
                f"  [{label}] {int(done.sum())}/{len(texts)} docs "
                f"({total_tokens} new tokens, {elapsed:.1f}s)",
                flush=True,
            )

    if on_checkpoint is not None:
        on_checkpoint(vectors, done)
    return truncate_and_normalize(vectors, 768)


def encode_sentence_transformers(
    texts: Sequence[str],
    max_tokens: int = 2048,
    label: str = "texts",
) -> np.ndarray:
    """Encode texts using official google/embeddinggemma-2 with selective text-only loading."""
    import torch
    from sentence_transformers import SentenceTransformer

    dtype = torch.bfloat16 if torch.cuda.is_available() else torch.float32
    model = SentenceTransformer(
        MODEL_ID,
        model_kwargs={
            "config_kwargs": {"vision_config": None, "audio_config": None},
            "torch_dtype": dtype,
        },
    )
    model.max_seq_length = max_tokens
    t0 = time.perf_counter()
    vecs = model.encode(
        list(texts),
        batch_size=8,
        normalize_embeddings=True,
        show_progress_bar=False,
        convert_to_numpy=True,
    ).astype(np.float32)
    elapsed = time.perf_counter() - t0
    print(f"  [{label}] encoded {len(texts)} docs in {elapsed:.1f}s via SentenceTransformer")
    if np.isnan(vecs).any():
        raise ValueError("NaN detected in SentenceTransformer embeddings")
    return truncate_and_normalize(vecs, 768)


def _spherical_kmeans_ward_init(vecs: np.ndarray, k: int, max_iter: int = 100) -> np.ndarray:
    """Cluster unit-norm vectors using Spherical K-Means seeded from Ward linkage."""
    init_labels = AgglomerativeClustering(
        n_clusters=k, metric="euclidean", linkage="ward"
    ).fit_predict(vecs)
    centroids = np.zeros((k, vecs.shape[1]), dtype=np.float32)
    for c in range(k):
        mask = init_labels == c
        s = vecs[mask].mean(axis=0)
        norm = float(np.linalg.norm(s))
        centroids[c] = s / norm if norm > 0.0 else vecs[0]

    labels = init_labels
    for _ in range(max_iter):
        labels = np.argmax(vecs @ centroids.T, axis=1)
        new_centroids = np.zeros_like(centroids)
        for c in range(k):
            mask = labels == c
            if mask.any():
                s = vecs[mask].mean(axis=0)
                norm = float(np.linalg.norm(s))
                new_centroids[c] = s / norm if norm > 0.0 else centroids[c]
            else:
                new_centroids[c] = centroids[c]
        if np.allclose(centroids, new_centroids, atol=1e-6):
            centroids = new_centroids
            break
        centroids = new_centroids
    return labels.astype(np.int32)


def cluster_embeddings(
    vecs: np.ndarray,
    forced_k: Optional[int] = None,
) -> Tuple[np.ndarray, int, Dict[int, float]]:
    """Cluster L2-normalized vectors using Spherical K-Means (Ward-seeded) sweeping k=5..10."""
    n = vecs.shape[0]
    if n <= 2:
        return np.zeros((n,), dtype=np.int32), 1, {}

    scores: Dict[int, float] = {}
    if forced_k is not None:
        k = max(2, min(forced_k, n - 1))
        labels = _spherical_kmeans_ward_init(vecs, k)
        scores[k] = round(float(silhouette_score(vecs, labels, metric="cosine")), 4)
        return labels, k, scores

    best_k = 5
    best_score = -2.0
    best_labels: Optional[np.ndarray] = None
    for k in range(5, min(11, n)):
        labels = _spherical_kmeans_ward_init(vecs, k)
        sil = float(silhouette_score(vecs, labels, metric="cosine"))
        scores[k] = round(sil, 4)
        if sil > best_score:
            best_score = sil
            best_k = k
            best_labels = labels

    assert best_labels is not None
    return best_labels, best_k, scores


def _pretty_term(term: str) -> str:
    acronyms = {
        "clj": "Clojure",
        "cljs": "ClojureScript",
        "cljc": "CLJC",
        "org": "Org",
        "ml": "ML",
        "ai": "AI",
        "gpu": "GPU",
        "cpu": "CPU",
        "api": "API",
        "cli": "CLI",
        "css": "CSS",
        "sql": "SQL",
        "jna": "JNA",
        "ethz": "ETHZ",
        "msds": "MSDS",
        "edx": "edX",
        "r": "R",
        "hpc": "HPC",
        "unix": "UNIX",
    }
    clean = term.replace("_", " ").replace("-", " ").strip()
    parts = []
    for word in clean.split():
        low = word.lower()
        if low in acronyms:
            parts.append(acronyms[low])
        elif "." in word:
            parts.append(word)
        else:
            parts.append(word.capitalize())
    return " ".join(parts)


def build_clusters_metadata(
    docs: Sequence[OrgDocument],
    clean_bodies: Sequence[str],
    clustering_vecs: np.ndarray,
    raw_labels: np.ndarray,
) -> Tuple[np.ndarray, List[Dict[str, Any]]]:
    """Remap cluster IDs deterministically by size and generate human-readable labels."""
    unique_raw = sorted(set(int(x) for x in raw_labels))
    n = len(docs)

    # Compute TF-IDF over title + tags + clean body for cluster keyword extraction
    corpus = [
        f"{d.title} {' '.join(d.tags)} {body}" for d, body in zip(docs, clean_bodies)
    ]
    vec = TfidfVectorizer(
        stop_words="english",
        max_features=800,
        ngram_range=(1, 2),
        token_pattern=r"(?u)\b[a-zA-Z][a-zA-Z0-9_.-]{1,}\b",
    )
    tfidf = vec.fit_transform(corpus).toarray()
    feature_names = vec.get_feature_names_out()

    # Global tag document frequency for lift scoring
    tag_df: Dict[str, int] = {}
    for d in docs:
        for t in set(normalize_tag_key(x) for x in d.tags):
            tag_df[t] = tag_df.get(t, 0) + 1

    # Compute initial cluster stats to sort deterministically (largest first, then medoid)
    raw_info: List[Tuple[int, int, int, List[int]]] = []
    for raw_c in unique_raw:
        members = [i for i, lbl in enumerate(raw_labels) if int(lbl) == raw_c]
        centroid = np.mean(clustering_vecs[members], axis=0)
        cnorm = float(np.linalg.norm(centroid))
        if cnorm > 0.0:
            centroid = centroid / cnorm
        sims = clustering_vecs[members] @ centroid
        medoid_id = members[int(np.argmax(sims))]
        raw_info.append((raw_c, -len(members), medoid_id, members))

    raw_info.sort(key=lambda item: (item[1], item[2]))
    remap = {item[0]: new_id for new_id, item in enumerate(raw_info)}
    remapped = np.array([remap[int(x)] for x in raw_labels], dtype=np.int32)

    clusters_meta: List[Dict[str, Any]] = []
    used_labels: Set[str] = set()
    generic_label_words = STOP_LABEL_TERMS | {
        "book",
        "talk",
        "tool",
        "tools",
        "tags",
        "tag",
        "clj-db",
        "clj db",
        "first-blog-ticket",
        "first blog ticket",
        "how",
        "just",
    }

    for new_id, (raw_c, _, medoid_id, members) in enumerate(raw_info):
        member_set = set(members)
        non_members = [i for i in range(n) if i not in member_set]

        # Score tags by cluster lift, strongly preferring tags shared by >=2 docs in cluster
        cluster_tag_counts: Dict[str, int] = {}
        for i in members:
            for t in set(normalize_tag_key(x) for x in docs[i].tags):
                if t not in generic_label_words and len(t) > 1:
                    cluster_tag_counts[t] = cluster_tag_counts.get(t, 0) + 1

        ranked_tags: List[Tuple[int, float, str]] = []
        for t, cnt in cluster_tag_counts.items():
            lift = (cnt / len(members)) * np.log((n + 1.0) / (tag_df.get(t, 1) + 0.5))
            ranked_tags.append((1 if cnt > 1 else 0, float(lift), t))
        ranked_tags.sort(key=lambda x: (-x[0], -x[1], x[2]))

        # Score TF-IDF terms by difference between inside-cluster mean and outside-cluster mean
        in_mean = tfidf[members].mean(axis=0)
        out_mean = tfidf[non_members].mean(axis=0) if non_members else np.zeros_like(in_mean)
        diff = in_mean - 0.65 * out_mean
        top_tfidf_idx = np.argsort(-diff)

        chosen_terms: List[str] = []
        seen_norm: Set[str] = set()

        def _add_term(raw_term: str) -> None:
            norm = raw_term.lower().replace("_", " ").replace("-", " ").strip()
            if not norm or norm in generic_label_words:
                return
            toks = norm.split()
            if any(len(tok) < 2 and tok != "r" for tok in toks):
                return
            if len(toks) > 1 and len(set(toks)) == 1:
                return
            for ex in seen_norm:
                if norm == ex or norm in ex.split() or ex in norm.split():
                    return
            seen_norm.add(norm)
            chosen_terms.append(_pretty_term(raw_term))

        # Take up to 2 multi-member tags first
        for shared, _, tag_key in ranked_tags:
            if len(chosen_terms) >= 2 or not shared:
                break
            _add_term(tag_key)

        # Fill remaining slots from distinctive TF-IDF keywords (before single-doc tags)
        for idx_term in top_tfidf_idx[:25]:
            if len(chosen_terms) >= 2:
                break
            term = str(feature_names[idx_term])
            if diff[idx_term] <= 0:
                break
            _add_term(term)

        # Fallback to single-doc tags if still < 2 terms
        for _, _, tag_key in ranked_tags:
            if len(chosen_terms) >= 2:
                break
            _add_term(tag_key)

        if len(members) == 1:
            label = docs[medoid_id].title
        elif chosen_terms:
            if len(chosen_terms) >= 2:
                label = f"{chosen_terms[0]} & {chosen_terms[1]}"
            else:
                label = chosen_terms[0]
        else:
            label = docs[medoid_id].title

        if label in used_labels:
            label = f"{label} ({docs[medoid_id].title})"
        used_labels.add(label)

        clusters_meta.append(
            {
                "id": new_id,
                "label": label,
                "color": CLUSTER_PALETTE[new_id % len(CLUSTER_PALETTE)],
                "count": len(members),
                "centroid_doc_id": int(medoid_id),
            }
        )

    return remapped, clusters_meta


def project_3d(vecs: np.ndarray) -> np.ndarray:
    """Project vectors to 3D via UMAP (cosine metric), centered and scaled to [-10, 10]."""
    n = vecs.shape[0]
    coords: np.ndarray
    if n >= 5:
        try:
            import umap

            reducer = umap.UMAP(
                n_components=3,
                metric="cosine",
                random_state=42,
                n_neighbors=min(10, n - 1),
                min_dist=0.15,
            )
            coords = reducer.fit_transform(vecs).astype(np.float32)
        except Exception as exc:
            print(f"Warning: UMAP failed ({exc}), falling back to PCA(3)", file=sys.stderr)
            coords = PCA(n_components=3, random_state=42).fit_transform(vecs).astype(np.float32)
    else:
        coords = PCA(n_components=min(3, n, vecs.shape[1]), random_state=42).fit_transform(vecs)
        if coords.shape[1] < 3:
            pad = np.zeros((n, 3 - coords.shape[1]), dtype=np.float32)
            coords = np.hstack([coords, pad])

    coords = coords - coords.mean(axis=0, keepdims=True)
    max_abs = float(np.max(np.abs(coords))) if coords.size else 1.0
    if max_abs > 0.0:
        coords = coords * (9.5 / max_abs)
    return coords.astype(np.float32)


def compute_doc_relations(
    index: VaultIndex,
    docs: Sequence[OrgDocument],
    sim_matrix: np.ndarray,
    top_k: int = 5,
) -> Tuple[List[List[int]], List[List[List[Any]]], List[List[Dict[str, Any]]]]:
    """Compute existing_links, semantic_top5, and merged_links for all docs."""
    path_to_id = {d.rel_path: idx for idx, d in enumerate(docs)}
    n = len(docs)

    all_existing: List[List[int]] = []
    all_sem_top5: List[List[List[Any]]] = []
    all_merged: List[List[Dict[str, Any]]] = []

    for i, doc in enumerate(docs):
        # 1. Existing tag + backlink relations matching VaultIndex.related_docs (tag+backlink)
        tag_ids: Set[int] = set()
        for tag in doc.tags:
            key = normalize_tag_key(tag)
            for cand in index.by_key.get(key, []):
                j = path_to_id.get(cand.rel_path)
                if j is not None and j != i:
                    tag_ids.add(j)

        backlink_ids: Set[int] = set()
        for src in index.backlinks.get(doc.rel_path, []):
            j = path_to_id.get(src.rel_path)
            if j is not None and j != i:
                backlink_ids.add(j)

        existing_union = sorted(
            tag_ids | backlink_ids,
            key=lambda j: (docs[j].title.lower(), docs[j].rel_path),
        )
        all_existing.append(existing_union)

        # 2. Semantic top-K neighbors (excluding self)
        candidates = [j for j in range(n) if j != i]
        candidates.sort(
            key=lambda j: (-float(sim_matrix[i, j]), docs[j].title.lower(), docs[j].rel_path)
        )
        top_neighbors = candidates[:top_k]
        sem_top5 = [[int(j), round(float(sim_matrix[i, j]), 4)] for j in top_neighbors]
        all_sem_top5.append(sem_top5)
        sem_ids = set(top_neighbors)

        # 3. Merged links: existing first, then pure semantic sorted by score desc
        merged_ids = sorted(
            tag_ids | backlink_ids | sem_ids,
            key=lambda j: (
                0 if (j in tag_ids or j in backlink_ids) else 1,
                0.0 if (j in tag_ids or j in backlink_ids) else -float(sim_matrix[i, j]),
                docs[j].title.lower(),
                docs[j].rel_path,
            ),
        )
        merged_list: List[Dict[str, Any]] = []
        for j in merged_ids:
            sources: List[str] = []
            if j in tag_ids:
                sources.append("tag")
            if j in backlink_ids:
                sources.append("backlink")
            if j in sem_ids:
                sources.append("semantic")
            merged_list.append(
                {
                    "id": int(j),
                    "sources": sources,
                    "score": round(float(sim_matrix[i, j]), 4),
                }
            )
        all_merged.append(merged_list)

    return all_existing, all_sem_top5, all_merged


def run_pipeline(
    root: Path,
    backend: str = "onnx",
    onnx_dtype: str = "q8",
    max_tokens: int = 2048,
    forced_clusters: Optional[int] = None,
    top_k: int = 5,
    from_npz: bool = False,
    skip_blobs: bool = False,
    space: str = "all",
    force: bool = False,
) -> Dict[str, Any]:
    """Run the full document embedding, clustering, projection, and blob export pipeline."""
    t_start = time.perf_counter()
    root = root.resolve()

    sig = inspect.signature(build_vault_index)
    if "include_semantic" in sig.parameters:
        index = build_vault_index(root, include_semantic=False)
    else:
        index = build_vault_index(root)

    docs = index.docs
    n = len(docs)
    print(f"Loaded {n} Org documents (warnings: {len(index.warnings)}).", flush=True)

    clean_bodies = [extract_clean_org_text(doc) for doc in docs]
    clustering_prompts = [format_clustering_prompt(doc, body) for doc, body in zip(docs, clean_bodies)]
    search_prompts = [format_search_prompt(doc, body) for doc, body in zip(docs, clean_bodies)]
    expected_hashes = [
        compute_content_hash(cp, sp) for cp, sp in zip(clustering_prompts, search_prompts)
    ]

    data_dir = root / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    npz_path = data_dir / "embeddings_768d.npz"
    ckpt_path = data_dir / ".embed_checkpoint.npz"
    expected_paths = [d.rel_path for d in docs]

    if from_npz:
        if not npz_path.exists():
            raise FileNotFoundError(f"--from-npz requested but {npz_path} does not exist")
        npz = np.load(npz_path, allow_pickle=False)
        saved_paths = list(npz["rel_paths"].tolist())
        if saved_paths != expected_paths:
            raise ValueError("rel_paths in embeddings_768d.npz do not match current vault docs")
        clustering_768 = truncate_and_normalize(npz["clustering_768"], 768)
        search_768 = truncate_and_normalize(npz["search_768"], 768)
        if "content_hashes" not in npz.files:
            np.savez(
                npz_path,
                rel_paths=np.array(expected_paths),
                content_hashes=np.array(expected_hashes, dtype="<U64"),
                clustering_768=clustering_768.astype(np.float32),
                search_768=search_768.astype(np.float32),
            )
            print(f"Backfilled content_hashes in {npz_path}.", flush=True)
        t_embed = 0.0
        print(f"Loaded cached 768d embeddings from {npz_path}.", flush=True)
    else:
        t_emb0 = time.perf_counter()
        c_vecs = np.zeros((n, 768), dtype=np.float32)
        c_done = np.zeros((n,), dtype=bool)
        s_vecs = np.zeros((n, 768), dtype=np.float32)
        s_done = np.zeros((n,), dtype=bool)

        reused_from_npz = 0
        need_npz_save = False
        if not force and npz_path.exists():
            npz = np.load(npz_path, allow_pickle=False)
            saved_paths = list(npz["rel_paths"].tolist())
            saved_c = truncate_and_normalize(npz["clustering_768"], 768)
            saved_s = truncate_and_normalize(npz["search_768"], 768)
            if "content_hashes" in npz.files:
                saved_hashes = [str(h) for h in npz["content_hashes"].tolist()]
            elif saved_paths == expected_paths:
                saved_hashes = list(expected_hashes)
                need_npz_save = True
            else:
                saved_hashes = [""] * len(saved_paths)

            cache_map: Dict[str, Tuple[str, np.ndarray, np.ndarray]] = {
                p: (h, saved_c[i], saved_s[i])
                for i, (p, h) in enumerate(zip(saved_paths, saved_hashes))
            }
            for i, (rel_path, chash) in enumerate(zip(expected_paths, expected_hashes)):
                entry = cache_map.get(rel_path)
                if entry is not None and entry[0] == chash:
                    c_vecs[i] = entry[1]
                    s_vecs[i] = entry[2]
                    c_done[i] = True
                    s_done[i] = True
                    reused_from_npz += 1
            if saved_paths != expected_paths:
                need_npz_save = True

        if not force and bool(c_done.all()) and bool(s_done.all()):
            print(f"All {n} docs matched cached content hashes (0 re-embedded).", flush=True)
            clustering_768 = truncate_and_normalize(c_vecs, 768)
            search_768 = truncate_and_normalize(s_vecs, 768)
            if need_npz_save:
                np.savez(
                    npz_path,
                    rel_paths=np.array(expected_paths),
                    content_hashes=np.array(expected_hashes, dtype="<U64"),
                    clustering_768=clustering_768.astype(np.float32),
                    search_768=search_768.astype(np.float32),
                )
        else:
            if reused_from_npz > 0:
                print(
                    f"Reusing {reused_from_npz}/{n} cached embeddings; "
                    f"{n - reused_from_npz} doc(s) require inference.",
                    flush=True,
                )

            if backend == "onnx":
                if not force and ckpt_path.exists():
                    ckpt = np.load(ckpt_path, allow_pickle=False)
                    if (
                        list(ckpt["rel_paths"].tolist()) == expected_paths
                        and str(ckpt["onnx_dtype"].item()) == onnx_dtype
                        and int(ckpt["max_tokens"].item()) == max_tokens
                    ):
                        ck_c = np.array(ckpt["clustering_768"], dtype=np.float32)
                        ck_cdone = np.array(ckpt["clustering_done"], dtype=bool)
                        ck_s = np.array(ckpt["search_768"], dtype=np.float32)
                        ck_sdone = np.array(ckpt["search_done"], dtype=bool)
                        for i in range(n):
                            if not c_done[i] and ck_cdone[i]:
                                c_vecs[i] = ck_c[i]
                                c_done[i] = True
                            if not s_done[i] and ck_sdone[i]:
                                s_vecs[i] = ck_s[i]
                                s_done[i] = True
                        print(
                            f"Resuming from checkpoint ({int(c_done.sum())}/{n} clustering, "
                            f"{int(s_done.sum())}/{n} search).",
                            flush=True,
                        )

                def _save_ckpt() -> None:
                    tmp_path = data_dir / ".embed_checkpoint.tmp.npz"
                    np.savez(
                        tmp_path,
                        rel_paths=np.array(expected_paths),
                        onnx_dtype=np.array(onnx_dtype),
                        max_tokens=np.array(max_tokens, dtype=np.int32),
                        clustering_768=c_vecs.astype(np.float32),
                        clustering_done=c_done,
                        search_768=s_vecs.astype(np.float32),
                        search_done=s_done,
                    )
                    tmp_path.replace(ckpt_path)

                pending_c = int((~c_done).sum())
                pending_s = int((~s_done).sum())
                print(
                    f"Encoding {pending_c} clustering / {pending_s} search pending docs "
                    f"with {ONNX_MODEL_ID} ({onnx_dtype}, max_tokens={max_tokens}, space={space})...",
                    flush=True,
                )
                if space in ("all", "clustering") and not bool(c_done.all()):
                    def _ckpt_c(vecs: np.ndarray, done: np.ndarray) -> None:
                        c_vecs[:] = vecs
                        c_done[:] = done
                        _save_ckpt()

                    c_vecs = encode_onnx(
                        clustering_prompts,
                        onnx_dtype=onnx_dtype,
                        max_tokens=max_tokens,
                        label="clustering",
                        initial_vectors=c_vecs,
                        initial_done=c_done,
                        on_checkpoint=_ckpt_c,
                    )
                    c_done[:] = True
                    _save_ckpt()

                if space in ("all", "search") and not bool(s_done.all()):
                    def _ckpt_s(vecs: np.ndarray, done: np.ndarray) -> None:
                        s_vecs[:] = vecs
                        s_done[:] = done
                        _save_ckpt()

                    s_vecs = encode_onnx(
                        search_prompts,
                        onnx_dtype=onnx_dtype,
                        max_tokens=max_tokens,
                        label="search",
                        initial_vectors=s_vecs,
                        initial_done=s_done,
                        on_checkpoint=_ckpt_s,
                    )
                    s_done[:] = True
                    _save_ckpt()

                if not (bool(c_done.all()) and bool(s_done.all())):
                    elapsed = time.perf_counter() - t_emb0
                    print(
                        f"Partial checkpoint saved ({int(c_done.sum())}/{n} clustering, "
                        f"{int(s_done.sum())}/{n} search) in {elapsed:.2f}s.",
                        flush=True,
                    )
                    return {
                        "num_docs": n,
                        "partial": True,
                        "clustering_done": int(c_done.sum()),
                        "search_done": int(s_done.sum()),
                        "embed_seconds": elapsed,
                    }

                clustering_768 = truncate_and_normalize(c_vecs, 768)
                search_768 = truncate_and_normalize(s_vecs, 768)
            elif backend == "sentence-transformers":
                pending_c_idx = [i for i in range(n) if not c_done[i]]
                pending_s_idx = [i for i in range(n) if not s_done[i]]
                print(
                    f"Encoding {len(pending_c_idx)} clustering / {len(pending_s_idx)} search docs "
                    f"with {MODEL_ID} (SentenceTransformer, max_tokens={max_tokens})...",
                    flush=True,
                )
                if pending_c_idx:
                    c_new = encode_sentence_transformers(
                        [clustering_prompts[i] for i in pending_c_idx],
                        max_tokens=max_tokens,
                        label="clustering",
                    )
                    for pos, orig_idx in enumerate(pending_c_idx):
                        c_vecs[orig_idx] = c_new[pos]
                if pending_s_idx:
                    s_new = encode_sentence_transformers(
                        [search_prompts[i] for i in pending_s_idx],
                        max_tokens=max_tokens,
                        label="search",
                    )
                    for pos, orig_idx in enumerate(pending_s_idx):
                        s_vecs[orig_idx] = s_new[pos]
                clustering_768 = truncate_and_normalize(c_vecs, 768)
                search_768 = truncate_and_normalize(s_vecs, 768)
            else:
                raise ValueError(f"Unsupported backend: {backend!r}")

            np.savez(
                npz_path,
                rel_paths=np.array(expected_paths),
                content_hashes=np.array(expected_hashes, dtype="<U64"),
                clustering_768=clustering_768.astype(np.float32),
                search_768=search_768.astype(np.float32),
            )
            if ckpt_path.exists():
                ckpt_path.unlink()
            print(f"Saved {npz_path} in {time.perf_counter() - t_emb0:.2f}s total embedding time.", flush=True)
        t_embed = time.perf_counter() - t_emb0

    # Cosine similarity matrix on 768d clustering vectors
    sim_matrix = np.clip(clustering_768 @ clustering_768.T, -1.0, 1.0)

    # Clustering + deterministic cluster labels
    raw_labels, chosen_k, sweep_scores = cluster_embeddings(clustering_768, forced_k=forced_clusters)
    cluster_ids, clusters_meta = build_clusters_metadata(docs, clean_bodies, clustering_768, raw_labels)
    print(f"Cluster sweep silhouette scores: {sweep_scores} -> chosen k={chosen_k}")
    for c in clusters_meta:
        centroid_title = docs[c["centroid_doc_id"]].title
        print(f"  Cluster {c['id']}: {c['label']!r} ({c['count']} docs, color={c['color']}, centroid={centroid_title!r})")

    # 3D UMAP projection
    coords_3d = project_3d(clustering_768)

    # Relations
    existing_links, semantic_top5, merged_links = compute_doc_relations(
        index, docs, sim_matrix, top_k=top_k
    )

    generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    # Build docs metadata list (exact schema expected by vector_search.js & app.js)
    cluster_label_by_id = {c["id"]: c["label"] for c in clusters_meta}
    docs_meta: List[Dict[str, Any]] = []
    for i, doc in enumerate(docs):
        clean_body = clean_bodies[i]
        docs_meta.append(
            {
                "id": i,
                "rel_path": doc.rel_path,
                "md_path": f"docs-md/{Path(doc.rel_path).with_suffix('.md').as_posix()}",
                "url": resolve_doc_url(root, doc.rel_path),
                "title": doc.title,
                "category": doc_category(doc.rel_path),
                "tags": list(doc.tags),
                "aliases": list(doc.aliases),
                "excerpt": make_excerpt(clean_body, doc.title),
                "char_count": len(clean_body),
                "cluster": int(cluster_ids[i]),
                "pos3d": [round(float(v), 4) for v in coords_3d[i]],
                "existing_links": existing_links[i],
                "semantic_top5": semantic_top5[i],
                "merged_links": merged_links[i],
            }
        )

    # Write data/semantic_neighbors.json
    neighbors_dict: Dict[str, Any] = {}
    for i, doc in enumerate(docs):
        c_id = int(cluster_ids[i])
        neighbors_dict[doc.rel_path] = {
            "cluster_id": c_id,
            "cluster_label": cluster_label_by_id[c_id],
            "top_k": [
                {
                    "rel_path": docs[j].rel_path,
                    "title": docs[j].title,
                    "score": score,
                }
                for j, score in semantic_top5[i]
            ],
        }

    clusters_dict = {
        str(c["id"]): {
            **c,
            "centroid_rel_path": docs[c["centroid_doc_id"]].rel_path,
        }
        for c in clusters_meta
    }

    semantic_json = {
        "model": MODEL_ID,
        "onnx_model": ONNX_MODEL_ID,
        "backend": backend,
        "dim": 768,
        "top_k": top_k,
        "generated_at": generated_at,
        "clusters": clusters_dict,
        "neighbors": neighbors_dict,
    }
    sem_path = data_dir / "semantic_neighbors.json"
    sem_path.write_text(
        json.dumps(semantic_json, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Saved {sem_path}.")

    # Write all 9 BDVB gzipped blobs
    blob_report: List[Dict[str, Any]] = []
    if not skip_blobs:
        blobs_dir = root / "docs" / "graph" / "blobs"
        blobs_dir.mkdir(parents=True, exist_ok=True)
        for dim, dtype in BLOB_SPECS:
            blob_meta = {
                "model": MODEL_ID,
                "onnx_model": ONNX_MODEL_ID,
                "backend": backend,
                "dim": dim,
                "dtype": dtype,
                "top_k": top_k,
                "generated_at": generated_at,
                "clusters": clusters_meta,
                "docs": docs_meta,
            }
            fname = f"vectors_{dim}d_{dtype}.bin.gz"
            out_file = blobs_dir / fname
            gz_bytes, raw_bytes = write_bdvb_gz(
                out_file,
                meta=blob_meta,
                search_vectors=search_768,
                clustering_vectors=clustering_768,
                dim=dim,
                dtype=dtype,
            )
            blob_report.append(
                {
                    "file": fname,
                    "dim": dim,
                    "dtype": dtype,
                    "gzip_bytes": gz_bytes,
                    "raw_bytes": raw_bytes,
                }
            )
            print(f"  Wrote {out_file.relative_to(root)}: {gz_bytes:,} bytes gz ({raw_bytes:,} bytes raw)")

    total_time = time.perf_counter() - t_start
    print(f"Completed full pipeline in {total_time:.2f}s.")
    return {
        "num_docs": n,
        "embed_seconds": t_embed,
        "total_seconds": total_time,
        "chosen_k": chosen_k,
        "sweep_scores": sweep_scores,
        "clusters": clusters_meta,
        "blobs": blob_report,
    }


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Embed braindump Org-roam notes with EmbeddingGemma 2 and export BDVB blobs."
    )
    parser.add_argument("--root", type=Path, default=Path("."), help="Repository root directory")
    parser.add_argument(
        "--backend",
        choices=["onnx", "sentence-transformers"],
        default="onnx",
        help="Embedding inference backend",
    )
    parser.add_argument(
        "--onnx-dtype",
        choices=["q8", "q4", "fp32"],
        default="q8",
        help="ONNX quantization variant (default: q8)",
    )
    parser.add_argument(
        "--max-tokens",
        type=int,
        default=2048,
        help="Maximum input sequence length in tokens (up to 8192)",
    )
    parser.add_argument(
        "--clusters",
        type=int,
        default=None,
        help="Optional fixed cluster count (default: auto-sweep 5..10 by cosine silhouette)",
    )
    parser.add_argument("--top-k", type=int, default=5, help="Semantic neighbors per document")
    parser.add_argument(
        "--from-npz",
        action="store_true",
        help="Reuse existing data/embeddings_768d.npz instead of running inference",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Force full re-embedding ignoring cached content hashes",
    )
    parser.add_argument(
        "--skip-blobs",
        action="store_true",
        help="Skip writing docs/graph/blobs/vectors_*.bin.gz",
    )
    parser.add_argument(
        "--space",
        choices=["all", "clustering", "search"],
        default="all",
        help="Which embedding space(s) to compute (supports checkpoint resume)",
    )
    args = parser.parse_args(argv)

    if not (1 <= args.max_tokens <= 8192):
        parser.error("--max-tokens must be between 1 and 8192")

    run_pipeline(
        root=args.root,
        backend=args.backend,
        onnx_dtype=args.onnx_dtype,
        max_tokens=args.max_tokens,
        forced_clusters=args.clusters,
        top_k=args.top_k,
        from_npz=args.from_npz,
        skip_blobs=args.skip_blobs,
        space=args.space,
        force=args.force,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
