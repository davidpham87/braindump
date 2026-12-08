#!/usr/bin/env python3
"""Production static site build orchestrator for David's Brain Dump.

Pipeline:
  1. Merge tags, backlinks, and EmbeddingGemma 2 top-5 neighbors into .org files.
  2. Convert and verify all .org files -> docs-md/*.md.
  3. Build static HTML site via `mkdocs build --clean` -> docs/.
  4. Copy canonical 3D Knowledge Observatory frontend from web/graph/ -> docs/graph/.
  5. Unless --skip-embed: sync data/semantic_neighbors.json and all 9 BDVB blobs
     using cached data/embeddings_768d.npz (updating live docs/ URLs for all 75 notes).
  6. Unless --skip-embed: regenerate docs/graph/blobs/benchmark.json and BENCHMARK.md.
  7. Verify all expected production HTML pages, assets, graph files, and blobs exist.
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import List, Optional

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from org_parser import build_vault_index  # noqa: E402

GRAPH_SOURCE_FILES = (
    "index.html",
    "styles.css",
    "app.js",
    "vector_search.js",
    "umap.js",
    "umap_worker.js",
)

EXPECTED_BLOBS = (
    "vectors_128d_int8.bin.gz",
    "vectors_128d_float16.bin.gz",
    "vectors_256d_int8.bin.gz",
    "vectors_256d_float16.bin.gz",
    "vectors_512d_int8.bin.gz",
    "vectors_512d_float16.bin.gz",
    "vectors_768d_int8.bin.gz",
    "vectors_768d_float16.bin.gz",
    "vectors_768d_float32.bin.gz",
)


def _venv_python(root: Path) -> Path:
    candidate = root / ".venv" / "bin" / "python"
    if candidate.exists():
        return candidate
    return Path(sys.executable)


def _find_mkdocs(root: Path) -> str:
    venv_mkdocs = root / ".venv" / "bin" / "mkdocs"
    if venv_mkdocs.exists():
        return str(venv_mkdocs)
    found = shutil.which("mkdocs")
    if found:
        return found
    raise FileNotFoundError(
        "mkdocs executable not found in .venv/bin/mkdocs or on PATH. "
        "Install with: uv pip install --python .venv/bin/python -r scripts/requirements-prod.txt"
    )


def _run_step(label: str, cmd: List[str], cwd: Path) -> None:
    print(f"\n==> {label}", flush=True)
    print(f"    $ {' '.join(cmd)}", flush=True)
    t0 = time.perf_counter()
    subprocess.run(cmd, cwd=str(cwd), check=True)
    print(f"    Done in {time.perf_counter() - t0:.2f}s", flush=True)


def _expected_html_path(docs_dir: Path, rel_path: str) -> Path:
    if rel_path == "README.org":
        return docs_dir / "index.html"
    p = Path(rel_path)
    if p.name == "index.org":
        return docs_dir / p.parent / "index.html"
    return docs_dir / p.with_suffix("") / "index.html"


def verify_production_output(root: Path) -> None:
    """Assert that every compiled page, asset, graph file, and vector blob exists in docs/."""
    docs_dir = root / "docs"
    graph_dir = docs_dir / "graph"
    blobs_dir = graph_dir / "blobs"

    required_files: List[Path] = [
        docs_dir / "index.html",
        docs_dir / "images" / "logo.svg",
        docs_dir / "assets" / "images" / "favicon.png",
        graph_dir / "BENCHMARK.md",
        blobs_dir / "benchmark.json",
    ]
    for name in GRAPH_SOURCE_FILES:
        required_files.append(graph_dir / name)
    for blob_name in EXPECTED_BLOBS:
        required_files.append(blobs_dir / blob_name)

    missing = [p for p in required_files if not p.is_file()]

    index = build_vault_index(root)
    missing_pages: List[Path] = []
    for doc in index.docs:
        html_path = _expected_html_path(docs_dir, doc.rel_path)
        if not html_path.is_file():
            missing_pages.append(html_path)

    if missing or missing_pages:
        lines = ["Production build verification failed:"]
        for p in missing:
            lines.append(f"  - Missing asset/file: {p.relative_to(root)}")
        for p in missing_pages:
            lines.append(f"  - Missing compiled page: {p.relative_to(root)}")
        raise RuntimeError("\n".join(lines))

    print(
        f"\nOK: Verified {len(index.docs)} compiled note HTML pages, "
        f"{len(GRAPH_SOURCE_FILES)} graph frontend assets, "
        f"{len(EXPECTED_BLOBS)} BDVB blobs, benchmark.json, and site assets in docs/.",
        flush=True,
    )


def build_prod(root: Path, skip_embed: bool = False) -> None:
    t_total = time.perf_counter()
    root = root.resolve()
    py = str(_venv_python(root))
    mkdocs_bin = _find_mkdocs(root)

    # 1. Incrementally compute embeddings + semantic_neighbors.json for new/modified .org docs
    if skip_embed:
        print("\n==> Step 1/8: Skipped incremental embedding (--skip-embed)", flush=True)
    else:
        _run_step(
            "Step 1/8: Incrementally embed changed/new .org docs & update semantic_neighbors.json",
            [py, "scripts/embed_documents.py", "--root", str(root), "--skip-blobs"],
            cwd=root,
        )

    # 2. Update Org See also sections (tags + backlinks + semantic neighbors)
    _run_step(
        "Step 2/8: Merge tags, backlinks & semantic neighbors into .org files",
        [sys.executable, "scripts/update_tags.py", "--root", str(root)],
        cwd=root,
    )

    # 3. Convert Org -> Obsidian/MkDocs Markdown and verify
    _run_step(
        "Step 3/8: Convert .org -> docs-md/ and verify links/frontmatter",
        [sys.executable, "scripts/convert_to_obsidian.py", "--root", str(root), "--verify"],
        cwd=root,
    )

    # 4. Build static MkDocs site -> docs/
    dst_graph = root / "docs" / "graph"
    if skip_embed:
        with tempfile.TemporaryDirectory() as tmp_backup:
            backup_dir = Path(tmp_backup)
            blobs_dir = dst_graph / "blobs"
            bench_md = dst_graph / "BENCHMARK.md"
            has_blobs = blobs_dir.is_dir()
            has_bench = bench_md.is_file()
            if has_blobs:
                shutil.copytree(blobs_dir, backup_dir / "blobs", copy_function=shutil.copy2)
            if has_bench:
                shutil.copy2(bench_md, backup_dir / "BENCHMARK.md")
            try:
                _run_step(
                    "Step 4/8: Build static MkDocs site into docs/",
                    [mkdocs_bin, "build", "--clean"],
                    cwd=root,
                )
            finally:
                dst_graph.mkdir(parents=True, exist_ok=True)
                if has_blobs:
                    shutil.copytree(
                        backup_dir / "blobs",
                        blobs_dir,
                        dirs_exist_ok=True,
                        copy_function=shutil.copy2,
                    )
                if has_bench:
                    shutil.copy2(backup_dir / "BENCHMARK.md", bench_md)
    else:
        _run_step(
            "Step 4/8: Build static MkDocs site into docs/",
            [mkdocs_bin, "build", "--clean"],
            cwd=root,
        )

    # 5. Copy canonical web/graph/ assets -> docs/graph/
    print("\n==> Step 5/8: Copy canonical web/graph/ assets -> docs/graph/", flush=True)
    src_graph = root / "web" / "graph"
    dst_graph.mkdir(parents=True, exist_ok=True)
    for fname in GRAPH_SOURCE_FILES:
        src = src_graph / fname
        if not src.is_file():
            raise FileNotFoundError(f"Missing canonical graph source file: {src}")
        shutil.copy2(src, dst_graph / fname)
        print(f"    Copied {src.relative_to(root)} -> {(dst_graph / fname).relative_to(root)}")

    # 6 & 7. Sync blobs (with resolved live docs/ URLs) and regenerate benchmark
    if skip_embed:
        print("\n==> Step 6-7/8: Skipped blob/benchmark sync (--skip-embed)", flush=True)
    else:
        _run_step(
            "Step 6/8: Sync BDVB vector blobs & live docs/ URLs from embeddings",
            [py, "scripts/embed_documents.py", "--root", str(root), "--from-npz"],
            cwd=root,
        )
        _run_step(
            "Step 7/8: Regenerate vector compression & recall benchmark",
            [py, "scripts/benchmark_vectors.py", "--root", str(root)],
            cwd=root,
        )

    # 8. Verify production output completeness
    print("\n==> Step 8/8: Verify production site output", flush=True)
    verify_production_output(root)
    print(f"\nProduction build completed successfully in {time.perf_counter() - t_total:.2f}s.", flush=True)


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Build complete production static site (MkDocs + 3D Knowledge Graph + BDVB blobs)."
    )
    parser.add_argument("--root", type=Path, default=Path("."), help="Repository root directory")
    parser.add_argument(
        "--skip-embed",
        action="store_true",
        help="Skip syncing BDVB blobs and benchmark (fast HTML-only rebuild when blobs already exist)",
    )
    args = parser.parse_args(argv)
    build_prod(root=args.root, skip_embed=args.skip_embed)
    return 0


if __name__ == "__main__":
    sys.exit(main())
