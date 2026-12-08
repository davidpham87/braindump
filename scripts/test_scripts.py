#!/usr/bin/env python3
"""Unit and integration tests for braindump Org parsing and Obsidian conversion scripts."""

from __future__ import annotations

import contextlib
import io
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from scripts.convert_to_obsidian import (
    convert_document,
    convert_inline,
    convert_vault,
    main as convert_main,
    render_frontmatter,
    validate_vault,
    validate_yaml_frontmatter,
    yaml_scalar,
)
from scripts.org_parser import (
    EXCLUDED_DIRS,
    RelatedEntry,
    build_vault_index,
    gather_org_files,
    load_semantic_neighbors,
    parse_filetags,
    parse_org_file,
    parse_roam_aliases,
)
from scripts.update_tags import main as update_tags_main, update_tags

REPO_ROOT = Path(__file__).resolve().parent.parent


class TestOrgParser(unittest.TestCase):
    def test_parse_filetags_all_variants(self) -> None:
        self.assertEqual(parse_filetags(":clj:specs:core_async:"), ["clj", "specs", "core_async"])
        self.assertEqual(parse_filetags(":clj:specs"), ["clj", "specs"])
        self.assertEqual(parse_filetags("how-to-solve-it:problems-solving"), ["how-to-solve-it", "problems-solving"])
        self.assertEqual(parse_filetags("statistical-traps statistics data-science"), ["statistical-traps", "statistics", "data-science"])
        self.assertEqual(parse_filetags(":a:b:a:"), ["a", "b"])
        self.assertEqual(parse_filetags(""), [])

    def test_parse_roam_aliases(self) -> None:
        self.assertEqual(parse_roam_aliases("clj clojure"), ["clj", "clojure"])
        self.assertEqual(parse_roam_aliases('"Multi Word" single'), ["Multi Word", "single"])
        self.assertEqual(parse_roam_aliases(""), [])

    def test_parse_top_level_and_headline_drawers(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            p1 = root / "note1.org"
            p1.write_text(
                ":PROPERTIES:\n"
                ":ID:       1111-aaaa\n"
                ":ROAM_ALIASES: alpha \"Alpha One\"\n"
                ":ROAM_REFS: https://example.com/ref\n"
                ":END:\n"
                "#+TITLE: Note One: Intro\n"
                "#+DATE: 2022-04-27\n"
                "#+filetags: :tag1:tag-2:\n\n"
                "* Heading\n"
                "Link to [[id:2222-bbbb][Note Two]].\n"
                "#+begin_src clojure\n"
                "(fn [[a b]] (+ a b))\n"
                "#+end_src\n",
                encoding="utf-8",
            )
            p2 = root / "sub" / "note2.org"
            p2.parent.mkdir()
            p2.write_text(
                "* Note Two\n"
                "  :PROPERTIES:\n"
                "  :ID:       2222-bbbb\n"
                "  :END:\n\n"
                "Body with ~[[not-a-link]]~ inline.\n",
                encoding="utf-8",
            )

            index = build_vault_index(root)
            self.assertEqual(index.warnings, [])
            self.assertEqual(len(index.docs), 2)

            d1 = index.by_path["note1.org"]
            self.assertEqual(d1.node_id, "1111-aaaa")
            self.assertEqual(d1.title, "Note One: Intro")
            self.assertEqual(d1.date, "2022-04-27")
            self.assertEqual(d1.aliases, ["alpha", "Alpha One"])
            self.assertEqual(d1.refs, ["https://example.com/ref"])
            self.assertEqual(d1.tags, ["tag1", "tag-2"])
            # Code block [[a b]] must NOT be parsed as a link
            self.assertEqual(len(d1.links), 1)
            self.assertEqual(d1.links[0].kind, "id")
            self.assertEqual(d1.links[0].target, "2222-bbbb")

            d2 = index.by_path["sub/note2.org"]
            self.assertEqual(d2.node_id, "2222-bbbb")
            self.assertEqual(d2.title, "Note Two")
            # Inline ~[[not-a-link]]~ must NOT be parsed as a link
            self.assertEqual(d2.links, [])
            # Backlink from note1 -> note2 via id: must resolve!
            self.assertEqual([d.rel_path for d in index.backlinks["sub/note2.org"]], ["note1.org"])

    def test_parse_warnings_for_broken_constructs(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            p = root / "broken.org"
            p.write_text(
                ":PROPERTIES:\n:ID: abc\n:END:\n"
                "#+TITLE: Broken\n"
                "Link [[id:missing-uuid][Missing]] and [[file:nope.org][Nope]].\n"
                "#+begin_src python\nprint(1)\n",
                encoding="utf-8",
            )
            index = build_vault_index(root)
            self.assertTrue(any("unclosed #+begin_src" in w for w in index.warnings))
            self.assertTrue(any("unresolved id: link" in w for w in index.warnings))
            self.assertTrue(any("unresolved file: link" in w for w in index.warnings))


class TestObsidianConversion(unittest.TestCase):
    def test_yaml_scalar_quoting(self) -> None:
        self.assertEqual(yaml_scalar("simple_tag"), "simple_tag")
        self.assertEqual(yaml_scalar("statistical-traps"), "statistical-traps")
        self.assertEqual(yaml_scalar("fcaa7ed0-ed8c-48bb-a440-ffa872141583"), "fcaa7ed0-ed8c-48bb-a440-ffa872141583")
        self.assertEqual(yaml_scalar("2022-04-27", allow_bare_date=True), "2022-04-27")
        self.assertEqual(yaml_scalar("Title: With Colon"), '"Title: With Colon"')
        self.assertEqual(yaml_scalar("-leading-dash"), '"-leading-dash"')
        self.assertEqual(yaml_scalar("true"), '"true"')

    def test_inline_formatting_preserves_code_urls_paths_and_math(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            target = root / "decks" / "clojure.org"
            target.parent.mkdir()
            target.write_text(":PROPERTIES:\n:ID: clj-1\n:END:\n#+TITLE: Clojure\n", encoding="utf-8")
            src = root / "cards" / "note.org"
            src.parent.mkdir()
            src.write_text(":PROPERTIES:\n:ID: note-1\n:END:\n#+TITLE: Note\n", encoding="utf-8")
            index = build_vault_index(root)
            doc = index.by_path["cards/note.org"]

            line = (
                "See [[id:clj-1][Clojure]] and "
                "[[https://en.wikipedia.org/wiki/John_Hughes_(computer_scientist)][wiki]] "
                "plus ~/etc/nginx~, =s/describe=, *bold*, /italic/, +old+, "
                "path /home/david/file, symbol str/lower-case, math $a * b / c$, "
                "bare https://example.com/a/b/c."
            )
            rendered = convert_inline(line, doc, index)
            self.assertIn("[Clojure](../decks/clojure.md)", rendered)
            self.assertIn("[wiki](https://en.wikipedia.org/wiki/John_Hughes_%28computer_scientist%29)", rendered)
            self.assertIn("`/etc/nginx`", rendered)
            self.assertIn("`s/describe`", rendered)
            self.assertIn("**bold**", rendered)
            self.assertIn("*italic*", rendered)
            self.assertIn("~~old~~", rendered)
            self.assertIn("/home/david/file", rendered)
            self.assertIn("str/lower-case", rendered)
            self.assertIn("$a * b / c$", rendered)
            self.assertIn("https://example.com/a/b/c", rendered)

    def test_lists_checkboxes_blocks_and_latex_export(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            p = root / "rich.org"
            p.write_text(
                ":PROPERTIES:\n:ID: r1\n:END:\n"
                "#+TITLE: Rich Note\n"
                "#+DATE: 2022-01-01\n"
                "#+filetags: math:test\n\n"
                "* TODO Section [1/2]\n"
                "  CLOSED: [2022-01-02 So 10:00]\n"
                "  Intro paragraph.\n"
                "  1. Ordered item\n"
                "     - [X] Done sub-item\n"
                "     - [ ] Open sub-item\n"
                "  #+begin_quote\n"
                "  A *wise* quote.\n"
                "  #+end_quote\n"
                "  #+begin_export latex\n"
                "  \\begin{multicols*}{3}\n"
                "  \\paragraph{Gauss} Density $f(x)$ with \\emph{multi\n"
                "  line} emphasis.\n"
                "  \\begin{align*}\n"
                "    y & = ax + b\n"
                "  \\end{align*}\n"
                "  \\begin{lstlisting}[language=R]\n"
                "  x <- 1 + 1\n"
                "  \\end{lstlisting}\n"
                "  \\end{multicols*}\n"
                "  #+end_export\n",
                encoding="utf-8",
            )
            index = build_vault_index(root)
            md = convert_document(index.by_path["rich.org"], index)

            self.assertEqual(validate_yaml_frontmatter(md, "rich.md"), [])
            self.assertIn("# TODO Section [1/2]", md)
            self.assertNotIn("CLOSED:", md)
            self.assertIn("Intro paragraph.\n\n1. Ordered item", md)
            self.assertIn("    - [x] Done sub-item", md)
            self.assertIn("    - [ ] Open sub-item", md)
            self.assertIn("> A **wise** quote.", md)
            self.assertIn("### Gauss", md)
            self.assertIn("*multi line*", md)
            self.assertIn("$$\n\\begin{aligned}\ny & = ax + b\n\\end{aligned}\n$$", md)
            self.assertIn("```r\nx <- 1 + 1\n```", md)
            self.assertNotIn("multicols", md)

    def test_update_tags_idempotent_and_clear(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            a = root / "a.org"
            b = root / "b.org"
            c = root / "c.org"
            a.write_text(
                ":PROPERTIES:\n:ID: id-a\n:ROAM_ALIASES: alpha\n:END:\n"
                "#+TITLE: Alpha\n#+filetags: :beta:\n\n* Alpha\nSee [[id:id-c][Gamma]].\n",
                encoding="utf-8",
            )
            b.write_text(
                ":PROPERTIES:\n:ID: id-b\n:ROAM_ALIASES: beta\n:END:\n"
                "#+TITLE: Beta\n\n* Beta\nSee [[id:id-a][Alpha]].\n",
                encoding="utf-8",
            )
            c.write_text(
                ":PROPERTIES:\n:ID: id-c\n:END:\n"
                "#+TITLE: Gamma\n\n* Gamma\nStandalone target.\n",
                encoding="utf-8",
            )

            # a gets Beta (deduplicated from tag + backlink); c gets Alpha (pure backlink); b has none
            changed1 = update_tags(root)
            self.assertEqual(changed1, 2)
            a_text = a.read_text(encoding="utf-8")
            self.assertEqual(a_text.count("[[file:b.org][Beta]]"), 1)
            self.assertNotIn("See also (generated)", b.read_text(encoding="utf-8"))
            self.assertIn("[[file:a.org][Alpha]]", c.read_text(encoding="utf-8"))

            # Running a second time must be a no-op (idempotent)
            changed2 = update_tags(root)
            self.assertEqual(changed2, 0)

            # Clearing removes generated See also cleanly
            cleared = update_tags(root, clear=True)
            self.assertEqual(cleared, 2)
            self.assertNotIn("See also (generated)", a.read_text(encoding="utf-8"))
            self.assertNotIn("See also (generated)", c.read_text(encoding="utf-8"))

    def test_full_braindump_vault_parses_and_validates(self) -> None:
        expected = len(gather_org_files(REPO_ROOT))
        self.assertGreaterEqual(expected, 75)
        index = build_vault_index(REPO_ROOT)
        self.assertEqual(len(index.docs), expected)
        self.assertEqual(index.warnings, [])
        errors = validate_vault(REPO_ROOT, REPO_ROOT / "docs-md")
        self.assertEqual(errors, [])

        # Also test full fresh conversion into a temp directory
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = Path(tmp) / "vault"
            _, written = convert_vault(REPO_ROOT, out_dir)
            self.assertEqual(len(written), expected)
            # Copy README graph target check against repo docs/web only when validating REPO_ROOT;
            # here out_dir has no docs/ or web/, so verify conversion succeeded for all docs
            self.assertEqual(len(list(out_dir.rglob("*.md"))), expected)

    def test_validate_vault_allows_static_graph_link_and_flags_broken(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "README.org").write_text(
                ":PROPERTIES:\n:ID: root-1\n:END:\n"
                "#+TITLE: Home\n\n"
                "- [[graph/][Open 3D Knowledge Graph]]\n",
                encoding="utf-8",
            )
            (root / "docs" / "graph").mkdir(parents=True)
            (root / "docs" / "graph" / "index.html").write_text("<html></html>", encoding="utf-8")

            out_dir = root / "docs-md"
            convert_vault(root, out_dir)
            self.assertEqual(validate_vault(root, out_dir), [])

            (root / "broken.org").write_text(
                ":PROPERTIES:\n:ID: brk-1\n:END:\n"
                "#+TITLE: Broken\n\n"
                "- [[missing_dir/][Missing]]\n",
                encoding="utf-8",
            )
            convert_vault(root, out_dir)
            errs = validate_vault(root, out_dir)
            self.assertTrue(any("broken relative link 'missing_dir/'" in e for e in errs))


class TestSemanticMerge(unittest.TestCase):
    def _build_synthetic_vault(self, root: Path) -> Path:
        """Create a small multi-note vault with tags, backlinks, and semantic neighbors."""
        (root / "a.org").write_text(
            ":PROPERTIES:\n:ID: id-a\n:END:\n"
            "#+TITLE: Alpha\n"
            "#+filetags: :beta:zeta:\n\n"
            "* Alpha\nMain note.\n",
            encoding="utf-8",
        )
        (root / "b.org").write_text(
            ":PROPERTIES:\n:ID: id-b\n:ROAM_ALIASES: beta\n:END:\n"
            "#+TITLE: Beta\n\n"
            "* Beta\nLinks back to [[id:id-a][Alpha]].\n",
            encoding="utf-8",
        )
        (root / "c.org").write_text(
            ":PROPERTIES:\n:ID: id-c\n:END:\n"
            "#+TITLE: Charlie\n\n"
            "* Charlie\nReferences [[id:id-a][Alpha]].\n",
            encoding="utf-8",
        )
        (root / "z_tag.org").write_text(
            ":PROPERTIES:\n:ID: id-z\n:ROAM_ALIASES: zeta\n:END:\n"
            "#+TITLE: Zeta Tag Only\n\n"
            "* Zeta Tag Only\nMatched only via tag.\n",
            encoding="utf-8",
        )
        for name, uid, title in [
            ("d.org", "id-d", "Delta"),
            ("e.org", "id-e", "Echo"),
            ("f.org", "id-f", "Foxtrot"),
            ("g.org", "id-g", "Golf"),
        ]:
            (root / name).write_text(
                f":PROPERTIES:\n:ID: {uid}\n:END:\n"
                f"#+TITLE: {title}\n\n"
                f"* {title}\nStandalone note.\n",
                encoding="utf-8",
            )

        data_dir = root / "data"
        data_dir.mkdir(exist_ok=True)
        sem_path = data_dir / "semantic_neighbors.json"
        sem_payload = {
            "model": "google/embeddinggemma-2",
            "dim": 768,
            "top_k": 5,
            "neighbors": {
                "a.org": {
                    "top_k": [
                        {"rel_path": "a.org", "title": "Alpha", "score": 1.0},
                        {"rel_path": "missing/stale.org", "title": "Stale", "score": 0.99},
                        {"rel_path": "e.org", "title": "Echo", "score": 0.95},
                        {"rel_path": "c.org", "title": "Charlie", "score": 0.91},
                        {"rel_path": "b.org", "title": "Beta", "score": 0.89},
                        {"rel_path": "d.org", "title": "Delta", "score": 0.84},
                        {"rel_path": "f.org", "title": "Foxtrot", "score": 0.72},
                        {"rel_path": "g.org", "title": "Golf", "score": 0.60},
                    ]
                }
            },
        }
        sem_path.write_text(json.dumps(sem_payload), encoding="utf-8")
        return sem_path

    def test_excluded_dirs_includes_data_and_venv(self) -> None:
        self.assertIn("data", EXCLUDED_DIRS)
        self.assertIn(".venv", EXCLUDED_DIRS)

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "note.org").write_text("#+TITLE: Real Note\n", encoding="utf-8")
            for ignored_dir in ("data", ".venv"):
                d = root / ignored_dir
                d.mkdir()
                (d / "ignored.org").write_text("#+TITLE: Ignored\n", encoding="utf-8")

            index = build_vault_index(root)
            self.assertEqual([d.rel_path for d in index.docs], ["note.org"])

    def test_load_semantic_neighbors_missing_empty_and_stale(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.assertEqual(load_semantic_neighbors(root / "does_not_exist.json"), {})

            empty_file = root / "empty.json"
            empty_file.write_text("", encoding="utf-8")
            self.assertEqual(load_semantic_neighbors(empty_file), {})

            empty_neighbors = root / "empty_neighbors.json"
            empty_neighbors.write_text(json.dumps({"neighbors": {}}), encoding="utf-8")
            self.assertEqual(load_semantic_neighbors(empty_neighbors), {})

            (root / "one.org").write_text("#+TITLE: One\n", encoding="utf-8")
            stale_file = root / "stale.json"
            stale_file.write_text(
                json.dumps(
                    {
                        "neighbors": {
                            "one.org": {
                                "top_k": [
                                    {"rel_path": "one.org", "title": "One", "score": 1.0},
                                    {"rel_path": "gone.org", "title": "Gone", "score": 0.92},
                                ]
                            }
                        }
                    }
                ),
                encoding="utf-8",
            )
            index = build_vault_index(root, semantic_path=stale_file)
            self.assertEqual(index.related_entries(index.by_path["one.org"]), [])

    def test_related_entries_merge_dedupe_provenance_and_ordering(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._build_synthetic_vault(root)

            index = build_vault_index(root)
            doc_a = index.by_path["a.org"]
            entries = index.related_entries(doc_a)

            self.assertTrue(all(isinstance(e, RelatedEntry) for e in entries))
            self.assertEqual([e.doc.rel_path for e in entries], [
                "b.org",
                "c.org",
                "z_tag.org",
                "e.org",
                "d.org",
                "f.org",
            ])
            self.assertEqual([d.rel_path for d in index.related_docs(doc_a)], [
                "b.org",
                "c.org",
                "z_tag.org",
                "e.org",
                "d.org",
                "f.org",
            ])

            by_rel = {e.doc.rel_path: e for e in entries}
            self.assertEqual(by_rel["b.org"].sources, ("tag", "backlink", "semantic"))
            self.assertAlmostEqual(by_rel["b.org"].score or 0.0, 0.89)
            self.assertEqual(by_rel["c.org"].sources, ("backlink", "semantic"))
            self.assertAlmostEqual(by_rel["c.org"].score or 0.0, 0.91)
            self.assertEqual(by_rel["z_tag.org"].sources, ("tag",))
            self.assertIsNone(by_rel["z_tag.org"].score)
            self.assertEqual(by_rel["e.org"].sources, ("semantic",))
            self.assertAlmostEqual(by_rel["e.org"].score or 0.0, 0.95)
            # 6th valid semantic entry g.org (0.60) is excluded by top-5 cap
            self.assertNotIn("g.org", by_rel)

            # With include_semantic=False, only tag + backlink entries remain
            no_sem_index = build_vault_index(root, include_semantic=False)
            no_sem_entries = no_sem_index.related_entries(no_sem_index.by_path["a.org"])
            self.assertEqual([e.doc.rel_path for e in no_sem_entries], ["b.org", "c.org", "z_tag.org"])
            self.assertEqual(no_sem_entries[0].sources, ("tag", "backlink"))
            self.assertIsNone(no_sem_entries[0].score)

    def test_update_tags_with_semantic_idempotent_no_semantic_and_clear(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._build_synthetic_vault(root)

            changed1 = update_tags(root)
            self.assertEqual(changed1, 1)
            a_text = (root / "a.org").read_text(encoding="utf-8")
            self.assertIn("   - [[file:b.org][Beta]] (similarity: 0.89)", a_text)
            self.assertIn("   - [[file:c.org][Charlie]] (similarity: 0.91)", a_text)
            self.assertIn("   - [[file:z_tag.org][Zeta Tag Only]]\n", a_text)
            self.assertIn("   - [[file:e.org][Echo]] (similar: 0.95)", a_text)
            self.assertIn("   - [[file:d.org][Delta]] (similar: 0.84)", a_text)
            self.assertIn("   - [[file:f.org][Foxtrot]] (similar: 0.72)", a_text)
            self.assertNotIn("Golf", a_text)

            # Idempotent on repeat run
            self.assertEqual(update_tags(root), 0)

            # --no-semantic strips semantic-only entries and similarity annotations
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(update_tags_main(["--root", str(root), "--no-semantic"]), 0)
            a_no_sem = (root / "a.org").read_text(encoding="utf-8")
            self.assertIn("   - [[file:b.org][Beta]]\n", a_no_sem)
            self.assertIn("   - [[file:c.org][Charlie]]\n", a_no_sem)
            self.assertNotIn("similarity:", a_no_sem)
            self.assertNotIn("similar:", a_no_sem)
            self.assertNotIn("Echo", a_no_sem)

            # Custom --semantic-file flag
            custom_sem = root / "custom_sem.json"
            custom_sem.write_text(
                json.dumps(
                    {
                        "neighbors": {
                            "a.org": {
                                "top_k": [
                                    {"rel_path": "g.org", "title": "Golf", "score": 0.77}
                                ]
                            }
                        }
                    }
                ),
                encoding="utf-8",
            )
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(
                    update_tags_main(["--root", str(root), "--semantic-file", str(custom_sem)]),
                    0,
                )
            a_custom = (root / "a.org").read_text(encoding="utf-8")
            self.assertIn("   - [[file:g.org][Golf]] (similar: 0.77)", a_custom)

            # --clear removes generated See also sections cleanly
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(update_tags_main(["--root", str(root), "--clear"]), 0)
            self.assertNotIn("See also (generated)", (root / "a.org").read_text(encoding="utf-8"))

    def test_convert_to_obsidian_with_semantic_and_validate_vault(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._build_synthetic_vault(root)
            out_dir = root / "out_md"

            index, written = convert_vault(root, out_dir)
            self.assertEqual(len(written), 8)
            self.assertEqual(index.warnings, [])
            self.assertEqual(validate_vault(root, out_dir), [])

            a_md = (out_dir / "a.md").read_text(encoding="utf-8")
            self.assertIn("- [Beta](b.md) *(similarity: 0.89)*", a_md)
            self.assertIn("- [Charlie](c.md) *(similarity: 0.91)*", a_md)
            self.assertIn("- [Zeta Tag Only](z_tag.md)\n", a_md)
            self.assertIn("- [Echo](e.md) *(similar: 0.95)*", a_md)
            self.assertIn("- [Delta](d.md) *(similar: 0.84)*", a_md)
            self.assertIn("- [Foxtrot](f.md) *(similar: 0.72)*", a_md)
            self.assertNotIn("Golf", a_md)

            # CLI --no-semantic and --verify / --check
            out_no_sem = root / "out_no_sem"
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(
                    convert_main(
                        ["--root", str(root), "--output", str(out_no_sem), "--no-semantic", "--verify"]
                    ),
                    0,
                )
            a_no_sem_md = (out_no_sem / "a.md").read_text(encoding="utf-8")
            self.assertIn("- [Beta](b.md)\n", a_no_sem_md)
            self.assertNotIn("similarity:", a_no_sem_md)
            self.assertNotIn("similar:", a_no_sem_md)
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(
                    convert_main(["--root", str(root), "--output", str(out_no_sem), "--check"]),
                    0,
                )

            # CLI --semantic-file
            custom_sem = root / "alt_sem.json"
            custom_sem.write_text(
                json.dumps(
                    {
                        "neighbors": {
                            "a.org": {
                                "top_k": [
                                    {"rel_path": "g.org", "title": "Golf", "score": 0.81}
                                ]
                            }
                        }
                    }
                ),
                encoding="utf-8",
            )
            out_custom = root / "out_custom"
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(
                    convert_main(
                        [
                            "--root",
                            str(root),
                            "--output",
                            str(out_custom),
                            "--semantic-file",
                            str(custom_sem),
                            "--verify",
                        ]
                    ),
                    0,
                )
            a_custom_md = (out_custom / "a.md").read_text(encoding="utf-8")
            self.assertIn("- [Golf](g.md) *(similar: 0.81)*", a_custom_md)

    def test_cross_directory_semantic_links(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "cards").mkdir()
            (root / "decks").mkdir()
            (root / "cards" / "card1.org").write_text(
                ":PROPERTIES:\n:ID: c1\n:END:\n#+TITLE: Card One\n\nBody.\n",
                encoding="utf-8",
            )
            (root / "decks" / "deck1.org").write_text(
                ":PROPERTIES:\n:ID: d1\n:END:\n#+TITLE: Deck One\n\nBody.\n",
                encoding="utf-8",
            )
            data_dir = root / "data"
            data_dir.mkdir()
            (data_dir / "semantic_neighbors.json").write_text(
                json.dumps(
                    {
                        "neighbors": {
                            "cards/card1.org": {
                                "top_k": [
                                    {"rel_path": "decks/deck1.org", "title": "Deck One", "score": 0.88}
                                ]
                            }
                        }
                    }
                ),
                encoding="utf-8",
            )

            self.assertEqual(update_tags(root), 1)
            card_org = (root / "cards" / "card1.org").read_text(encoding="utf-8")
            self.assertIn("   - [[file:../decks/deck1.org][Deck One]] (similar: 0.88)", card_org)

            out_dir = root / "docs-md"
            convert_vault(root, out_dir)
            self.assertEqual(validate_vault(root, out_dir), [])
            card_md = (out_dir / "cards" / "card1.md").read_text(encoding="utf-8")
            self.assertIn("- [Deck One](../decks/deck1.md) *(similar: 0.88)*", card_md)


if __name__ == "__main__":
    unittest.main()
