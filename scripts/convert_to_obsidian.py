#!/usr/bin/env python3
"""Convert Org-roam .org files in braindump to Obsidian & MkDocs Markdown.

Features:
- Pure Python 3 standard library (no Pandoc, Emacs, org-roam.db, or Clojure required).
- Emits Obsidian Properties & MkDocs-compatible YAML frontmatter (title, date,
  author, aliases, tags, refs, id).
- Resolves both Org-roam v2 [[id:<uuid>]] and [[file:...]] links to clean
  relative Markdown links [label](relative/path.md), working in both Obsidian
  and MkDocs.
- Preserves fenced code blocks, blockquotes, checkboxes, LaTeX math & export
  blocks, and generates clean "See also (generated)" sections from tags + backlinks.
- Built-in --check validator to verify parsing and link/frontmatter integrity
  across the entire repository.
"""

from __future__ import annotations

import argparse
import os
import re
import sys
import textwrap
from pathlib import Path
from typing import Dict, List, Optional, Tuple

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
)

# YAML scalars that must be quoted so YAML parsers keep them as strings
YAML_RESERVED = {
    "true",
    "false",
    "yes",
    "no",
    "on",
    "off",
    "null",
    "~",
}

YAML_SPECIAL_CHARS_RE = re.compile(r'[:#\[\]\{\},&\*\?\|!%@`\'\"\\]')
YAML_NUMBER_RE = re.compile(r"^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$")
ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

LIST_ITEM_RE = re.compile(r"^([ \t]*)([-+*]|(?:\d+[.)]))([ \t]+)(.*)$")
CHECKBOX_RE = re.compile(r"^\[([ Xx-])\][ \t]+(.*)$")
DESC_LIST_RE = re.compile(r"^(.+?)[ \t]+::[ \t]*(.*)$")
ORG_TABLE_SEP_RE = re.compile(r"^[ \t]*\|[-+:]+\|[ \t]*$")
ORG_COMMENT_RE = re.compile(r"^[ \t]*#(?:[ \t].*|$)")
PLANNING_RE = re.compile(r"^[ \t]*(?:CLOSED|SCHEDULED|DEADLINE):[ \t]+.*$")

# Org emphasis: pre-char must be start/whitespace/open-punct; post-char must be end/whitespace/punct
# Marker cannot be immediately followed or preceded by whitespace.
INLINE_CODE_RE = re.compile(
    r"(^|[\s(\[{'\"—–-])([~=])([^\s~=]|[^\s].*?[^\s])\2(?=$|[\s.,;:!?)\]}'\"—–-])"
)
BOLD_RE = re.compile(
    r"(^|[\s(\[{'\"—–-])\*([^\s*]|[^\s*].*?[^\s*])\*(?=$|[\s.,;:!?)\]}'\"—–-])"
)
ITALIC_RE = re.compile(
    r"(^|[\s(\[{'\"—–-])/([^\s/]|[^\s/].*?[^\s/])/(?=$|[\s.,;:!?)\]}'\"—–-])"
)
STRIKE_RE = re.compile(
    r"(^|[\s(\[{'\"—–-])\+([^\s+]|[^\s+].*?[^\s+])\+(?=$|[\s.,;:!?)\]}'\"—–-])"
)
URL_RE = re.compile(r"https?://[^\s<>)\]]+")
INLINE_MATH_RE = re.compile(r"(?<!\\)\$(?!\$)(?:\\\$|[^$\n])+?(?<!\\)\$")
MULTILINE_MATH_RE = re.compile(r"(?<!\\)\$(?!\$)(?:\\\$|[^$])+?(?<!\\)\$")

LANG_MAP = {
    "emacs-lisp": "elisp",
    "sh": "bash",
    "shell": "bash",
    "r": "r",
    "R": "r",
}


def yaml_scalar(value: str, allow_bare_date: bool = False) -> str:
    """Format a Python string as a safe YAML scalar."""
    if allow_bare_date and ISO_DATE_RE.match(value):
        return value
    if (
        not value
        or value != value.strip()
        or value.startswith("-")
        or value.lower() in YAML_RESERVED
        or YAML_NUMBER_RE.match(value)
        or ISO_DATE_RE.match(value)
        or YAML_SPECIAL_CHARS_RE.search(value)
        or "\n" in value
    ):
        escaped = value.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")
        return f'"{escaped}"'
    return value


def render_frontmatter(doc: OrgDocument) -> str:
    """Render Obsidian & MkDocs compatible YAML frontmatter for an OrgDocument."""
    lines: List[str] = ["---"]
    if doc.title:
        lines.append(f"title: {yaml_scalar(doc.title)}")
    if doc.date:
        lines.append(f"date: {yaml_scalar(doc.date, allow_bare_date=True)}")
    if doc.author:
        lines.append(f"author: {yaml_scalar(doc.author)}")
    if doc.aliases:
        lines.append("aliases:")
        for alias in doc.aliases:
            lines.append(f"  - {yaml_scalar(alias)}")
    if doc.tags:
        lines.append("tags:")
        for tag in doc.tags:
            lines.append(f"  - {yaml_scalar(tag)}")
    if doc.refs:
        lines.append("refs:")
        for ref in doc.refs:
            lines.append(f"  - {yaml_scalar(ref)}")
    if doc.node_id:
        lines.append(f"id: {yaml_scalar(doc.node_id)}")
    lines.append("---")
    return "\n".join(lines)


def _encode_md_url(url: str) -> str:
    """Escape characters that break Markdown [label](url) destinations."""
    return url.replace(" ", "%20").replace("(", "%28").replace(")", "%29")


def _rel_md_path(source_org_rel: str, target_org_rel: str) -> str:
    """Compute POSIX relative .md path from source_org_rel to target_org_rel."""
    src_dir = Path(source_org_rel).parent.as_posix()
    target_md = str(Path(target_org_rel).with_suffix(".md").as_posix())
    rel = os.path.relpath(target_md, start=src_dir).replace("\\", "/")
    return rel


def _resolve_org_link_to_md(
    raw_target: str, label: Optional[str], doc: OrgDocument, index: VaultIndex
) -> str:
    """Convert a single Org [[target][label]] or [[target]] link to Markdown."""
    raw_target = raw_target.strip()
    if raw_target.startswith("id:"):
        uid = raw_target[3:].strip()
        target_doc = index.by_id.get(uid)
        if target_doc is not None:
            rel = _rel_md_path(doc.rel_path, target_doc.rel_path)
            text = label if (label is not None and label.strip()) else target_doc.title
            return f"[{text}]({_encode_md_url(rel)})"
        # Unresolved id fallback (caught by --check)
        text = label if (label is not None and label.strip()) else uid
        return f"[{text}](id:{uid})"

    if raw_target.startswith("file:"):
        fpath = raw_target[5:].strip()
        # Split optional ::search or #anchor
        anchor = ""
        if "#" in fpath:
            fpath, frag = fpath.split("#", 1)
            anchor = f"#{frag}"
        if fpath.endswith(".org"):
            # Resolve through VaultIndex if possible for canonical normalized relative path
            src_dir = Path(doc.rel_path).parent
            norm_target = os.path.normpath((src_dir / fpath).as_posix()).replace("\\", "/")
            if norm_target.startswith("./"):
                norm_target = norm_target[2:]
            target_doc = index.by_path.get(norm_target)
            if target_doc is not None:
                rel = _rel_md_path(doc.rel_path, target_doc.rel_path)
                text = label if (label is not None and label.strip()) else target_doc.title
                return f"[{text}]({_encode_md_url(rel)}{anchor})"
            fpath = fpath[:-4] + ".md"
        text = label if (label is not None and label.strip()) else fpath
        return f"[{text}]({_encode_md_url(fpath)}{anchor})"

    if raw_target.startswith(("http://", "https://", "mailto:")):
        encoded = _encode_md_url(raw_target)
        if label is not None and label.strip():
            return f"[{label}]({encoded})"
        return f"<{raw_target}>"

    if raw_target.endswith(".org"):
        md_target = raw_target[:-4] + ".md"
        text = label if (label is not None and label.strip()) else md_target
        return f"[{text}]({_encode_md_url(md_target)})"

    text = label if (label is not None and label.strip()) else raw_target
    return f"[{text}]({_encode_md_url(raw_target)})"


def _format_inline_code(content: str) -> str:
    """Wrap inline code safely in Markdown backticks."""
    if "`" not in content:
        return f"`{content}`"
    # Use double backticks with padding if content starts/ends with backtick
    if content.startswith("`") or content.endswith("`"):
        return f"`` {content} ``"
    return f"``{content}``"


def convert_inline(text: str, doc: OrgDocument, index: VaultIndex) -> str:
    """Convert Org inline markup (links, code, bold, italic, strike, LaTeX emph) to Markdown.

    Uses placeholder tokens so inline code, URLs, Markdown links, and inline math
    are never mangled by bold/italic/strike regex passes.
    """
    placeholders: List[str] = []

    def stash(rendered: str) -> str:
        token = f"\x00PH{len(placeholders)}\x00"
        placeholders.append(rendered)
        return token

    # 1. Stash inline code (~code~ and =verbatim=) first
    def repl_code(m: re.Match) -> str:
        return m.group(1) + stash(_format_inline_code(m.group(3)))

    text = INLINE_CODE_RE.sub(repl_code, text)

    # 2. Convert & stash Org links [[target][label]] and [[target]]
    def repl_link(m: re.Match) -> str:
        rendered = _resolve_org_link_to_md(m.group(1), m.group(2), doc, index)
        return stash(rendered)

    text = ORG_LINK_RE.sub(repl_link, text)

    # 3. Stash bare http(s):// URLs so /italic/ never matches inside URLs
    text = URL_RE.sub(lambda m: stash(m.group(0)), text)

    # 4. Stash inline LaTeX math $...$ so * and / inside math are preserved
    text = INLINE_MATH_RE.sub(lambda m: stash(m.group(0)), text)

    # 5. Convert inline LaTeX emphasis/bold occasionally used in Org notes (e.g. \emph{into})
    text = re.sub(r"\\emph\{([^{}]+)\}", r"*\1*", text)
    text = re.sub(r"\\textbf\{([^{}]+)\}", r"**\1**", text)

    # 6. Convert Org *bold*, /italic/, +strike+
    text = BOLD_RE.sub(r"\1**\2**", text)
    text = ITALIC_RE.sub(r"\1*\2*", text)
    text = STRIKE_RE.sub(r"\1~~\2~~", text)

    # Restore stashed tokens (in reverse order in case of nesting)
    for i in range(len(placeholders) - 1, -1, -1):
        text = text.replace(f"\x00PH{i}\x00", placeholders[i])

    return text


def _convert_latex_export_block(lines: List[str]) -> List[str]:
    """Convert a #+begin_export latex block into Obsidian & MkDocs Markdown."""
    raw = textwrap.dedent("\n".join(lines))
    out: List[str] = []
    raw_lines = raw.splitlines()
    i = 0
    n = len(raw_lines)
    list_stack: List[str] = []
    para_buf: List[Tuple[str, str]] = []  # (prefix, text)

    def flush_para() -> None:
        if not para_buf:
            return
        first_prefix = para_buf[0][0]
        cont_prefix = (
            para_buf[1][0]
            if len(para_buf) > 1
            else ("    " * len(list_stack) if first_prefix.endswith(("- ", ". ")) else first_prefix)
        )
        joined = "\n".join(text for _, text in para_buf)
        cleaned = _clean_latex_inline(joined)
        for line_idx, ln in enumerate(cleaned.splitlines()):
            pref = first_prefix if line_idx == 0 else cont_prefix
            out.append(f"{pref}{ln}" if ln else "")
        para_buf.clear()

    while i < n:
        line = raw_lines[i]
        stripped = line.strip()

        # Skip multicols wrappers
        if re.match(r"^\\begin\{multicols\*?\}(?:\{\d+\})?$", stripped) or re.match(
            r"^\\end\{multicols\*?\}$", stripped
        ):
            flush_para()
            i += 1
            continue

        # Convert \begin{lstlisting}[language=R] ... \end{lstlisting}
        m_lst = re.match(r"^\\begin\{lstlisting\}(?:\[(.*?)\])?$", stripped)
        if m_lst:
            flush_para()
            opts = m_lst.group(1) or ""
            m_lang = re.search(r"language\s*=\s*([A-Za-z0-9_+-]+)", opts)
            lang = LANG_MAP.get(m_lang.group(1), m_lang.group(1).lower()) if m_lang else ""
            code_lines: List[str] = []
            i += 1
            while i < n and not re.match(r"^\\end\{lstlisting\}$", raw_lines[i].strip()):
                code_lines.append(raw_lines[i])
                i += 1
            i += 1  # consume \end{lstlisting}
            dedented = textwrap.dedent("\n".join(code_lines)).strip("\n")
            out.append("")
            out.append(f"```{lang}")
            out.extend(dedented.splitlines())
            out.append("```")
            out.append("")
            continue

        # Convert \begin{align*} ... \end{align*} to $$\n\begin{aligned}\n...\n\end{aligned}\n$$
        m_align = re.match(r"^\\begin\{(align\*?)\}$", stripped)
        if m_align:
            flush_para()
            env = m_align.group(1)
            math_lines: List[str] = []
            i += 1
            while i < n and not re.match(rf"^\\end\{{{re.escape(env)}\}}$", raw_lines[i].strip()):
                math_lines.append(raw_lines[i])
                i += 1
            i += 1  # consume \end{align*}
            dedented = textwrap.dedent("\n".join(math_lines)).strip("\n")
            out.append("")
            out.append("$$")
            out.append("\\begin{aligned}")
            out.extend(dedented.splitlines())
            out.append("\\end{aligned}")
            out.append("$$")
            out.append("")
            continue

        # Convert itemize / enumerate
        if stripped == r"\begin{itemize}":
            flush_para()
            list_stack.append("ul")
            i += 1
            continue
        if stripped == r"\begin{enumerate}":
            flush_para()
            list_stack.append("ol")
            i += 1
            continue
        if stripped in (r"\end{itemize}", r"\end{enumerate}"):
            flush_para()
            if list_stack:
                list_stack.pop()
            out.append("")
            i += 1
            continue

        # Convert \paragraph{Title} (optionally followed by text on same line)
        m_para = re.match(r"^\\paragraph\{([^}]+)\}(.*)$", stripped)
        if m_para:
            flush_para()
            heading = m_para.group(1).strip()
            rest = m_para.group(2).strip()
            out.append("")
            out.append(f"### {heading}")
            out.append("")
            if rest:
                para_buf.append(("", rest))
            i += 1
            continue

        # Convert \item
        m_item = re.match(r"^\\item\b[ \t]*(.*)$", stripped)
        if m_item:
            flush_para()
            indent = "    " * max(0, len(list_stack) - 1)
            bullet = "1." if (list_stack and list_stack[-1] == "ol") else "-"
            item_text = m_item.group(1).strip()
            if out and out[-1] != "" and len(list_stack) <= 1 and not out[-1].lstrip().startswith(("-", "1.")):
                out.append("")
            para_buf.append((f"{indent}{bullet} ", item_text))
            i += 1
            continue

        if not stripped:
            flush_para()
            out.append("")
        else:
            if para_buf and para_buf[0][0].endswith(("- ", ". ")):
                # Continuation line of a LaTeX \item
                cont_prefix = "    " * len(list_stack)
                para_buf.append((cont_prefix, stripped))
            else:
                prefix = "    " * len(list_stack) if list_stack else ""
                para_buf.append((prefix, stripped))
        i += 1

    flush_para()
    return out


def _clean_latex_inline(text: str) -> str:
    """Convert basic LaTeX text formatting commands outside math spans."""
    placeholders: List[str] = []

    def stash(m: re.Match) -> str:
        tok = f"\x00LPH{len(placeholders)}\x00"
        placeholders.append(m.group(0))
        return tok

    text = MULTILINE_MATH_RE.sub(stash, text)
    text = re.sub(r"\\textbf\{([^{}]+)\}", lambda m: "**" + re.sub(r"\s+", " ", m.group(1)) + "**", text)
    text = re.sub(r"\\emph\{([^{}]+)\}", lambda m: "*" + re.sub(r"\s+", " ", m.group(1)) + "*", text)
    text = re.sub(r"\\textit\{([^{}]+)\}", lambda m: "*" + re.sub(r"\s+", " ", m.group(1)) + "*", text)
    text = text.replace(r"\%", "%")
    for idx in range(len(placeholders) - 1, -1, -1):
        text = text.replace(f"\x00LPH{idx}\x00", placeholders[idx])
    return text


def _compute_list_level(indent: int, indent_stack: List[int]) -> int:
    """Track Org list indentation levels and return 0-based nesting depth."""
    while indent_stack and indent < indent_stack[-1]:
        indent_stack.pop()
    if not indent_stack or indent > indent_stack[-1]:
        indent_stack.append(indent)
    return len(indent_stack) - 1


def convert_body(doc: OrgDocument, index: VaultIndex, include_see_also: bool = True) -> str:
    """Convert an OrgDocument's body lines to Obsidian & MkDocs Markdown."""
    lines = doc.body_lines
    n = len(lines)
    i = 0
    out: List[str] = []

    list_indent_stack: List[int] = []
    in_see_also = False
    see_also_level: Optional[int] = None
    emitted_see_also = False

    def emit_see_also() -> None:
        nonlocal emitted_see_also
        if emitted_see_also or not include_see_also:
            return
        emitted_see_also = True
        entries = index.related_entries(doc)
        if not entries:
            return
        if out and out[-1] != "":
            out.append("")
        out.append(f"## {SEE_ALSO_TITLE}")
        out.append("")
        for entry in entries:
            rel_path = _rel_md_path(doc.rel_path, entry.doc.rel_path)
            rel_url = _encode_md_url(rel_path)
            link = f"- [{entry.doc.title}]({rel_url})"
            has_existing = "tag" in entry.sources or "backlink" in entry.sources
            if "semantic" in entry.sources and entry.score is not None:
                if has_existing:
                    out.append(f"{link} *(similarity: {entry.score:.2f})*")
                else:
                    out.append(f"{link} *(similar: {entry.score:.2f})*")
            else:
                out.append(link)

    while i < n:
        line = lines[i]

        # Skip existing "See also (generated)" section body (regenerated cleanly)
        if in_see_also:
            m_h = HEADING_RE.match(line)
            if m_h and see_also_level is not None and len(m_h.group(1)) <= see_also_level:
                in_see_also = False
            else:
                i += 1
                continue

        # Skip Org comment lines (# ...)
        if ORG_COMMENT_RE.match(line):
            i += 1
            continue

        # Skip Org planning lines (CLOSED:, SCHEDULED:, DEADLINE:)
        if PLANNING_RE.match(line):
            i += 1
            continue

        # Headings
        m_head = HEADING_RE.match(line)
        if m_head:
            level = len(m_head.group(1))
            heading_text = m_head.group(2).strip()
            list_indent_stack.clear()

            if heading_text == SEE_ALSO_TITLE:
                in_see_also = True
                see_also_level = level
                emit_see_also()
                i += 1
                continue

            rendered_heading = convert_inline(heading_text, doc, index)
            if out and out[-1] != "":
                out.append("")
            out.append(f"{'#' * level} {rendered_heading}")
            out.append("")
            i += 1
            continue

        # Blocks: #+begin_src, #+begin_quote, #+begin_export
        m_begin = BLOCK_BEGIN_RE.match(line)
        if m_begin:
            block_indent = len(m_begin.group(1).expandtabs(4))
            block_type = m_begin.group(2).lower()
            block_args = (m_begin.group(3) or "").strip()
            block_lines: List[str] = []
            i += 1
            while i < n:
                m_end = BLOCK_END_RE.match(lines[i])
                if m_end and m_end.group(1).lower() == block_type:
                    i += 1
                    break
                block_lines.append(lines[i])
                i += 1

            # Determine if this block is nested inside an active list item
            md_indent = ""
            if list_indent_stack and block_indent > list_indent_stack[0]:
                # Nest inside the deepest list item whose indent is <= block_indent
                depth = sum(1 for ind in list_indent_stack if ind < block_indent)
                md_indent = "    " * max(1, depth)

            if block_type == "src":
                raw_lang = block_args.split()[0] if block_args else ""
                lang = LANG_MAP.get(raw_lang, raw_lang.lower())
                dedented = textwrap.dedent("\n".join(block_lines)).strip("\n")
                if out and out[-1] != "":
                    out.append("")
                out.append(f"{md_indent}```{lang}")
                for cl in dedented.splitlines():
                    out.append(f"{md_indent}{cl}" if cl else "")
                out.append(f"{md_indent}```")
                out.append("")
            elif block_type == "quote":
                dedented = textwrap.dedent("\n".join(block_lines)).strip("\n")
                if out and out[-1] != "":
                    out.append("")
                for ql in dedented.splitlines():
                    if ql.strip():
                        out.append(f"{md_indent}> {convert_inline(ql.strip(), doc, index)}")
                    else:
                        out.append(f"{md_indent}>")
                out.append("")
            elif block_type == "export" and block_args.lower() == "latex":
                out.extend(_convert_latex_export_block(block_lines))
            else:
                dedented = textwrap.dedent("\n".join(block_lines)).strip("\n")
                if out and out[-1] != "":
                    out.append("")
                for bl in dedented.splitlines():
                    out.append(convert_inline(bl, doc, index))
                out.append("")
            continue

        # Blank line
        if not line.strip():
            if out and out[-1] != "":
                out.append("")
            i += 1
            continue

        # List items (-, +, *, or 1. / 1))
        m_list = LIST_ITEM_RE.match(line)
        if m_list:
            was_in_list = bool(list_indent_stack)
            indent = len(m_list.group(1).expandtabs(4))
            marker = m_list.group(2)
            content = m_list.group(4).strip()
            depth = _compute_list_level(indent, list_indent_stack)
            md_indent = "    " * depth

            # Ensure a blank line precedes a new top-level list after a paragraph
            # (required by Python-Markdown/MkDocs and clean in Obsidian)
            if not was_in_list and depth == 0 and out and out[-1] != "":
                out.append("")

            # Normalize ordered/unordered marker
            if marker[0].isdigit():
                md_marker = marker.rstrip(")")
                if not md_marker.endswith("."):
                    md_marker += "."
            else:
                md_marker = "-"

            # Check for Org checkbox [X], [ ], [-]
            m_cb = CHECKBOX_RE.match(content)
            if m_cb:
                state = m_cb.group(1)
                cb_text = m_cb.group(2).strip()
                md_state = "x" if state in ("X", "x") else ("-" if state == "-" else " ")
                rendered = convert_inline(cb_text, doc, index)
                out.append(f"{md_indent}{md_marker} [{md_state}] {rendered}")
            else:
                # Check for Org description list item: term :: definition
                m_desc = DESC_LIST_RE.match(content)
                if m_desc and "://" not in m_desc.group(1):
                    term = convert_inline(m_desc.group(1).strip(), doc, index)
                    defn = convert_inline(m_desc.group(2).strip(), doc, index)
                    out.append(f"{md_indent}{md_marker} **{term}**: {defn}" if defn else f"{md_indent}{md_marker} **{term}**:")
                else:
                    rendered = convert_inline(content, doc, index)
                    out.append(f"{md_indent}{md_marker} {rendered}")
            i += 1
            continue

        # Org table separator line: convert + junctions to | without inline markup
        if ORG_TABLE_SEP_RE.match(line):
            list_indent_stack.clear()
            out.append(line.strip().replace("+", "|"))
            i += 1
            continue

        # Regular text / continuation line
        indent = len(line) - len(line.lstrip(" \t"))
        stripped = line.strip()
        if list_indent_stack and indent > list_indent_stack[-1]:
            # Continuation line of the current list item
            cont_indent = "    " * len(list_indent_stack)
            out.append(f"{cont_indent}{convert_inline(stripped, doc, index)}")
        else:
            list_indent_stack.clear()
            if stripped.startswith("|") and out and out[-1] != "" and not out[-1].startswith("|"):
                out.append("")
            out.append(convert_inline(stripped, doc, index))
        i += 1

    # Append generated See also at end if not already emitted
    emit_see_also()

    # Collapse runs of >1 consecutive blank lines and strip leading/trailing blanks
    cleaned: List[str] = []
    for ln in out:
        if ln == "" and (not cleaned or cleaned[-1] == ""):
            continue
        cleaned.append(ln)
    while cleaned and cleaned[-1] == "":
        cleaned.pop()

    return "\n".join(cleaned)


def convert_document(doc: OrgDocument, index: VaultIndex, include_see_also: bool = True) -> str:
    """Convert an OrgDocument into a complete Obsidian + MkDocs Markdown string."""
    frontmatter = render_frontmatter(doc)
    body = convert_body(doc, index, include_see_also=include_see_also)
    if body:
        return f"{frontmatter}\n\n{body}\n"
    return f"{frontmatter}\n"


def convert_vault(
    root: Path,
    output_dir: Path,
    include_see_also: bool = True,
    semantic_path: Optional[Path] = None,
    include_semantic: bool = True,
) -> Tuple[VaultIndex, List[Path]]:
    """Convert all .org files under root into output_dir."""
    index = build_vault_index(
        root,
        semantic_path=semantic_path,
        include_semantic=include_semantic,
    )
    written: List[Path] = []
    for doc in index.docs:
        out_path = output_dir / Path(doc.rel_path).with_suffix(".md")
        out_path.parent.mkdir(parents=True, exist_ok=True)
        md_content = convert_document(doc, index, include_see_also=include_see_also)
        out_path.write_text(md_content, encoding="utf-8")
        written.append(out_path)
    return index, written


def validate_yaml_frontmatter(text: str, rel_path: str) -> List[str]:
    """Validate basic YAML frontmatter structure without requiring PyYAML."""
    errors: List[str] = []
    lines = text.splitlines()
    if not lines or lines[0] != "---":
        return [f"{rel_path}: missing YAML frontmatter opening ---"]
    try:
        end_idx = lines.index("---", 1)
    except ValueError:
        return [f"{rel_path}: unclosed YAML frontmatter"]

    fm_lines = lines[1:end_idx]
    if not fm_lines:
        return [f"{rel_path}: empty YAML frontmatter"]

    # If PyYAML is installed, run full strict parse too
    try:
        import yaml  # type: ignore

        data = yaml.safe_load("\n".join(fm_lines))
        if not isinstance(data, dict):
            errors.append(f"{rel_path}: YAML frontmatter is not a mapping")
        elif "title" not in data:
            errors.append(f"{rel_path}: YAML frontmatter missing 'title'")
    except ImportError:
        import json

        has_title = False
        in_list = False
        for fm_no, ln in enumerate(fm_lines, 2):
            if ln.startswith("  - "):
                if not in_list:
                    errors.append(f"{rel_path}:{fm_no}: YAML list item without parent key")
                val = ln[4:]
                if val.startswith('"'):
                    try:
                        json.loads(val)
                    except ValueError as exc:
                        errors.append(f"{rel_path}:{fm_no}: invalid quoted YAML scalar: {exc}")
                elif ": " in val or val.endswith(":"):
                    errors.append(f"{rel_path}:{fm_no}: unquoted colon in YAML list item: {val!r}")
                continue
            m_kv = re.match(r"^([A-Za-z_][A-Za-z0-9_-]*):(.*)$", ln)
            if not m_kv:
                errors.append(f"{rel_path}:{fm_no}: invalid YAML frontmatter line: {ln!r}")
                continue
            key, rest = m_kv.group(1), m_kv.group(2)
            if key == "title":
                has_title = True
            if rest == "":
                in_list = True
            elif rest.startswith(" "):
                in_list = False
                val = rest[1:]
                if val.startswith('"'):
                    try:
                        json.loads(val)
                    except ValueError as exc:
                        errors.append(f"{rel_path}:{fm_no}: invalid quoted YAML scalar: {exc}")
                elif ": " in val or val.endswith(":"):
                    errors.append(f"{rel_path}:{fm_no}: unquoted colon in YAML value: {val!r}")
            else:
                errors.append(f"{rel_path}:{fm_no}: missing space after colon in YAML line: {ln!r}")
        if not has_title:
            errors.append(f"{rel_path}: YAML frontmatter missing 'title'")
    except Exception as exc:
        errors.append(f"{rel_path}: invalid YAML frontmatter: {exc}")
    return errors


def validate_vault(
    root: Path,
    output_dir: Path,
    semantic_path: Optional[Path] = None,
    include_semantic: bool = True,
) -> List[str]:
    """Validate all .org source files and generated Markdown files in output_dir."""
    errors: List[str] = []
    index = build_vault_index(
        root,
        semantic_path=semantic_path,
        include_semantic=include_semantic,
    )
    errors.extend(index.warnings)

    md_link_re = re.compile(r"(?<!!)\[([^\]]*)\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")

    for doc in index.docs:
        md_rel = Path(doc.rel_path).with_suffix(".md")
        md_path = output_dir / md_rel
        if not md_path.exists():
            errors.append(f"{md_rel.as_posix()}: missing generated Markdown file")
            continue

        text = md_path.read_text(encoding="utf-8")
        errors.extend(validate_yaml_frontmatter(text, md_rel.as_posix()))

        # Check fenced code blocks are balanced and inspect links outside fences
        in_fence = False
        for line_no, line in enumerate(text.splitlines(), 1):
            stripped = line.lstrip()
            if stripped.startswith("```"):
                in_fence = not in_fence
                continue
            if in_fence:
                continue

            if '<span class="todo' in line:
                errors.append(f"{md_rel.as_posix()}:{line_no}: raw HTML TODO span found")

            # Strip inline backtick spans before checking links
            no_code = re.sub(r"`+[^`]+`+", "", line)
            for m in md_link_re.finditer(no_code):
                target = m.group(2)
                if target.startswith(("http://", "https://", "mailto:", "#")):
                    continue
                if "id:" in target:
                    errors.append(
                        f"{md_rel.as_posix()}:{line_no}: unresolved Org-roam id link {target!r}"
                    )
                    continue
                clean_target = target.split("#", 1)[0].replace("%20", " ").replace("%28", "(").replace("%29", ")")
                if clean_target.endswith(".org"):
                    errors.append(
                        f"{md_rel.as_posix()}:{line_no}: unconverted .org link {target!r}"
                    )
                    continue
                resolved = (md_path.parent / clean_target).resolve()
                if not resolved.exists():
                    static_docs_target = (root / "docs" / md_rel.parent / clean_target).resolve()
                    static_web_target = (root / "web" / md_rel.parent / clean_target).resolve()
                    if not (static_docs_target.exists() or static_web_target.exists()):
                        errors.append(
                            f"{md_rel.as_posix()}:{line_no}: broken relative link {target!r}"
                        )

        if in_fence:
            errors.append(f"{md_rel.as_posix()}: unclosed fenced code block")

    return errors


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
        description="Convert Org-roam .org notes to Obsidian & MkDocs Markdown."
    )
    parser.add_argument("--root", type=Path, default=Path("."), help="Repository root directory")
    parser.add_argument(
        "--output", type=Path, default=Path("docs-md"), help="Output Markdown directory"
    )
    parser.add_argument(
        "--no-see-also",
        action="store_true",
        help="Do not auto-generate 'See also (generated)' sections",
    )
    parser.add_argument(
        "--semantic-file",
        type=Path,
        default=None,
        help="Path to semantic_neighbors.json (default: <root>/data/semantic_neighbors.json)",
    )
    parser.add_argument(
        "--no-semantic",
        action="store_true",
        help="Disable semantic neighbors in generated 'See also (generated)' sections",
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Validate .org parsing and generated Markdown without writing files",
    )
    parser.add_argument(
        "--verify",
        action="store_true",
        help="Run validation after converting files",
    )
    args = parser.parse_args(argv)

    root = args.root.resolve()
    output_dir = (args.output if args.output.is_absolute() else root / args.output).resolve()
    semantic_path = _resolve_semantic_arg(root, args.semantic_file)
    include_semantic = not args.no_semantic

    if args.check:
        errors = validate_vault(
            root,
            output_dir,
            semantic_path=semantic_path,
            include_semantic=include_semantic,
        )
        if errors:
            for err in errors:
                print(f"ERROR: {err}", file=sys.stderr)
            print(f"Validation failed with {len(errors)} error(s).", file=sys.stderr)
            return 1
        index = build_vault_index(
            root,
            semantic_path=semantic_path,
            include_semantic=include_semantic,
        )
        print(f"OK: verified {len(index.docs)} Org files and generated Markdown in {output_dir.relative_to(root) if output_dir.is_relative_to(root) else output_dir}")
        return 0

    index, written = convert_vault(
        root,
        output_dir,
        include_see_also=not args.no_see_also,
        semantic_path=semantic_path,
        include_semantic=include_semantic,
    )
    print(f"Converted {len(written)} .org files -> {output_dir}")
    if index.warnings:
        for w in index.warnings:
            print(f"WARNING: {w}", file=sys.stderr)

    if args.verify:
        errors = validate_vault(
            root,
            output_dir,
            semantic_path=semantic_path,
            include_semantic=include_semantic,
        )
        if errors:
            for err in errors:
                print(f"ERROR: {err}", file=sys.stderr)
            print(f"Verification failed with {len(errors)} error(s).", file=sys.stderr)
            return 1
        print(f"Verified {len(written)} Markdown files: 0 errors.")

    return 0


if __name__ == "__main__":
    sys.exit(main())
