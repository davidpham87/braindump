#!/usr/bin/env python3
"""Update or clear '** See also (generated)' sections in .org files.

Replaces org-roam-clj's create-tags / clear-tags without needing Emacs,
org-roam.db, or external Clojure dependencies.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path
from typing import List, Optional

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from org_parser import SEE_ALSO_TITLE, OrgDocument, VaultIndex, build_vault_index  # noqa: E402

HEADER = f"** {SEE_ALSO_TITLE}"


def _rel_org_path(source_rel: str, target_rel: str) -> str:
    src_dir = Path(source_rel).parent.as_posix()
    return os.path.relpath(target_rel, start=src_dir).replace("\\", "/")


def render_org_see_also(doc: OrgDocument, index: VaultIndex) -> Optional[str]:
    """Render the Org '** See also (generated)' block for doc, or None if empty."""
    entries = index.related_entries(doc)
    if not entries:
        return None
    items: List[str] = []
    for entry in entries:
        link = f"   - [[file:{_rel_org_path(doc.rel_path, entry.doc.rel_path)}][{entry.doc.title}]]"
        has_existing = "tag" in entry.sources or "backlink" in entry.sources
        if "semantic" in entry.sources and entry.score is not None:
            if has_existing:
                items.append(f"{link} (similarity: {entry.score:.2f})")
            else:
                items.append(f"{link} (similar: {entry.score:.2f})")
        else:
            items.append(link)
    return f"{HEADER}\n\n" + "\n".join(items)


def rewrite_org_content(doc: OrgDocument, replacement_block: Optional[str]) -> str:
    """Replace, remove, or append the '** See also (generated)' section in doc."""
    lines = list(doc.raw_lines)
    if doc.see_also_range is not None:
        start, end = doc.see_also_range
        before = lines[:start]
        after = lines[end:]
        while before and not before[-1].strip():
            before.pop()
        while after and not after[0].strip():
            after.pop(0)
        parts: List[str] = []
        if before:
            parts.append("\n".join(before))
        if replacement_block:
            parts.append(replacement_block)
        if after:
            parts.append("\n".join(after))
        return "\n\n\n".join(parts) + "\n"

    if replacement_block is None:
        return "\n".join(lines) + "\n"

    while lines and not lines[-1].strip():
        lines.pop()
    return "\n".join(lines) + "\n\n\n" + replacement_block + "\n"


def update_tags(
    root: Path,
    clear: bool = False,
    dry_run: bool = False,
    semantic_path: Optional[Path] = None,
    include_semantic: bool = True,
) -> int:
    """Update or clear See also sections across all .org files under root."""
    index = build_vault_index(
        root,
        semantic_path=semantic_path,
        include_semantic=include_semantic,
    )
    changed = 0
    for doc in index.docs:
        block = None if clear else render_org_see_also(doc, index)
        original = doc.abs_path.read_text(encoding="utf-8")
        updated = rewrite_org_content(doc, block)
        if updated != original:
            changed += 1
            if not dry_run:
                doc.abs_path.write_text(updated, encoding="utf-8")
    return changed


def _resolve_semantic_arg(root: Path, semantic_file: Optional[Path]) -> Optional[Path]:
    if semantic_file is None:
        return None
    if semantic_file.is_absolute():
        return semantic_file
    if semantic_file.exists():
        return semantic_file.resolve()
    return (root / semantic_file).resolve()


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Update or clear '** See also (generated)' links in .org files."
    )
    parser.add_argument("--root", type=Path, default=Path("."), help="Repository root directory")
    parser.add_argument("--clear", action="store_true", help="Remove generated See also sections")
    parser.add_argument("--dry-run", action="store_true", help="Report changes without modifying files")
    parser.add_argument(
        "--semantic-file",
        type=Path,
        default=None,
        help="Path to semantic_neighbors.json (default: <root>/data/semantic_neighbors.json)",
    )
    parser.add_argument(
        "--no-semantic",
        action="store_true",
        help="Disable semantic neighbors in generated See also sections",
    )
    args = parser.parse_args(argv)

    root = args.root.resolve()
    semantic_path = _resolve_semantic_arg(root, args.semantic_file)
    changed = update_tags(
        root,
        clear=args.clear,
        dry_run=args.dry_run,
        semantic_path=semantic_path,
        include_semantic=not args.no_semantic,
    )
    action = "Would update" if args.dry_run else "Updated"
    print(f"{action} {changed} .org file(s).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
