#!/usr/bin/env python3
"""Pure-Python Org-mode and Org-roam v1/v2 parser for braindump.

Parses .org files directly from disk without requiring Emacs, org-roam.db,
or external Clojure dependencies.
"""

from __future__ import annotations

import json
import math
import os
import re
import shlex
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Set, Tuple


EXCLUDED_DIRS = {".git", "docs", "docs-md", "scripts", "__pycache__", ".obsidian", "data", ".venv", "web"}
SEE_ALSO_TITLE = "See also (generated)"

# Regex patterns
HEADING_RE = re.compile(r"^(\*+)\s+(.*)$")
DRAWER_BEGIN_RE = re.compile(r"^[ \t]*:([A-Za-z_][A-Za-z0-9_-]*):[ \t]*$")
DRAWER_END_RE = re.compile(r"^[ \t]*:END:[ \t]*$", re.IGNORECASE)
PROP_LINE_RE = re.compile(r"^[ \t]*:([A-Za-z_][A-Za-z0-9_-]*):[ \t]*(.*?)[ \t]*$")
KEYWORD_RE = re.compile(r"^#\+([A-Za-z_][A-Za-z0-9_-]*):[ \t]*(.*?)[ \t]*$")
BLOCK_BEGIN_RE = re.compile(r"^([ \t]*)#\+begin_(\w+)(?:[ \t]+(.*?))?[ \t]*$", re.IGNORECASE)
BLOCK_END_RE = re.compile(r"^[ \t]*#\+end_(\w+)[ \t]*$", re.IGNORECASE)
ORG_LINK_RE = re.compile(r"\[\[([^\[\]]+)\](?:\[([^\[\]]*)\])?\]")

# File-level keywords consumed into metadata / ignored in Markdown body
META_KEYWORDS = {
    "title",
    "date",
    "author",
    "options",
    "filetags",
    "roam_alias",
    "roam_aliases",
    "roam_tags",
    "roam_refs",
    "latex_class",
    "latex_class_options",
    "latex_header",
    "latex_header_extra",
    "startup",
    "language",
    "description",
}


@dataclass(frozen=True)
class OrgLink:
    """Represents a parsed [[target][label]] or [[target]] Org link."""

    kind: str  # "id", "file", "http", "https", "mailto", "other"
    target: str  # target without scheme for id/file; full URL for http(s)
    raw_target: str
    label: Optional[str]
    line_no: int
    in_see_also: bool = False


@dataclass
class OrgDocument:
    """Structured representation of an Org-roam document."""

    rel_path: str  # POSIX relative path from repo root, e.g. "cards/foo.org"
    abs_path: Path
    node_id: Optional[str] = None
    title: str = ""
    date: Optional[str] = None
    author: Optional[str] = None
    aliases: List[str] = field(default_factory=list)
    refs: List[str] = field(default_factory=list)
    tags: List[str] = field(default_factory=list)
    links: List[OrgLink] = field(default_factory=list)
    raw_lines: List[str] = field(default_factory=list)
    body_lines: List[str] = field(default_factory=list)
    see_also_range: Optional[Tuple[int, int]] = None  # (start_idx, end_idx) in raw_lines
    warnings: List[str] = field(default_factory=list)


@dataclass(frozen=True)
class RelatedEntry:
    """A related document entry with provenance sources and optional semantic score."""

    doc: OrgDocument
    sources: Tuple[str, ...]
    score: Optional[float] = None


def normalize_tag_key(value: str) -> str:
    """Normalize a tag, alias, or title for fuzzy lookup (matching org-roam-clj)."""
    return value.strip().lower().replace("_", "-")


def parse_filetags(raw: str) -> List[str]:
    """Parse #+filetags: supporting :a:b:, :a:b, a:b, and space-separated formats."""
    if not raw or not raw.strip():
        return []
    tokens = re.split(r"[:\s]+", raw.strip())
    seen = set()
    result: List[str] = []
    for tok in tokens:
        tok = tok.strip()
        if tok and tok not in seen:
            seen.add(tok)
            result.append(tok)
    return result


def parse_roam_aliases(raw: str) -> List[str]:
    """Parse :ROAM_ALIASES: / :ROAM_ALIAS: / #+ROAM_ALIAS: supporting quoted phrases."""
    if not raw or not raw.strip():
        return []
    try:
        tokens = shlex.split(raw)
    except ValueError:
        tokens = raw.split()
    seen = set()
    result: List[str] = []
    for tok in tokens:
        tok = tok.strip()
        if tok and tok not in seen:
            seen.add(tok)
            result.append(tok)
    return result


def _strip_inline_code(line: str) -> str:
    """Replace ~code~ and =verbatim= spans with spaces so link regex ignores them."""
    # Match Org code/verbatim bounded by start/whitespace/open-punct and end/whitespace/punct
    pattern = re.compile(
        r"(^|[\s(\[{'\"])([~=])([^\s](?:.*?[^\s])?)\2(?=$|[\s.,;:!?)\]}'\"])"
    )
    return pattern.sub(lambda m: m.group(1) + (" " * (len(m.group(0)) - len(m.group(1)))), line)


def _classify_link(raw_target: str) -> Tuple[str, str]:
    """Return (kind, cleaned_target) for a raw Org link target."""
    if raw_target.startswith("id:"):
        return "id", raw_target[3:].strip()
    if raw_target.startswith("file:"):
        return "file", raw_target[5:].strip()
    if raw_target.startswith("https://"):
        return "https", raw_target
    if raw_target.startswith("http://"):
        return "http", raw_target
    if raw_target.startswith("mailto:"):
        return "mailto", raw_target
    return "other", raw_target


def parse_org_file(path: Path, root: Path) -> OrgDocument:
    """Parse a single .org file into an OrgDocument."""
    abs_path = path.resolve()
    rel_path = abs_path.relative_to(root.resolve()).as_posix()
    text = abs_path.read_text(encoding="utf-8")
    raw_lines = text.splitlines()

    doc = OrgDocument(rel_path=rel_path, abs_path=abs_path, raw_lines=raw_lines)

    first_heading_title: Optional[str] = None
    in_drawer = False
    drawer_is_primary = False
    drawer_name = ""
    seen_first_heading = False
    in_block: Optional[str] = None  # lowercase block type when inside #+begin_*
    see_also_start: Optional[int] = None
    see_also_end: Optional[int] = None
    see_also_level: Optional[int] = None
    in_see_also = False

    def add_unique(target_list: List[str], items: Iterable[str]) -> None:
        existing = set(target_list)
        for item in items:
            if item and item not in existing:
                existing.add(item)
                target_list.append(item)

    for idx, line in enumerate(raw_lines):
        line_no = idx + 1

        # Inside a #+begin_* block: pass through verbatim until matching #+end_*
        if in_block is not None:
            m_end = BLOCK_END_RE.match(line)
            if m_end and m_end.group(1).lower() == in_block:
                in_block = None
            doc.body_lines.append(line)
            continue

        # Inside a :PROPERTIES: (or other) drawer
        if in_drawer:
            if DRAWER_END_RE.match(line):
                in_drawer = False
                drawer_is_primary = False
                drawer_name = ""
                continue
            if drawer_name.upper() == "PROPERTIES":
                m_prop = PROP_LINE_RE.match(line)
                if m_prop:
                    key = m_prop.group(1).upper()
                    val = m_prop.group(2).strip()
                    if key == "ID" and (drawer_is_primary or doc.node_id is None):
                        doc.node_id = val
                    elif key in ("ROAM_ALIASES", "ROAM_ALIAS"):
                        add_unique(doc.aliases, parse_roam_aliases(val))
                    elif key == "ROAM_REFS":
                        add_unique(doc.refs, parse_roam_aliases(val))
                    elif key == "ROAM_TAGS":
                        add_unique(doc.tags, parse_filetags(val))
                else:
                    doc.warnings.append(f"{rel_path}:{line_no}: unexpected line inside :PROPERTIES: drawer: {line!r}")
            continue

        # Detect start of :PROPERTIES: drawer (top-level or right under a heading)
        m_drawer = DRAWER_BEGIN_RE.match(line)
        if m_drawer and m_drawer.group(1).upper() == "PROPERTIES":
            in_drawer = True
            drawer_name = "PROPERTIES"
            drawer_is_primary = doc.node_id is None
            continue

        # Detect #+begin_* block
        m_begin = BLOCK_BEGIN_RE.match(line)
        if m_begin:
            in_block = m_begin.group(2).lower()
            doc.body_lines.append(line)
            continue

        # Detect file-level #+KEYWORD: metadata lines
        m_kw = KEYWORD_RE.match(line)
        if m_kw:
            kw = m_kw.group(1).lower()
            val = m_kw.group(2).strip()
            if kw == "title" and not doc.title:
                doc.title = val
            elif kw == "date" and not doc.date:
                doc.date = val
            elif kw == "author" and not doc.author:
                doc.author = val
            elif kw in ("filetags", "roam_tags"):
                add_unique(doc.tags, parse_filetags(val))
            elif kw in ("roam_alias", "roam_aliases"):
                add_unique(doc.aliases, parse_roam_aliases(val))
            elif kw == "roam_refs":
                add_unique(doc.refs, parse_roam_aliases(val))
            if kw in META_KEYWORDS:
                continue

        # Detect headings and See also (generated) boundaries
        m_head = HEADING_RE.match(line)
        if m_head:
            level = len(m_head.group(1))
            heading_text = m_head.group(2).strip()
            if not seen_first_heading:
                seen_first_heading = True
                first_heading_title = heading_text
            if in_see_also and see_also_level is not None and level <= see_also_level:
                see_also_end = idx
                in_see_also = False
            if heading_text == SEE_ALSO_TITLE and see_also_start is None:
                see_also_start = idx
                see_also_level = level
                in_see_also = True

        # Extract Org links from non-code prose lines
        stripped_for_links = _strip_inline_code(line)
        if not re.match(r"^[ \t]*#(?: |\t|$)", stripped_for_links):
            for m_link in ORG_LINK_RE.finditer(stripped_for_links):
                raw_target = m_link.group(1).strip()
                label = m_link.group(2)
                kind, cleaned = _classify_link(raw_target)
                doc.links.append(
                    OrgLink(
                        kind=kind,
                        target=cleaned,
                        raw_target=raw_target,
                        label=label,
                        line_no=line_no,
                        in_see_also=in_see_also,
                    )
                )

        doc.body_lines.append(line)

    if in_drawer:
        doc.warnings.append(f"{rel_path}: unclosed :{drawer_name}: drawer")
    if in_block is not None:
        doc.warnings.append(f"{rel_path}: unclosed #+begin_{in_block} block")

    if see_also_start is not None:
        if see_also_end is None:
            see_also_end = len(raw_lines)
        doc.see_also_range = (see_also_start, see_also_end)

    if not doc.title:
        doc.title = first_heading_title or Path(rel_path).stem

    return doc


def gather_org_files(root: Path) -> List[Path]:
    """Recursively find all .org files under root, skipping generated/hidden dirs."""
    root = root.resolve()
    result: List[Path] = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in EXCLUDED_DIRS and not d.startswith("."))
        for fname in sorted(filenames):
            if fname.endswith(".org"):
                result.append(Path(dirpath) / fname)
    return sorted(result)


def load_semantic_neighbors(path: Path) -> Dict[str, List[Tuple[str, float]]]:
    """Load semantic top-K neighbors from a JSON file matching data/semantic_neighbors.json.

    Returns {} gracefully if path does not exist or has empty neighbors.
    """
    if not path.exists() or not path.is_file():
        return {}
    raw = path.read_text(encoding="utf-8").strip()
    if not raw:
        return {}
    data = json.loads(raw)
    if not isinstance(data, dict):
        return {}
    neighbors = data.get("neighbors")
    if not isinstance(neighbors, dict) or not neighbors:
        return {}

    result: Dict[str, List[Tuple[str, float]]] = {}
    for src_rel, entry in neighbors.items():
        if not isinstance(src_rel, str) or not isinstance(entry, dict):
            continue
        top_k = entry.get("top_k")
        if not isinstance(top_k, list):
            continue
        items: List[Tuple[str, float]] = []
        for item in top_k:
            if not isinstance(item, dict):
                continue
            target_rel = item.get("rel_path")
            raw_score = item.get("score")
            if isinstance(target_rel, str) and target_rel and raw_score is not None:
                try:
                    score = float(raw_score)
                except (TypeError, ValueError):
                    continue
                if math.isfinite(score):
                    items.append((target_rel, score))
        if items:
            result[src_rel] = items
    return result


@dataclass
class VaultIndex:
    """Cross-file index of all parsed Org documents in the vault."""

    root: Path
    docs: List[OrgDocument]
    by_path: Dict[str, OrgDocument]
    by_id: Dict[str, OrgDocument]
    by_key: Dict[str, List[OrgDocument]]
    backlinks: Dict[str, List[OrgDocument]]
    warnings: List[str] = field(default_factory=list)
    semantic_neighbors: Dict[str, List[Tuple[str, float]]] = field(default_factory=dict)

    def resolve_link(self, source_doc: OrgDocument, link: OrgLink) -> Optional[OrgDocument]:
        """Resolve an internal OrgLink (id: or file:) to a target OrgDocument."""
        if link.kind == "id":
            return self.by_id.get(link.target)
        if link.kind == "file":
            source_dir = Path(source_doc.rel_path).parent
            rel = os.path.normpath((source_dir / link.target).as_posix()).replace("\\", "/")
            if rel.startswith("./"):
                rel = rel[2:]
            return self.by_path.get(rel)
        return None

    def related_entries(self, doc: OrgDocument) -> List[RelatedEntry]:
        """Compute related documents with provenance from tags, backlinks, and semantic top-5."""
        docs_by_rel: Dict[str, OrgDocument] = {}
        sources_by_rel: Dict[str, Set[str]] = {}
        scores_by_rel: Dict[str, float] = {}

        # 1. Documents matched by this doc's filetags against other docs' titles/aliases
        for tag in doc.tags:
            key = normalize_tag_key(tag)
            for candidate in self.by_key.get(key, []):
                if candidate.rel_path != doc.rel_path:
                    docs_by_rel[candidate.rel_path] = candidate
                    sources_by_rel.setdefault(candidate.rel_path, set()).add("tag")

        # 2. Documents that link to this doc (backlinks from body, excluding generated See also)
        for src in self.backlinks.get(doc.rel_path, []):
            if src.rel_path != doc.rel_path:
                docs_by_rel[src.rel_path] = src
                sources_by_rel.setdefault(src.rel_path, set()).add("backlink")

        # 3. Semantic top-5 neighbors resolved via self.by_path
        semantic_candidates: Dict[str, Tuple[OrgDocument, float]] = {}
        for target_rel, score in self.semantic_neighbors.get(doc.rel_path, []):
            if target_rel == doc.rel_path:
                continue
            target_doc = self.by_path.get(target_rel)
            if target_doc is None:
                continue
            f_score = float(score)
            if target_rel not in semantic_candidates or f_score > semantic_candidates[target_rel][1]:
                semantic_candidates[target_rel] = (target_doc, f_score)

        top_semantic = sorted(
            semantic_candidates.items(),
            key=lambda item: (-item[1][1], item[1][0].title.lower(), item[0]),
        )[:5]

        for target_rel, (target_doc, f_score) in top_semantic:
            docs_by_rel[target_rel] = target_doc
            sources_by_rel.setdefault(target_rel, set()).add("semantic")
            scores_by_rel[target_rel] = f_score

        entries: List[RelatedEntry] = []
        for rel_path, target_doc in docs_by_rel.items():
            src_set = sources_by_rel[rel_path]
            canonical_sources = tuple(
                src for src in ("tag", "backlink", "semantic") if src in src_set
            )
            score = scores_by_rel.get(rel_path)
            entries.append(RelatedEntry(doc=target_doc, sources=canonical_sources, score=score))

        def _sort_key(entry: RelatedEntry) -> Tuple[int, float, str, str]:
            if "tag" in entry.sources or "backlink" in entry.sources:
                return (0, 0.0, entry.doc.title.lower(), entry.doc.rel_path)
            return (1, -(entry.score or 0.0), entry.doc.title.lower(), entry.doc.rel_path)

        return sorted(entries, key=_sort_key)

    def related_docs(self, doc: OrgDocument) -> List[OrgDocument]:
        """Compute related documents via tags->aliases/titles + incoming backlinks + semantic."""
        return [entry.doc for entry in self.related_entries(doc)]


def build_vault_index(
    root: Path,
    semantic_path: Optional[Path] = None,
    include_semantic: bool = True,
) -> VaultIndex:
    """Parse all .org files under root and build the VaultIndex."""
    root = root.resolve()
    org_paths = gather_org_files(root)
    docs: List[OrgDocument] = []
    by_path: Dict[str, OrgDocument] = {}
    by_id: Dict[str, OrgDocument] = {}
    by_key: Dict[str, List[OrgDocument]] = {}
    warnings: List[str] = []

    for path in org_paths:
        doc = parse_org_file(path, root)
        docs.append(doc)
        by_path[doc.rel_path] = doc
        warnings.extend(doc.warnings)
        if doc.node_id:
            if doc.node_id in by_id:
                warnings.append(
                    f"Duplicate :ID: {doc.node_id} in {doc.rel_path} and {by_id[doc.node_id].rel_path}"
                )
            else:
                by_id[doc.node_id] = doc

        # Register normalized title and aliases for tag-based "See also" lookup
        keys = set()
        if doc.title:
            keys.add(normalize_tag_key(doc.title))
        for alias in doc.aliases:
            keys.add(normalize_tag_key(alias))
        for k in keys:
            by_key.setdefault(k, []).append(doc)

    semantic_neighbors: Dict[str, List[Tuple[str, float]]] = {}
    if include_semantic:
        resolved_semantic = (
            semantic_path
            if semantic_path is not None
            else (root / "data" / "semantic_neighbors.json")
        )
        if resolved_semantic.exists():
            semantic_neighbors = load_semantic_neighbors(resolved_semantic)

    # Compute backlinks from non-generated body links (both id: and file:)
    backlinks: Dict[str, List[OrgDocument]] = {}
    index = VaultIndex(
        root=root,
        docs=docs,
        by_path=by_path,
        by_id=by_id,
        by_key=by_key,
        backlinks=backlinks,
        warnings=warnings,
        semantic_neighbors=semantic_neighbors,
    )

    for doc in docs:
        seen_targets = set()
        for link in doc.links:
            if link.in_see_also:
                continue
            if link.kind not in ("id", "file"):
                continue
            target_doc = index.resolve_link(doc, link)
            if target_doc is None:
                warnings.append(
                    f"{doc.rel_path}:{link.line_no}: unresolved {link.kind}: link {link.raw_target!r}"
                )
            elif target_doc.rel_path != doc.rel_path and target_doc.rel_path not in seen_targets:
                seen_targets.add(target_doc.rel_path)
                backlinks.setdefault(target_doc.rel_path, []).append(doc)

    return index
