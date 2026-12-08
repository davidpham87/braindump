#!/usr/bin/env python3
"""Unit, artifact-integrity, and JS/Python cross-language tests for embeddings & BDVB blobs."""

from __future__ import annotations

import gzip
import io
import json
import lzma
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from scripts.org_parser import gather_org_files  # noqa: E402

try:
    import numpy as np

    HAS_NUMPY = True
except ImportError:
    np = None  # type: ignore[assignment]
    HAS_NUMPY = False

try:
    import brotli
    import zstandard
    from scripts import vector_blob

    HAS_VECTOR_BLOB = True
except ImportError:
    brotli = None  # type: ignore[assignment]
    zstandard = None  # type: ignore[assignment]
    vector_blob = None  # type: ignore[assignment]
    HAS_VECTOR_BLOB = False

ALL_DIMS = (128, 256, 512, 768)
ALL_DTYPES = ("float32", "float16", "int8")
ALL_COMPRESSORS = ("raw", "gzip", "zlib", "brotli", "zstd", "lzma")
EXPECTED_BLOB_SPECS = (
    (128, "int8"),
    (128, "float16"),
    (256, "int8"),
    (256, "float16"),
    (512, "int8"),
    (512, "float16"),
    (768, "int8"),
    (768, "float16"),
    (768, "float32"),
)
EXPECTED_GRAPH_FILES = (
    "index.html",
    "styles.css",
    "app.js",
    "vector_search.js",
    "umap.js",
    "umap_worker.js",
)


def _deterministic_unit_vectors(num_docs: int, dim: int, seed: int) -> "np.ndarray":
    rng = np.random.default_rng(seed)
    mat = rng.standard_normal((num_docs, dim)).astype(np.float32)
    return vector_blob.truncate_and_normalize(mat, dim)


@unittest.skipUnless(
    HAS_NUMPY and HAS_VECTOR_BLOB,
    "Requires numpy, brotli, and zstandard installed (e.g., .venv/bin/python)",
)
class TestVectorBlob(unittest.TestCase):
    def test_truncate_and_normalize_guarantees_unit_norm_across_dims(self) -> None:
        raw_2d = np.random.default_rng(7).normal(0.0, 5.0, size=(12, 768)).astype(np.float32)
        for dim in ALL_DIMS:
            out = vector_blob.truncate_and_normalize(raw_2d, dim)
            self.assertEqual(out.shape, (12, dim))
            self.assertEqual(out.dtype, np.float32)
            self.assertTrue(np.isfinite(out).all())
            norms = np.linalg.norm(out, axis=1)
            np.testing.assert_allclose(norms, np.ones(12, dtype=np.float32), atol=1e-5)

            vec_1d = vector_blob.truncate_and_normalize(raw_2d[0], dim)
            self.assertEqual(vec_1d.shape, (dim,))
            self.assertAlmostEqual(float(np.linalg.norm(vec_1d)), 1.0, places=5)

        # Zero vectors remain zero without NaNs
        zeros = np.zeros((3, 768), dtype=np.float32)
        z_out = vector_blob.truncate_and_normalize(zeros, 256)
        self.assertEqual(z_out.shape, (3, 256))
        self.assertTrue(np.all(z_out == 0.0))

        z_1d = vector_blob.truncate_and_normalize(zeros[0], 128)
        self.assertEqual(z_1d.shape, (128,))
        self.assertTrue(np.all(z_1d == 0.0))

        # Empty (0, 768) matrix
        empty = np.zeros((0, 768), dtype=np.float32)
        self.assertEqual(vector_blob.truncate_and_normalize(empty, 128).shape, (0, 128))

        # Error cases
        with self.assertRaises(ValueError):
            vector_blob.truncate_and_normalize(raw_2d, 0)
        with self.assertRaises(ValueError):
            vector_blob.truncate_and_normalize(raw_2d, 1024)
        with self.assertRaises(ValueError):
            vector_blob.truncate_and_normalize(np.zeros((2, 2, 4), dtype=np.float32), 2)

    def test_bdvb_roundtrip_all_dims_and_dtypes(self) -> None:
        num_docs = 9
        base_search = _deterministic_unit_vectors(num_docs, 768, seed=101)
        base_cluster = _deterministic_unit_vectors(num_docs, 768, seed=202)
        tol_map = {"float32": 1e-6, "float16": 1e-3, "int8": 1.5e-2}

        for dim in ALL_DIMS:
            exp_search = vector_blob.truncate_and_normalize(base_search, dim)
            exp_cluster = vector_blob.truncate_and_normalize(base_cluster, dim)
            for dtype in ALL_DTYPES:
                meta = {
                    "dim": dim,
                    "dtype": dtype,
                    "docs": [{"id": i, "title": f"Doc {i}"} for i in range(num_docs)],
                }
                payload = vector_blob.encode_bdvb(
                    meta=meta,
                    search_vectors=base_search,
                    clustering_vectors=base_cluster,
                    dim=dim,
                    dtype=dtype,
                )
                self.assertEqual(len(payload) % 4, 0)

                dec = vector_blob.decode_bdvb(payload)
                self.assertEqual(dec["header"]["version"], 1)
                self.assertEqual(dec["header"]["flags"], 3)
                self.assertEqual(dec["header"]["num_docs"], num_docs)
                self.assertEqual(dec["header"]["dim"], dim)
                self.assertEqual(dec["header"]["dtype"], dtype)
                self.assertEqual(dec["meta"], meta)
                self.assertEqual(dec["raw_bytes"], len(payload))

                s_dec = dec["search_vectors"]
                c_dec = dec["clustering_vectors"]
                self.assertIsNotNone(s_dec)
                self.assertIsNotNone(c_dec)
                self.assertEqual(s_dec.shape, (num_docs, dim))
                self.assertEqual(c_dec.shape, (num_docs, dim))
                self.assertTrue(np.isfinite(s_dec).all())
                self.assertTrue(np.isfinite(c_dec).all())

                norm_atol = 1e-3 if dtype == "float16" else 1e-5
                np.testing.assert_allclose(np.linalg.norm(s_dec, axis=1), 1.0, atol=norm_atol)
                np.testing.assert_allclose(np.linalg.norm(c_dec, axis=1), 1.0, atol=norm_atol)

                cos_s = np.sum(exp_search * s_dec, axis=1)
                cos_c = np.sum(exp_cluster * c_dec, axis=1)
                min_cos = 1.0 - tol_map[dtype]
                self.assertTrue(
                    bool(np.all(cos_s >= min_cos)),
                    f"{dim}d {dtype} search cosine too low: {cos_s.min()}",
                )
                self.assertTrue(
                    bool(np.all(cos_c >= min_cos)),
                    f"{dim}d {dtype} clustering cosine too low: {cos_c.min()}",
                )

    def test_bdvb_odd_sizes_padding_partial_flags_and_errors(self) -> None:
        # Exercise all metadata pad residues (0..3) and odd matrix sizes (3x5, 1x3, 7x13, 5x1)
        for num_docs, dim, tag_pad in [(3, 5, "a"), (1, 3, "ab"), (7, 13, "abc"), (5, 1, "abcd")]:
            s_vecs = _deterministic_unit_vectors(num_docs, dim, seed=11 + dim)
            c_vecs = _deterministic_unit_vectors(num_docs, dim, seed=31 + num_docs)
            meta = {"tag": tag_pad, "num_docs": num_docs}

            for dtype in ALL_DTYPES:
                # Dual blocks
                payload = vector_blob.encode_bdvb(meta, s_vecs, c_vecs, dim=dim, dtype=dtype)
                self.assertEqual(len(payload) % 4, 0)
                dec = vector_blob.decode_bdvb(payload)
                self.assertEqual(dec["header"]["dim"], dim)
                self.assertEqual(dec["header"]["num_docs"], num_docs)
                self.assertEqual(dec["meta"], meta)

                # Direct pack/unpack
                blk = vector_blob.pack_vector_block(c_vecs, dtype)
                self.assertEqual(len(blk) % 4, 0)
                unpacked, next_off = vector_blob.unpack_vector_block(blk, 0, num_docs, dim, dtype)
                self.assertEqual(next_off, len(blk))
                self.assertEqual(unpacked.shape, (num_docs, dim))
                self.assertTrue(np.isfinite(unpacked).all())

        # Partial flags: search-only, clustering-only, metadata-only
        s_only = _deterministic_unit_vectors(2, 5, seed=7)
        p_search = vector_blob.decode_bdvb(
            vector_blob.encode_bdvb({"only": "search"}, search_vectors=s_only, dim=5, dtype="int8")
        )
        self.assertEqual(p_search["header"]["flags"], 1)
        self.assertIsNotNone(p_search["search_vectors"])
        self.assertIsNone(p_search["clustering_vectors"])

        p_cluster = vector_blob.decode_bdvb(
            vector_blob.encode_bdvb(
                {"only": "cluster"}, clustering_vectors=s_only, dim=5, dtype="float16"
            )
        )
        self.assertEqual(p_cluster["header"]["flags"], 2)
        self.assertIsNone(p_cluster["search_vectors"])
        self.assertIsNotNone(p_cluster["clustering_vectors"])

        p_meta = vector_blob.decode_bdvb(
            vector_blob.encode_bdvb({"only": "meta", "docs": []}, dim=128, dtype="float32")
        )
        self.assertEqual(p_meta["header"]["flags"], 0)
        self.assertIsNone(p_meta["search_vectors"])
        self.assertIsNone(p_meta["clustering_vectors"])

        # Malformed payloads & unaligned unpack offset
        valid = vector_blob.encode_bdvb({"ok": True}, search_vectors=s_only, dim=5, dtype="float32")
        with self.assertRaises(ValueError):
            vector_blob.decode_bdvb(b"BAD!" + valid[4:])
        with self.assertRaises(ValueError):
            vector_blob.decode_bdvb(valid[:10])
        with self.assertRaises(ValueError):
            vector_blob.decode_bdvb(valid[:-4])
        with self.assertRaises(ValueError):
            vector_blob.decode_bdvb(valid + b"\x00\x00\x00\x00")
        with self.assertRaises(ValueError):
            vector_blob.unpack_vector_block(b"\x00" * 16, 2, 1, 2, "float32")

    def test_compress_bytes_all_six_algorithms(self) -> None:
        s_vecs = _deterministic_unit_vectors(6, 128, seed=42)
        c_vecs = _deterministic_unit_vectors(6, 128, seed=43)
        payload = vector_blob.encode_bdvb(
            {"test": "compressors"}, search_vectors=s_vecs, clustering_vectors=c_vecs, dim=128, dtype="int8"
        )

        decoders = {
            "raw": lambda b: b,
            "gzip": gzip.decompress,
            "zlib": zlib.decompress,
            "brotli": brotli.decompress,
            "zstd": lambda b: zstandard.ZstdDecompressor().decompress(b),
            "lzma": lzma.decompress,
        }

        for algo in ALL_COMPRESSORS:
            compressed = vector_blob.compress_bytes(payload, algo)
            self.assertGreater(len(compressed), 0)
            roundtrip = decoders[algo](compressed)
            self.assertEqual(roundtrip, payload, f"Roundtrip mismatch for compressor {algo}")

        # Deterministic gzip output (mtime=0)
        gz1 = vector_blob.compress_bytes(payload, "gzip")
        gz2 = vector_blob.compress_bytes(payload, "gzip")
        self.assertEqual(gz1, gz2)

        with self.assertRaises(ValueError):
            vector_blob.compress_bytes(payload, "unknown-algo")

    def test_write_and_read_bdvb_gz_roundtrip(self) -> None:
        s_vecs = _deterministic_unit_vectors(4, 256, seed=99)
        c_vecs = _deterministic_unit_vectors(4, 256, seed=100)
        meta = {"docs": [{"id": i} for i in range(4)]}

        with tempfile.TemporaryDirectory() as tmp:
            gz_path = Path(tmp) / "nested" / "test.bin.gz"
            gz_len, raw_len = vector_blob.write_bdvb_gz(
                gz_path, meta=meta, search_vectors=s_vecs, clustering_vectors=c_vecs, dim=256, dtype="int8"
            )
            self.assertEqual(gz_path.stat().st_size, gz_len)
            self.assertLess(gz_len, raw_len)

            dec_gz = vector_blob.read_bdvb_gz(gz_path)
            self.assertTrue(dec_gz["was_gzipped"])
            self.assertEqual(dec_gz["compressed_bytes"], gz_len)
            self.assertEqual(dec_gz["raw_bytes"], raw_len)
            self.assertEqual(dec_gz["meta"], meta)

            raw_path = Path(tmp) / "test.bin"
            raw_path.write_bytes(gzip.decompress(gz_path.read_bytes()))
            dec_raw = vector_blob.read_bdvb_gz(raw_path)
            self.assertFalse(dec_raw["was_gzipped"])
            self.assertEqual(dec_raw["raw_bytes"], raw_len)
            self.assertEqual(dec_raw["meta"], meta)


class TestGeneratedArtifacts(unittest.TestCase):
    def _expected_doc_count(self) -> int:
        count = len(gather_org_files(REPO_ROOT))
        self.assertGreaterEqual(count, 75)
        return count

    @unittest.skipUnless(HAS_NUMPY, "Requires numpy installed (e.g., .venv/bin/python)")
    def test_embeddings_768d_npz_valid(self) -> None:
        expected_n = self._expected_doc_count()
        npz_path = REPO_ROOT / "data" / "embeddings_768d.npz"
        self.assertTrue(npz_path.exists(), f"Missing {npz_path}")

        npz = np.load(npz_path, allow_pickle=False)
        for key in ("rel_paths", "content_hashes", "clustering_768", "search_768"):
            self.assertIn(key, npz.files)

        rel_paths = list(npz["rel_paths"].tolist())
        content_hashes = [str(h) for h in npz["content_hashes"].tolist()]
        self.assertEqual(len(rel_paths), expected_n)
        self.assertEqual(len(set(rel_paths)), expected_n)
        self.assertEqual(len(content_hashes), expected_n)
        self.assertTrue(all(len(h) == 64 for h in content_hashes))

        for key in ("clustering_768", "search_768"):
            mat = npz[key]
            self.assertEqual(mat.shape, (expected_n, 768))
            self.assertTrue(np.isfinite(mat).all(), f"Non-finite values in {key}")
            norms = np.linalg.norm(mat, axis=1)
            np.testing.assert_allclose(norms, np.ones(expected_n, dtype=mat.dtype), atol=1e-4)

    @unittest.skipUnless(HAS_NUMPY, "Requires numpy installed (e.g., .venv/bin/python)")
    def test_incremental_embedding_reuses_unchanged_docs(self) -> None:
        from scripts import embed_documents

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            notes = [
                ("a.org", "id-a", "Alpha", "First note on functional programming."),
                ("b.org", "id-b", "Beta", "Second note on statistical traps."),
                ("c.org", "id-c", "Gamma", "Third note on DevOps tooling."),
                ("d.org", "id-d", "Delta", "Fourth note on graph algorithms."),
                ("e.org", "id-e", "Epsilon", "Fifth note on Clojure macros."),
                ("f.org", "id-f", "Zeta", "Sixth note on ONNX inference."),
            ]
            for fname, uid, title, body in notes:
                (root / fname).write_text(
                    f":PROPERTIES:\n:ID: {uid}\n:END:\n#+TITLE: {title}\n\n* {title}\n{body}\n",
                    encoding="utf-8",
                )

            data_dir = root / "data"
            data_dir.mkdir(parents=True)
            expected_paths = sorted(n[0] for n in notes)
            c_vecs = _deterministic_unit_vectors(len(notes), 768, seed=101)
            s_vecs = _deterministic_unit_vectors(len(notes), 768, seed=202)
            # Build exact content hashes via embed_documents helper
            from scripts.org_parser import build_vault_index

            idx = build_vault_index(root, include_semantic=False)
            hashes = []
            for doc in idx.docs:
                clean = embed_documents.extract_clean_org_text(doc)
                cp = embed_documents.format_clustering_prompt(doc, clean)
                sp = embed_documents.format_search_prompt(doc, clean)
                hashes.append(embed_documents.compute_content_hash(cp, sp))

            np.savez(
                data_dir / "embeddings_768d.npz",
                rel_paths=np.array(expected_paths),
                content_hashes=np.array(hashes, dtype="<U64"),
                clustering_768=c_vecs,
                search_768=s_vecs,
            )

            buf = io.StringIO()
            old_stdout = sys.stdout
            sys.stdout = buf
            try:
                res = embed_documents.run_pipeline(
                    root=root,
                    forced_clusters=2,
                    skip_blobs=True,
                )
            finally:
                sys.stdout = old_stdout

            self.assertIn("matched cached content hashes (0 re-embedded)", buf.getvalue())
            self.assertEqual(res["num_docs"], len(notes))
            self.assertTrue((data_dir / "semantic_neighbors.json").exists())

    def test_semantic_neighbors_json_valid(self) -> None:
        expected_n = self._expected_doc_count()
        sem_path = REPO_ROOT / "data" / "semantic_neighbors.json"
        self.assertTrue(sem_path.exists(), f"Missing {sem_path}")
        data = json.loads(sem_path.read_text(encoding="utf-8"))

        clusters = data.get("clusters", {})
        neighbors = data.get("neighbors", {})
        self.assertEqual(len(neighbors), expected_n)
        self.assertGreaterEqual(len(clusters), 2)

        total_cluster_docs = 0
        for cid, cinfo in clusters.items():
            self.assertEqual(str(cinfo["id"]), str(cid))
            self.assertTrue(cinfo["label"])
            self.assertRegex(cinfo["color"], r"^#[0-9a-fA-F]{6}$")
            total_cluster_docs += int(cinfo["count"])
        self.assertEqual(total_cluster_docs, expected_n)

        all_paths = set(neighbors.keys())
        for rel_path, entry in neighbors.items():
            cid = str(entry["cluster_id"])
            self.assertIn(cid, clusters)
            self.assertEqual(entry["cluster_label"], clusters[cid]["label"])
            top_k = entry["top_k"]
            self.assertEqual(len(top_k), 5, f"{rel_path} should have 5 neighbors")
            seen_targets = set()
            prev_score = 1.1
            for item in top_k:
                target = item["rel_path"]
                self.assertNotEqual(target, rel_path, f"Self-neighbor in {rel_path}")
                self.assertIn(target, all_paths, f"Unknown neighbor {target}")
                self.assertNotIn(target, seen_targets, f"Duplicate neighbor {target} in {rel_path}")
                seen_targets.add(target)
                self.assertTrue(item["title"])
                score = float(item["score"])
                self.assertTrue(-1.0 <= score <= 1.0, f"Out-of-range score {score}")
                self.assertLessEqual(score, prev_score + 1e-6)
                prev_score = score

    @unittest.skipUnless(
        HAS_NUMPY and HAS_VECTOR_BLOB,
        "Requires numpy, brotli, and zstandard installed (e.g., .venv/bin/python)",
    )
    def test_all_nine_bdvb_blobs_valid(self) -> None:
        expected_n = self._expected_doc_count()
        blobs_dir = REPO_ROOT / "docs" / "graph" / "blobs"
        graph_dir = REPO_ROOT / "docs" / "graph"

        for dim, dtype in EXPECTED_BLOB_SPECS:
            blob_path = blobs_dir / f"vectors_{dim}d_{dtype}.bin.gz"
            self.assertTrue(blob_path.exists(), f"Missing blob {blob_path}")

            dec = vector_blob.read_bdvb_gz(blob_path)
            self.assertTrue(dec["was_gzipped"])
            hdr = dec["header"]
            self.assertEqual(hdr["version"], 1)
            self.assertEqual(hdr["flags"], 3)
            self.assertEqual(hdr["num_docs"], expected_n)
            self.assertEqual(hdr["dim"], dim)
            self.assertEqual(hdr["dtype"], dtype)

            norm_atol = 1e-3 if dtype == "float16" else 1e-5
            for vec_key in ("search_vectors", "clustering_vectors"):
                mat = dec[vec_key]
                self.assertIsNotNone(mat)
                self.assertEqual(mat.shape, (expected_n, dim))
                self.assertTrue(np.isfinite(mat).all(), f"Non-finite in {blob_path.name} {vec_key}")
                np.testing.assert_allclose(np.linalg.norm(mat, axis=1), 1.0, atol=norm_atol)

            meta = dec["meta"]
            self.assertEqual(meta["dim"], dim)
            self.assertEqual(meta["dtype"], dtype)
            cluster_ids = {int(c["id"]) for c in meta["clusters"]}
            docs = meta["docs"]
            self.assertEqual(len(docs), expected_n)

            for idx, doc in enumerate(docs):
                self.assertEqual(doc["id"], idx)
                self.assertIn(doc["cluster"], cluster_ids)
                pos3d = doc["pos3d"]
                self.assertEqual(len(pos3d), 3)
                for coord in pos3d:
                    self.assertTrue(np.isfinite(coord))
                    self.assertLessEqual(abs(float(coord)), 10.01)

                url = doc["url"]
                if url is not None:
                    self.assertIsInstance(url, str)
                    target_html = (graph_dir / url / "index.html").resolve()
                    self.assertTrue(
                        target_html.exists(),
                        f"{blob_path.name} doc {doc['rel_path']} url {url!r} missing {target_html}",
                    )

                self.assertEqual(len(doc["semantic_top5"]), 5)
                for n_id, n_score in doc["semantic_top5"]:
                    self.assertNotEqual(n_id, idx)
                    self.assertTrue(0 <= n_id < expected_n)
                    self.assertTrue(-1.0 <= float(n_score) <= 1.0)

    def test_benchmark_json_and_markdown_valid(self) -> None:
        expected_n = self._expected_doc_count()
        bench_path = REPO_ROOT / "docs" / "graph" / "blobs" / "benchmark.json"
        md_path = REPO_ROOT / "docs" / "graph" / "BENCHMARK.md"
        self.assertTrue(bench_path.exists(), f"Missing {bench_path}")
        self.assertTrue(md_path.exists(), f"Missing {md_path}")

        data = json.loads(bench_path.read_text(encoding="utf-8"))
        self.assertEqual(data["model"], "google/embeddinggemma-2")
        self.assertEqual(data["onnx_model"], "onnx-community/embeddinggemma-2-ONNX")
        self.assertEqual(data["num_docs"], expected_n)
        self.assertEqual(data["baseline"], {"dim": 768, "dtype": "float32"})
        self.assertEqual(data["dimensions"], list(ALL_DIMS))
        self.assertEqual(data["dtypes"], list(ALL_DTYPES))
        self.assertEqual(data["compressors"], list(ALL_COMPRESSORS))

        results = data["results"]
        self.assertEqual(len(results), 12)
        by_key = {(int(r["dim"]), str(r["dtype"])): r for r in results}
        self.assertEqual(len(by_key), 12)

        for dim in ALL_DIMS:
            for dtype in ALL_DTYPES:
                row = by_key[(dim, dtype)]
                for field in ("vector_only_bytes", "bundle_bytes"):
                    self.assertEqual(set(row[field].keys()), set(ALL_COMPRESSORS))
                    for algo in ALL_COMPRESSORS:
                        self.assertGreater(int(row[field][algo]), 0)

                self.assertGreater(float(row["bytes_per_doc_raw"]), 0.0)
                self.assertGreater(float(row["bytes_per_doc_gzip"]), 0.0)
                self.assertGreater(float(row["projected_gzip_kb_1k_docs"]), 0.0)
                self.assertGreater(float(row["projected_gzip_mb_10k_docs"]), 0.0)
                self.assertGreater(float(row["compression_ratio_vs_768_fp32_raw"]), 0.0)

                self.assertTrue(0.0 <= float(row["top5_recall_clustering"]) <= 1.0)
                self.assertTrue(0.0 <= float(row["top5_recall_search"]) <= 1.0)
                self.assertTrue(0.0 <= float(row["top5_ndcg_clustering"]) <= 1.0)
                self.assertTrue(-1.0 <= float(row["spearman_rho_clustering"]) <= 1.0)
                self.assertGreaterEqual(float(row["mae_cosine_clustering"]), 0.0)
                self.assertGreaterEqual(
                    float(row["max_abs_cosine_err_clustering"]),
                    float(row["mae_cosine_clustering"]),
                )
                self.assertGreater(float(row["encode_ms"]), 0.0)
                self.assertGreater(float(row["decode_ms"]), 0.0)
                self.assertGreater(float(row["naive_scan_75_docs_ms"]), 0.0)

        # Baseline exactness
        base_row = by_key[(768, "float32")]
        self.assertEqual(float(base_row["top5_recall_clustering"]), 1.0)
        self.assertEqual(float(base_row["top5_recall_search"]), 1.0)
        self.assertEqual(float(base_row["top5_ndcg_clustering"]), 1.0)
        self.assertEqual(float(base_row["spearman_rho_clustering"]), 1.0)
        self.assertEqual(float(base_row["mae_cosine_clustering"]), 0.0)

        # Monotonic raw size growth across dimensions and bit-widths
        for dtype in ALL_DTYPES:
            vec_sizes = [by_key[(d, dtype)]["vector_only_bytes"]["raw"] for d in ALL_DIMS]
            bun_sizes = [by_key[(d, dtype)]["bundle_bytes"]["raw"] for d in ALL_DIMS]
            self.assertEqual(vec_sizes, sorted(vec_sizes))
            self.assertEqual(len(set(vec_sizes)), 4)
            self.assertEqual(bun_sizes, sorted(bun_sizes))
            self.assertEqual(len(set(bun_sizes)), 4)

        for dim in ALL_DIMS:
            vec_bits = [by_key[(dim, dt)]["vector_only_bytes"]["raw"] for dt in ("int8", "float16", "float32")]
            bun_bits = [by_key[(dim, dt)]["bundle_bytes"]["raw"] for dt in ("int8", "float16", "float32")]
            self.assertEqual(vec_bits, sorted(vec_bits))
            self.assertEqual(len(set(vec_bits)), 3)
            self.assertEqual(bun_bits, sorted(bun_bits))
            self.assertEqual(len(set(bun_bits)), 3)

        # Manifest validation
        manifest = data["blobs_manifest"]
        self.assertEqual(len(manifest), 9)
        self.assertEqual(
            manifest,
            sorted(manifest, key=lambda item: (item["dim"], item["dtype"])),
        )
        graph_dir = REPO_ROOT / "docs" / "graph"
        for entry in manifest:
            f_path = graph_dir / entry["file"]
            self.assertTrue(f_path.exists(), f"Manifest blob missing: {f_path}")
            self.assertEqual(entry["gzip_bytes"], f_path.stat().st_size)
            self.assertGreater(entry["raw_bytes"], entry["gzip_bytes"])

        # BENCHMARK.md mentions all 12 configs
        md_text = md_path.read_text(encoding="utf-8")
        for dim in ALL_DIMS:
            for dtype in ALL_DTYPES:
                self.assertIn(f"{dim}d {dtype}", md_text)

    def test_graph_frontend_assets_synced(self) -> None:
        src_dir = REPO_ROOT / "web" / "graph"
        dst_dir = REPO_ROOT / "docs" / "graph"
        for fname in EXPECTED_GRAPH_FILES:
            src_path = src_dir / fname
            dst_path = dst_dir / fname
            self.assertTrue(src_path.is_file(), f"Missing canonical graph asset: {src_path}")
            self.assertTrue(dst_path.is_file(), f"Missing deployed graph asset: {dst_path}")
            self.assertEqual(
                dst_path.read_bytes(),
                src_path.read_bytes(),
                f"{dst_path} differs from {src_path}; run `python3 scripts/build_prod.py --skip-embed`",
            )


class TestCrossLanguageParity(unittest.TestCase):
    def test_node_vector_search_suite_passes(self) -> None:
        node_bin = shutil.which("node")
        self.assertIsNotNone(node_bin, "Node.js binary not found on PATH")
        proc = subprocess.run(
            [node_bin, "--test", "scripts/test_vector_search.mjs"],
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(
            proc.returncode,
            0,
            f"node --test scripts/test_vector_search.mjs failed (exit {proc.returncode}):\n"
            f"STDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}",
        )
        self.assertRegex(proc.stdout, re.compile(r"# fail 0\b"))
        self.assertRegex(proc.stdout, re.compile(r"# skipped 0\b"))

    def test_node_umap_suite_passes(self) -> None:
        node_bin = shutil.which("node")
        self.assertIsNotNone(node_bin, "Node.js binary not found on PATH")
        proc = subprocess.run(
            [node_bin, "--test", "scripts/test_umap.mjs"],
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(
            proc.returncode,
            0,
            f"node --test scripts/test_umap.mjs failed (exit {proc.returncode}):\n"
            f"STDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}",
        )
        self.assertRegex(proc.stdout, re.compile(r"# fail 0\b"))
        self.assertRegex(proc.stdout, re.compile(r"# skipped 0\b"))


if __name__ == "__main__":
    unittest.main()
