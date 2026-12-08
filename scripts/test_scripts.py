#!/usr/bin/env python3
"""Unit and integration tests for braindump Org parsing and Obsidian conversion scripts."""

from __future__ import annotations

import shutil
import tempfile
import unittest
from pathlib import Path

from scripts.convert_to_obsidian import (
    convert_document,
    convert_inline,
    convert_vault,
    render_frontmatter,
    validate_vault,
    validate_yaml_frontmatter,
    yaml_scalar,
)
from scripts.org_parser import (
    build_vault_index,
    parse_filetags,
    parse_org_file,
    parse_roam_aliases,
)
from scripts.update_tags import update_tags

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
        index = build_vault_index(REPO_ROOT)
        self.assertEqual(len(index.docs), 75)
        self.assertEqual(index.warnings, [])
        errors = validate_vault(REPO_ROOT, REPO_ROOT / "docs-md")
        self.assertEqual(errors, [])

        # Also test full fresh conversion into a temp directory
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = Path(tmp) / "vault"
            _, written = convert_vault(REPO_ROOT, out_dir)
            self.assertEqual(len(written), 75)
            self.assertEqual(validate_vault(REPO_ROOT, out_dir), [])


if __name__ == "__main__":
    unittest.main()
