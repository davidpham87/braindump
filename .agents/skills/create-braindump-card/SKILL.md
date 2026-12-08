---
name: create-braindump-card
description: Create a new Org-roam Zettelkasten card in davidpham87/braindump from user instructions, matching repository Org-mode conventions, linking existing notes by UUID, updating EmbeddingGemma 2 semantic links/index/docs, and verifying integrity. Use when the user asks to create, add, draft, or write a new braindump card or note.
---

# Create Braindump Card

Create a new Org-roam Zettelkasten note in `davidpham87/braindump` from the user's instructions and update the semantic index, merged `See also (generated)` links, Markdown vault, and 3D knowledge graph.

## Workflow

### 1. Parse User Instructions
Extract from the user's request:
- **Title**: Concise, descriptive title (`#+TITLE: ...`).
- **Folder**: Default to `cards/`. Only place under `decks/` or `blog/` if the user explicitly asks for a deck summary or blog post.
- **Content**: Body prose, bullet lists, code blocks (`#+begin_src <lang>` ... `#+end_src`), blockquotes (`#+begin_quote` ... `#+end_quote`), equations, and any references/URLs/BibTeX citations (`** Source`).
- **Tags & Aliases**: Normalize tags (`lowercase`, `-` or `_` matching existing vault style) and short aliases (`:ROAM_ALIASES:`) if useful or requested.

### 2. Inspect Existing Vault for Tags, Slugs, and UUID Links
Before writing the file, inspect the existing vault with pure-Python `scripts/org_parser.py` so the new card integrates cleanly:

```bash
python3 - <<'PY'
import sys
sys.path.insert(0, "scripts")
from pathlib import Path
from org_parser import build_vault_index

idx = build_vault_index(Path("."), include_semantic=False)
all_tags = sorted({t for d in idx.docs for t in d.tags})
print("Existing tags:", ", ".join(all_tags))
for d in idx.docs:
    print(f"{d.node_id} | {d.rel_path} | {d.title} | aliases={d.aliases}")
PY
```

- Reuse existing vault tags where appropriate alongside new topic tags.
- Ensure the chosen slug/filename does not collide with an existing `.org` file.
- Whenever the new card mentions or relates to an existing concept/note in the vault, link it natively using `[[id:<uuid>][Label]]` with its exact `:ID:` from `org_parser.py` (never fabricate UUIDs).

### 3. Generate Filename and UUIDv4
- Timestamp prefix: current UTC or local `YYYYMMDDHHMMSS` (e.g. `20261208102000`).
- Slug: lowercase ASCII snake_case (`[a-z0-9_]+`) derived from the title.
- Target path: `cards/<YYYYMMDDHHMMSS>-<snake_case_slug>.org`.
- Generate a fresh UUIDv4 via Python:
  `python3 -c "import uuid; print(uuid.uuid4())"`

### 4. Write the `.org` Card Using Repository Conventions
Follow the exact Org-roam v2 card template used across `cards/`:

```org
:PROPERTIES:
:ID:       <uuid4>
:ROAM_ALIASES: <space-separated aliases or quoted "Multi Word" phrases; omit line if none>
:ROAM_REFS: <optional reference URLs; omit line if none>
:END:
#+TITLE: <Title>
#+OPTIONS: toc:nil
#+filetags: :<tag1>:<tag2>:
#+DATE: <YYYY-MM-DD>

* <Title>

<Clean Org-mode body content with [[id:<existing-uuid>][Related Note]] links where relevant.>

** Source

<Optional reference URLs and #+begin_src bibtex block>
```

**Important rules:**
- **Do NOT** manually write a `** See also (generated)` section! `scripts/update_tags.py` and `scripts/convert_to_obsidian.py` generate and merge tag, backlink, and EmbeddingGemma 2 top-5 semantic neighbor links automatically.
- Format code blocks using `#+begin_src <lang>` / `#+end_src` (never triple backticks inside `.org` files).
- Format inline code with `~code~` or `=verbatim=`.

### 5. Update Index, Semantic Links, Markdown, and Production Site
Run the repository build pipeline from the repo root:
- **If `.venv/bin/python` exists (full EmbeddingGemma 2 + MkDocs environment)**:
  ```bash
  make prod
  ```
  This incrementally embeds ONLY the new/changed `.org` note(s) via content-hash caching (`scripts/embed_documents.py`), updates `** See also (generated)` across `.org` files (`scripts/update_tags.py`), converts & validates `docs-md/` (`scripts/convert_to_obsidian.py --verify`), rebuilds `docs/` with MkDocs, copies `web/graph/` → `docs/graph/`, regenerates all 9 compressed BDVB vector blobs, and refreshes `docs/graph/BENCHMARK.md`.
- **If `.venv/bin/python` is not installed**:
  ```bash
  make docs
  ```
  This updates `** See also (generated)` and `docs-md/` via pure Python stdlib; note that pushing to `master` triggers `.github/workflows/rebuild-index.yml` to recalculate EmbeddingGemma 2 embeddings, blobs, and the production `docs/` site automatically.

### 6. Verify and Report
Run validation and tests:

```bash
make check && make test
```

Report back to the user with:
- Created `.org`, `docs-md/*.md`, and compiled `docs/.../index.html` paths.
- Assigned EmbeddingGemma 2 semantic cluster and top-5 semantic neighbors from `data/semantic_neighbors.json`.
- Any merged tag/backlink connections and verification test results.
