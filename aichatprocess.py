#!/usr/bin/env python3
"""
aichatprocess.py — Convert a marked-up AI chat transcript (Markdown) into a complete,
self-contained HTML page plus a separate CSS file.

The transcript is plain Markdown where each turn begins with a line that
identifies the speaker, e.g.:

    # **[USER]**
    Tell me about gravity?
    # **[CHATBOT]**
    Gravity is the force that ...

Role-line matching is flexible: '# **[USER]**', '[user]' and '## [Chatbot]:'
all work (case-insensitive). The marker must be a heading or sit on a line of
its own, so a sentence or code block that merely mentions [USER] is left alone.

The Markdown inside each turn is converted to HTML with markdown-it-py, the
Python port of the library the web and desktop apps use. Raw HTML in a transcript
is shown as text, never interpreted as page markup.

No LaTeX/math handling: math written as plain text is left as plain text.

If no --source is given, the tool reads aichat.txt, falling back to aichat.md
when aichat.txt is absent. A user who prefers a Markdown editor can keep the
transcript as aichat.md with no extra flags.

CSS behaviour (--write-css):
    never       Leave the CSS file untouched; only link to it. Template ignored.
    if-missing  Write the CSS file only if it does not already exist (default).
    overwrite   Always (re)write the CSS file.
When writing, the external template (default: aichat-template.css) is used if
present; otherwise an internal default stylesheet is written.

The generated CSS is scoped under '.ai-chat-page' so the snippet can be pasted
into pages that have their own, differing CSS without the two interfering.
(Full isolation would require an iframe or Shadow DOM, which would defeat the
copy-a-snippet goal; scoping is the deliberate trade-off.)
"""

from __future__ import annotations

import argparse
import html
import os
import re
import sys
from pathlib import Path

try:
    from markdown_it import MarkdownIt
except ImportError:  # pragma: no cover
    sys.stderr.write(
        "Error: the 'markdown-it-py' package is required. Install it with:\n"
        "    pip install -r requirements.txt\n"
        "or\n"
        "    pip install markdown-it-py\n"
    )
    raise SystemExit(1)


# --------------------------------------------------------------------------- #
# Defaults
# --------------------------------------------------------------------------- #

DEFAULT_SOURCE = "aichat.txt"
DEFAULT_SOURCE_FALLBACK = "aichat.md"
DEFAULT_OUTPUT = "aichat.html"
DEFAULT_CSS = "aichat.css"
DEFAULT_CSS_TEMPLATE = "aichat-template.css"

# A turn starts at a heading that opens with a role token ('# **[USER]** 10:32'),
# or at a line holding nothing but the token and punctuation ('[user]:').
ROLE_TOKENS = {
    "USER": "user",
    "CHATBOT": "chatbot",
}
_TOKEN = r"\[\s*(USER|CHATBOT)\s*\]"
ROLE_LINE_RE = re.compile(
    rf"^\s*(?:#{{1,6}}\s*[*_]*\s*{_TOKEN}.*|[>*_\s]*{_TOKEN}[*_:\s]*)$", re.IGNORECASE)
# Starts with a token but has other text after it: not a marker, but worth a warning.
ROLE_LOOKALIKE_RE = re.compile(rf"^[>*_\s]*{_TOKEN}", re.IGNORECASE)

FENCE_RE = re.compile(r"^\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])\s+)?(`{3,}|~{3,})(.*)$")

ROLE_LABELS = {
    "user": "User",
    "chatbot": "Chatbot",
}


# --------------------------------------------------------------------------- #
# Transcript parsing
# --------------------------------------------------------------------------- #

def _role_of(line: str):
    """The role a marker line introduces, or None for an ordinary line."""
    match = ROLE_LINE_RE.match(line)
    return ROLE_TOKENS[(match.group(1) or match.group(2)).upper()] if match else None


def _fence(line: str):
    """(fence characters, text after them) if the line is a code fence."""
    match = FENCE_RE.match(line)
    if not match or (match.group(1)[0] == "`" and "`" in match.group(2)):
        return None
    return match.group(1), match.group(2).strip()


def _closes(fence, opener) -> bool:
    return not fence[1] and fence[0].startswith(opener[0])


def _code_lines(lines):
    """Indexes of lines inside closed code fences, where markers don't count,
    plus the indexes of fence lines to drop.

    An unclosed fence must not swallow the turns after it. So when a fence only
    closes beyond a role marker, believe it only if no new fence opens first
    and the fences in the rest of the transcript still pair up.

    Chatbots often return the whole transcript in one code block. A fence that
    opens before the first turn and runs past a marker is that wrapper: look
    inside it, and drop its leftover closing fence.
    """
    fences = [(i, f) for i, f in enumerate(map(_fence, lines)) if f]
    inside: set = set()
    unpaired = []
    wrapped = False
    n = 0
    while n < len(fences):
        start, opener = fences[n]
        close = next((m for m in range(n + 1, len(fences))
                      if _closes(fences[m][1], opener)), None)
        if close is not None:
            end = fences[close][0]
            if any(_role_of(ln) for ln in lines[start + 1:end]):
                if not any(_role_of(ln) for ln in lines[:start]):
                    wrapped = True
                    n += 1
                    continue
                reopened = any(f[1] for i, f in fences[n + 1:close]
                               if any(_role_of(ln) for ln in lines[start + 1:i]))
                still_open = None
                for _, f in fences[close + 1:]:
                    if still_open is None:
                        still_open = f
                    elif _closes(f, still_open):
                        still_open = None
                if reopened or still_open is not None:
                    close = None
        if close is None:
            if not opener[1]:
                unpaired.append(start)
            n += 1
        else:
            inside.update(range(start, end + 1))
            n = close + 1
    return inside, set(unpaired[-1:] if wrapped else ())


def parse_transcript(text: str):
    """Split a transcript into a list of (role, body_markdown) turns.

    A new turn begins at each role marker line outside a code block. Content
    before the first role line is ignored (with a warning).
    """
    turns = []
    current_role = None
    current_lines: list[str] = []
    preamble: list[str] = []

    def flush():
        if current_role is not None:
            body = "\n".join(current_lines).strip("\n")
            turns.append((current_role, body))

    lines = text.splitlines()
    code, dropped = _code_lines(lines)
    for i, line in enumerate(lines):
        if i in dropped:
            continue
        role = None if i in code else _role_of(line)
        if role is None and i not in code and ROLE_LOOKALIKE_RE.match(line):
            sys.stderr.write(
                f"Warning: line {i + 1} starts with a role marker but has other "
                "text on it, so it was not treated as a new turn:\n"
                f"  {line.strip()[:60]!r}\n"
            )
        if role:
            flush()
            current_role = role
            current_lines = []
        elif current_role is None:
            if line.strip():
                preamble.append(line)
        else:
            current_lines.append(line)

    flush()

    if preamble:
        sys.stderr.write(
            "Warning: text before the first role marker was ignored:\n"
            f"  {preamble[0][:60]!r}...\n"
        )
    return turns


# --------------------------------------------------------------------------- #
# Markdown -> HTML
# --------------------------------------------------------------------------- #

def _inline_math(state, silent: bool) -> bool:
    """$...$ or $$...$$ inside a paragraph. Like Pandoc, a single $ only opens
    maths when it hugs the text, so '$5 and $10' stays ordinary prose."""
    match = re.compile(r"\$\$.+?\$\$|\$(?!\s)[^$\n]+?(?<!\s)\$(?!\d)",
                       re.DOTALL).match(state.src, state.pos, state.posMax)
    if not match:
        return False
    if not silent:
        state.push("math", "", 0).content = match.group(0)
    state.pos = match.end()
    return True


def _block_math(state, start: int, end: int, silent: bool) -> bool:
    """A $$...$$ block spanning several lines."""
    def text(n):
        return state.src[state.bMarks[n] + state.tShift[n]:state.eMarks[n]].strip()

    if state.is_code_block(start) or not text(start).startswith("$$") \
            or "$$" in text(start)[2:]:
        return False
    for n in range(start + 1, end):
        if text(n).endswith("$$"):
            break
        if "$$" in text(n) or state.sCount[n] < state.blkIndent:
            return False
    else:
        return False
    if not silent:
        token = state.push("math_block", "", 0)
        token.block = True
        token.content = "\n".join(text(k) for k in range(start, n + 1))
        state.line = n + 1
    return True


def _render_image(self, tokens, idx, options, env) -> str:
    """Keep only http(s) image URLs; replace local/relative ones with a visible
    placeholder. The tool never references local files: a pasted transcript may
    contain ![](screenshot.png) pointing at something we don't have and
    shouldn't try to load, and a relative src could leak a path."""
    token = tokens[idx]
    if str(token.attrs.get("src", "")).lower().startswith(("http://", "https://")):
        token.attrSet("loading", "lazy")
        return self.image(tokens, idx, options, env)
    return ('<span class="ai-chat-img-missing" '
            'style="font-style:italic;opacity:0.7;">[image not included]</span>')


def make_markdown_converter() -> "MarkdownIt":
    # "js-default" has tables built in and matches the web and desktop apps.
    # html=False shows raw HTML as text and unsafe links (javascript:) are not
    # linked. breaks=True keeps single line breaks. A code block's language is
    # kept as a class so a highlighter can be added later.
    md = MarkdownIt("js-default", {"html": False, "breaks": True})
    # Carry maths through untouched (but escaped): Markdown would otherwise
    # mangle the backslashes and underscores. Code blocks never reach these.
    md.inline.ruler.before("escape", "math", _inline_math)
    md.block.ruler.before("paragraph", "math_block", _block_math,
                          {"alt": ["paragraph"]})
    md.add_render_rule("math", lambda self, t, i, o, e: html.escape(t[i].content))
    md.add_render_rule("math_block", lambda self, t, i, o, e:
                       f"<p>{html.escape(t[i].content)}</p>\n")
    md.add_render_rule("image", _render_image)
    return md


def turn_to_html(md: "MarkdownIt", role: str, body: str) -> str:
    inner = md.render(body)
    label = ROLE_LABELS.get(role, role.title())
    return (
        f'      <div class="ai-chat-turn ai-chat-turn--{role}">\n'
        f'        <div class="ai-chat-role" aria-hidden="true">{html.escape(label)}</div>\n'
        f'        <div class="ai-chat-bubble">\n'
        f"{_indent(inner, 10)}\n"
        f"        </div>\n"
        f"      </div>"
    )


def _indent(text: str, spaces: int) -> str:
    """Indent generated HTML for readability, except inside <pre>, where the
    extra spaces would show up in the code."""
    pad = " " * spaces
    out = []
    in_pre = False
    for line in text.split("\n"):
        out.append(line if in_pre or not line else pad + line)
        if "<pre" in line or "</pre>" in line:
            in_pre = line.rfind("<pre") > line.rfind("</pre>")
    return "\n".join(out).rstrip("\n")


# --------------------------------------------------------------------------- #
# Page assembly
# --------------------------------------------------------------------------- #

MARKER_STAR = "<!-- ******************************************** -->"


def _marker_block(label: str) -> str:
    stars = "\n".join([MARKER_STAR] * 5)
    label_line = f"<!-- {label:<44} -->"
    return f"{stars}\n{label_line}\n{stars}"


KATEX_VERSION = "0.16.9"

# Opt-in math rendering. KaTeX is loaded from a CDN and renders $...$ and
# $$...$$ in the browser. This is the one feature that makes the page depend on
# an external resource, so it is off unless --math is passed. It does not apply
# to the Word output (Word pastes static HTML and won't run the script).
def _katex_head(enabled: bool) -> str:
    if not enabled:
        return ""
    base = f"https://cdn.jsdelivr.net/npm/katex@{KATEX_VERSION}/dist"
    return (
        f'\n  <link rel="stylesheet" href="{base}/katex.min.css">\n'
        f'  <script defer src="{base}/katex.min.js"></script>\n'
        f'  <script defer src="{base}/contrib/auto-render.min.js"\n'
        f'          onload="renderMathInElement(document.body, {{delimiters: ['
        f"{{left:'$$',right:'$$',display:true}},"
        f"{{left:'$',right:'$',display:false}}]}});\"></script>"
    )


def build_html(turns, css_href: str, title: str, math: bool = False) -> str:
    md = make_markdown_converter()
    turn_html = "\n".join(turn_to_html(md, role, body) for role, body in turns)

    start_marker = _marker_block("COPY CHAT HTML START")
    end_marker = _marker_block("COPY CHAT HTML END")

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{html.escape(title)}</title>
  <link rel="stylesheet" href="{html.escape(css_href, quote=True)}">{_katex_head(math)}
</head>
<body>

{start_marker}

<div class="ai-chat-page">
  <div class="ai-chat-window">
    <div class="ai-chat-log">
{turn_html}
    </div>
  </div>
</div>

{end_marker}

</body>
</html>
"""


# --------------------------------------------------------------------------- #
# Word-friendly output
# --------------------------------------------------------------------------- #
#
# Word's HTML import ignores flexbox, alignment, border-radius and box-shadow,
# and handles linked CSS poorly. So the Word variant is a different build: a
# clean transcript (speaker label, then text), using only constructs Word keeps
# and INLINE styles on each element (these survive copy-paste). A linked
# stylesheet is also included so the page looks right in the browser before you
# copy from it.

# Inline style fragments per Word look. Each entry is the copy-paste-safe layer
# (inline styles survive the paste into Word). All three avoid flexbox, bubbles,
# alignment and dark backgrounds — the things Word strips or mishandles.
WORD_STYLES = {
    "default": {
        "turn":  "margin:0 0 18px 0; padding:0 0 14px 0; "
                 "",
        "role_user": "margin:0 0 6px 0; font-family:Arial,sans-serif; "
                     "font-size:11pt; font-weight:bold; color:#1a4f8b;",
        "role_bot":  "margin:0 0 6px 0; font-family:Arial,sans-serif; "
                     "font-size:11pt; font-weight:bold; color:#444444;",
        "body":  "margin:0; font-family:Calibri,Arial,sans-serif; "
                 "font-size:11pt; color:#1a1a1a; line-height:1.5;",
        "p":     "margin:0 0 8px 0;",
        "list":  "margin:0 0 8px 0; padding-left:22px;",
        "li":    "margin:0 0 3px 0;",
        "table": "border-collapse:collapse; margin:0 0 10px 0; width:100%;",
        "th":    "border:1.5px solid #666666; padding:4px 6px; font-family:Calibri,Arial,sans-serif; font-size:10pt; font-weight:bold; text-align:left; background:#f2f2f2;",
        "td":    "border:1.5px solid #666666; padding:4px 6px; font-family:Calibri,Arial,sans-serif; font-size:10pt; text-align:left; vertical-align:top;",
        "pre":   "margin:0 0 10px 0; padding:10px 12px; background:#f3f3f3; "
                 "border:1px solid #cccccc; font-family:Consolas,monospace; "
                 "font-size:10pt; white-space:pre-wrap;",
        "code":  "font-family:Consolas,monospace; font-size:10pt; background:#f3f3f3;",
    },
    # Tighter spacing and smaller type — fits a long transcript on fewer pages.
    "compact": {
        "turn":  "margin:0 0 9px 0; padding:0;",
        "role_user": "margin:0 0 2px 0; font-family:Arial,sans-serif; "
                     "font-size:10pt; font-weight:bold; color:#1a4f8b;",
        "role_bot":  "margin:0 0 2px 0; font-family:Arial,sans-serif; "
                     "font-size:10pt; font-weight:bold; color:#444444;",
        "body":  "margin:0; font-family:Calibri,Arial,sans-serif; "
                 "font-size:10pt; color:#1a1a1a; line-height:1.35;",
        "p":     "margin:0 0 5px 0;",
        "list":  "margin:0 0 5px 0; padding-left:20px;",
        "li":    "margin:0 0 1px 0;",
        "table": "border-collapse:collapse; margin:0 0 8px 0; width:100%;",
        "th":    "border:1.5px solid #666666; padding:3px 5px; font-family:Calibri,Arial,sans-serif; font-size:9pt; font-weight:bold; text-align:left; background:#f2f2f2;",
        "td":    "border:1.5px solid #666666; padding:3px 5px; font-family:Calibri,Arial,sans-serif; font-size:9pt; text-align:left; vertical-align:top;",
        "pre":   "margin:0 0 6px 0; padding:7px 9px; background:#f3f3f3; "
                 "border:1px solid #cccccc; font-family:Consolas,monospace; "
                 "font-size:9pt; white-space:pre-wrap;",
        "code":  "font-family:Consolas,monospace; font-size:9pt; background:#f3f3f3;",
    },
    # No rules, no colour — just bold black labels. Most neutral; reformats
    # cleanly into someone else's document template.
    "plain": {
        "turn":  "margin:0 0 14px 0; padding:0;",
        "role_user": "margin:0 0 4px 0; font-family:Calibri,Arial,sans-serif; "
                     "font-size:11pt; font-weight:bold; color:#000000;",
        "role_bot":  "margin:0 0 4px 0; font-family:Calibri,Arial,sans-serif; "
                     "font-size:11pt; font-weight:bold; color:#000000;",
        "body":  "margin:0; font-family:Calibri,Arial,sans-serif; "
                 "font-size:11pt; color:#000000; line-height:1.5;",
        "p":     "margin:0 0 8px 0;",
        "list":  "margin:0 0 8px 0; padding-left:22px;",
        "li":    "margin:0 0 3px 0;",
        "table": "border-collapse:collapse; margin:0 0 10px 0; width:100%;",
        "th":    "border:1.5px solid #666666; padding:4px 6px; font-family:Calibri,Arial,sans-serif; font-size:10pt; font-weight:bold; text-align:left; background:#f2f2f2;",
        "td":    "border:1.5px solid #666666; padding:4px 6px; font-family:Calibri,Arial,sans-serif; font-size:10pt; text-align:left; vertical-align:top;",
        "pre":   "margin:0 0 10px 0; padding:8px 10px; "
                 "border:1px solid #cccccc; font-family:Consolas,monospace; "
                 "font-size:10pt; white-space:pre-wrap;",
        "code":  "font-family:Consolas,monospace; font-size:10pt;",
    },
}


def _inline_style_body(inner: str, w: dict) -> str:
    """Add inline styles to the common block tags Word respects. A style the
    tag already has (a column's alignment) goes last, so it wins."""
    styles = {"ul": w["list"], "ol": w["list"],
              **{tag: w[tag] for tag in ("p", "pre", "code", "li", "table", "th", "td")}}

    def add(match):
        tag, attrs = match.group(1), match.group(2)
        own = re.search(r'\sstyle="([^"]*)"', attrs)
        if own:
            attrs = attrs.replace(own.group(0), "")
        extra = f" {own.group(1)};" if own else ""
        return f'<{tag}{attrs} style="{styles[tag]}{extra}">'

    return re.sub(r"<(pre|p|code|ul|ol|li|table|th|td)((?:\s[^>]*)?)>", add, inner)


def word_turn_to_html(md, role, body, w: dict) -> str:
    inner = md.render(body)
    inner = _inline_style_body(inner, w)
    label = ROLE_LABELS.get(role, role.title())
    role_style = w["role_user"] if role == "user" else w["role_bot"]
    return (
        f'  <div class="wt wt--{role}" style="{w["turn"]}">\n'
        f'    <p class="wt-role" style="{role_style}">{html.escape(label)}</p>\n'
        f'    <div class="wt-body" style="{w["body"]}">\n'
        f"{_indent(inner, 6)}\n"
        f"    </div>\n"
        f"  </div>"
    )


def build_word_html(turns, css_href: str, title: str,
                    word_style: str = "default") -> str:
    w = WORD_STYLES.get(word_style, WORD_STYLES["default"])
    md = make_markdown_converter()
    turn_html = "\n".join(word_turn_to_html(md, role, body, w) for role, body in turns)
    start_marker = _marker_block("COPY WORD TRANSCRIPT START")
    end_marker = _marker_block("COPY WORD TRANSCRIPT END")
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{html.escape(title)} (Word version)</title>
  <link rel="stylesheet" href="{html.escape(css_href, quote=True)}">
</head>
<body>

<p style="font-family:Arial,sans-serif; font-size:9pt; color:#888888;
   margin:0 0 16px 0;">Select all of the transcript below and copy it into
   Word. (This note won't be part of the useful selection.)</p>

{start_marker}

<div class="word-transcript" style="max-width:680px; font-family:Calibri,Arial,sans-serif;">
{turn_html}
</div>

{end_marker}

</body>
</html>
"""


def build_word_css(word_style: str = "default") -> str:
    """Browser-view stylesheet matching the chosen Word look. The page also
    carries inline styles (the layer that survives copy-paste into Word); these
    rules just make it look tidy in the browser before you copy."""
    w = WORD_STYLES.get(word_style, WORD_STYLES["default"])
    return f"""/* Word-friendly transcript styles ({word_style}) — browser view only.
 * Inline styles on each element are what survive a paste into Word; these
 * rules just tidy the browser view.
 */
body {{ background: #ffffff; margin: 24px; }}
.word-transcript {{ max-width: 680px; font-family: Calibri, Arial, sans-serif; }}
.wt {{ {w["turn"]} }}
.wt:last-child {{ border-bottom: none; }}
.wt-role {{ {w["role_bot"]} }}
.wt--user .wt-role {{ {w["role_user"]} }}
.wt-body {{ {w["body"]} }}
.wt-body p {{ {w["p"]} }}
.wt-body ul, .wt-body ol {{ {w["list"]} }}
.wt-body li {{ {w["li"]} }}
.wt-body pre {{ {w["pre"]} }}
.wt-body code {{ {w["code"]} }}
.wt-body pre code {{ background: none; }}
.wt-body table {{ {w["table"]} }}
.wt-body th {{ {w["th"]} }}
.wt-body td {{ {w["td"]} }}
"""



# --------------------------------------------------------------------------- #
# Internal default CSS (used when no template file is present)
# --------------------------------------------------------------------------- #

INTERNAL_DEFAULT_CSS = """/* aichat.css — generated by aichatprocess.py (internal default)
 *
 * All rules are scoped under .ai-chat-page so this snippet can be pasted into
 * a page that already has its own CSS without the two interfering. This is
 * scoping, not true isolation: for guaranteed isolation use an iframe or
 * Shadow DOM (which would defeat the copy-a-snippet goal).
 *
 * To customise the look, create aichat-template.css next to aichatprocess.py and
 * re-run with --write-css overwrite; the template is copied verbatim.
 */

.ai-chat-page {
  width: 100%;
  --ai-bg: #f5f6f8;
  --ai-window: #ffffff;
  --ai-border: #e4e7ec;
  --ai-user-bubble: #2563eb;
  --ai-user-text: #ffffff;
  --ai-bot-bubble: #f1f3f5;
  --ai-bot-text: #1a1d21;
  --ai-role: #8a909a;
  --ai-code-bg: #1e2530;
  --ai-code-text: #e7ecf3;
  --ai-radius: 16px;
  --ai-font: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica,
             Arial, sans-serif;
  --ai-mono: "SFMono-Regular", ui-monospace, Menlo, Consolas, monospace;

  box-sizing: border-box;
  display: flex;
  justify-content: center;
  padding: 24px 16px;
  background: var(--ai-bg);
  font-family: var(--ai-font);
  color: var(--ai-bot-text);
  line-height: 1.55;
}

.ai-chat-page *,
.ai-chat-page *::before,
.ai-chat-page *::after { box-sizing: border-box; }

.ai-chat-window {
  width: min(100%, 760px);
  max-width: 760px;
  background: var(--ai-window);
  border: 1.5px solid #9aa3b2;
  border-radius: var(--ai-radius);
  overflow: hidden;
  box-shadow: 0 1px 3px rgba(16, 24, 40, 0.06),
              0 8px 24px rgba(16, 24, 40, 0.06);
}

.ai-chat-log {
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 24px;
}

.ai-chat-turn { display: flex; flex-direction: column; max-width: 85%; }
.ai-chat-turn--user { align-self: flex-end; align-items: flex-end; }
.ai-chat-turn--chatbot { align-self: flex-start; align-items: flex-start; }

.ai-chat-role {
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--ai-role);
  margin: 0 4px 4px;
}

.ai-chat-bubble {
  padding: 12px 16px;
  border-radius: var(--ai-radius);
  word-wrap: break-word;
  overflow-wrap: anywhere;
}

.ai-chat-turn--user .ai-chat-bubble {
  background: var(--ai-user-bubble);
  color: var(--ai-user-text);
  border-bottom-right-radius: 4px;
}

.ai-chat-turn--chatbot .ai-chat-bubble {
  background: var(--ai-bot-bubble);
  color: var(--ai-bot-text);
  border-bottom-left-radius: 4px;
}

/* Compatibility aliases for online-generated class names. */
.ai-chat-page .ai-chat-user { align-self: flex-end; align-items: flex-end; }
.ai-chat-page .ai-chat-chatbot { align-self: flex-start; align-items: flex-start; }
.ai-chat-page .ai-chat-user .ai-chat-bubble {
  background: var(--ai-user-bubble);
  color: var(--ai-user-text);
  border-bottom-right-radius: 4px;
}
.ai-chat-page .ai-chat-chatbot .ai-chat-bubble {
  background: var(--ai-bot-bubble);
  color: var(--ai-bot-text);
  border-bottom-left-radius: 4px;
}

.ai-chat-bubble > :first-child { margin-top: 0; }
.ai-chat-bubble > :last-child { margin-bottom: 0; }
.ai-chat-bubble p { margin: 0 0 0.7em; }
.ai-chat-bubble h1,
.ai-chat-bubble h2,
.ai-chat-bubble h3,
.ai-chat-bubble h4 { margin: 0.6em 0 0.4em; line-height: 1.3; color: inherit; }
.ai-chat-bubble ul,
.ai-chat-bubble ol { margin: 0 0 0.7em; padding-left: 1.4em; }
.ai-chat-bubble li { margin: 0.2em 0; }
.ai-chat-bubble a { color: inherit; text-decoration: underline; }
.ai-chat-turn--chatbot .ai-chat-bubble a { color: var(--ai-user-bubble); }

/* Inline code */
.ai-chat-bubble code {
  font-family: var(--ai-mono);
  font-size: 0.88em;
  background: rgba(135, 144, 154, 0.18);
  padding: 0.12em 0.36em;
  border-radius: 5px;
}
.ai-chat-turn--user .ai-chat-bubble code {
  background: rgba(255, 255, 255, 0.22);
}

/* Fenced code blocks: visible, escaped, scrollable */
.ai-chat-bubble pre {
  background: var(--ai-code-bg);
  color: var(--ai-code-text);
  padding: 14px 16px;
  border-radius: 10px;
  overflow-x: auto;
  margin: 0 0 0.7em;
}
.ai-chat-bubble pre code {
  background: none;
  padding: 0;
  font-size: 0.85em;
  color: inherit;
  white-space: pre;
}

.ai-chat-bubble table {
  border-collapse: collapse;
  margin: 0 0 0.7em;
  font-size: 0.92em;
}
.ai-chat-bubble th,
.ai-chat-bubble td {
  border: 1.5px solid #9aa3b2;
  padding: 6px 10px;
  text-align: left;
  color: inherit;
}

.ai-chat-bubble img {
  max-width: 100%;
  height: auto;
  border-radius: 8px;
  margin: 0 0 0.7em;
}

/* scoped Markdown isolation */

.ai-chat-page .ai-chat-bubble p { margin: 0 0 0.7em; color: inherit; }
.ai-chat-page .ai-chat-bubble h1,
.ai-chat-page .ai-chat-bubble h2,
.ai-chat-page .ai-chat-bubble h3,
.ai-chat-page .ai-chat-bubble h4,
.ai-chat-page .ai-chat-bubble h5,
.ai-chat-page .ai-chat-bubble h6 { margin: 0.6em 0 0.4em; line-height: 1.3; color: inherit; font-weight: 700; }
.ai-chat-page .ai-chat-bubble h1 { font-size: 1.45em; }
.ai-chat-page .ai-chat-bubble h2 { font-size: 1.3em; }
.ai-chat-page .ai-chat-bubble h3 { font-size: 1.15em; }
.ai-chat-page .ai-chat-bubble h4,
.ai-chat-page .ai-chat-bubble h5,
.ai-chat-page .ai-chat-bubble h6 { font-size: 1em; }
.ai-chat-page .ai-chat-bubble strong,
.ai-chat-page .ai-chat-bubble b { color: inherit; font-weight: 700; }
.ai-chat-page .ai-chat-bubble em,
.ai-chat-page .ai-chat-bubble i { color: inherit; font-style: italic; }
.ai-chat-page .ai-chat-bubble ul,
.ai-chat-page .ai-chat-bubble ol { margin: 0 0 0.7em; padding-left: 1.4em; color: inherit; }
.ai-chat-page .ai-chat-bubble ul { list-style-type: disc; }
.ai-chat-page .ai-chat-bubble ol { list-style-type: decimal; }
.ai-chat-page .ai-chat-bubble li { display: list-item; margin: 0.2em 0; padding-left: 0; color: inherit; }
.ai-chat-page .ai-chat-bubble li::marker { color: inherit; }
.ai-chat-page .ai-chat-bubble blockquote { margin: 0 0 0.7em; padding: 0.65em 0.85em; border-left: 4px solid #9aa3b2; background: rgba(0,0,0,0.04); color: inherit; }
.ai-chat-page .ai-chat-bubble blockquote > :first-child { margin-top: 0; }
.ai-chat-page .ai-chat-bubble blockquote > :last-child { margin-bottom: 0; }
.ai-chat-page .ai-chat-bubble a { color: inherit; text-decoration: underline; text-underline-offset: 0.12em; }
.ai-chat-page .ai-chat-turn--chatbot .ai-chat-bubble a,
.ai-chat-page .ai-chat-chatbot .ai-chat-bubble a { color: #2563eb; }
.ai-chat-page .ai-chat-bubble code { font-family: var(--ai-mono, "SFMono-Regular", ui-monospace, Menlo, Consolas, monospace); font-size: 0.88em; background: rgba(135,144,154,0.18); color: inherit; padding: 0.12em 0.36em; border-radius: 5px; }
.ai-chat-page .ai-chat-turn--user .ai-chat-bubble code,
.ai-chat-page .ai-chat-user .ai-chat-bubble code { background: rgba(255,255,255,0.22); }
.ai-chat-page .ai-chat-bubble pre { background: var(--ai-code-bg, #111827); color: var(--ai-code-text, #f9fafb); padding: 14px 16px; border-radius: 10px; overflow-x: auto; margin: 0 0 0.7em; font-family: var(--ai-mono, "SFMono-Regular", ui-monospace, Menlo, Consolas, monospace); }
.ai-chat-page .ai-chat-bubble pre code { background: none; padding: 0; font-size: 0.88em; color: inherit; white-space: pre; }
.ai-chat-page .ai-chat-bubble table { border-collapse: collapse; width: 100%; margin: 0 0 0.9em; font-size: 0.92em; color: inherit; }
.ai-chat-page .ai-chat-bubble thead,
.ai-chat-page .ai-chat-bubble tbody,
.ai-chat-page .ai-chat-bubble tr { color: inherit; }
.ai-chat-page .ai-chat-bubble th,
.ai-chat-page .ai-chat-bubble td { border: 1.5px solid #9aa3b2; padding: 6px 8px; text-align: left; vertical-align: top; color: inherit; }
.ai-chat-page .ai-chat-bubble th { background: rgba(0,0,0,0.04); font-weight: 700; }
.ai-chat-page .ai-chat-bubble img { max-width: 100%; height: auto; border-radius: 8px; margin: 0 0 0.7em; }

@media (max-width: 520px) {
  .ai-chat-turn { max-width: 100%; }
  .ai-chat-log { padding: 16px; }
}

@media (prefers-reduced-motion: reduce) {
  .ai-chat-page * { animation: none !important; transition: none !important; }
}
"""




_THEME_DARK = r"""/* aichat-template.css — DARK theme
 * A swap-in stylesheet for aichatprocess.py. Copy it to aichat-template.css
 * (or pass --css-template) and run with --write-css overwrite.
 * All rules scoped under .ai-chat-page.
 */

.ai-chat-page {
  width: 100%;
  --ai-bg: #0f1419;
  --ai-window: #161b22;
  --ai-border: #2a313c;
  --ai-user-bubble: #2f81f7;
  --ai-user-text: #ffffff;
  --ai-bot-bubble: #21262d;
  --ai-bot-text: #e6edf3;
  --ai-role: #7d8590;
  --ai-code-bg: #0a0d12;
  --ai-code-text: #d6e0ea;
  --ai-radius: 14px;
  --ai-font: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  --ai-mono: "SFMono-Regular", ui-monospace, Menlo, Consolas, monospace;

  box-sizing: border-box;
  display: flex; justify-content: center;
  padding: 24px 16px;
  background: var(--ai-bg);
  font-family: var(--ai-font);
  color: var(--ai-bot-text);
  line-height: 1.55;
}
.ai-chat-page *, .ai-chat-page *::before, .ai-chat-page *::after { box-sizing: border-box; }

.ai-chat-window {
  width: 100%; max-width: 760px;
  background: var(--ai-window);
  border: 1.5px solid #9aa3b2;
  border-radius: var(--ai-radius);
  overflow: hidden;
  box-shadow: 0 0 0 1px rgba(0,0,0,0.3), 0 16px 40px rgba(0,0,0,0.45);
}
.ai-chat-log { display: flex; flex-direction: column; gap: 18px; padding: 24px; }
.ai-chat-turn { display: flex; flex-direction: column; max-width: 85%; }
.ai-chat-turn--user { align-self: flex-end; align-items: flex-end; }
.ai-chat-turn--chatbot { align-self: flex-start; align-items: flex-start; }
.ai-chat-role {
  font-size: 0.72rem; font-weight: 600; letter-spacing: 0.04em;
  text-transform: uppercase; color: var(--ai-role); margin: 0 4px 4px;
}
.ai-chat-bubble { padding: 12px 16px; border-radius: var(--ai-radius); overflow-wrap: anywhere; }
.ai-chat-turn--user .ai-chat-bubble { background: var(--ai-user-bubble); color: var(--ai-user-text); border-bottom-right-radius: 4px; }
.ai-chat-turn--chatbot .ai-chat-bubble { background: var(--ai-bot-bubble); color: var(--ai-bot-text); border-bottom-left-radius: 4px; }
.ai-chat-bubble > :first-child { margin-top: 0; }
.ai-chat-bubble > :last-child { margin-bottom: 0; }
.ai-chat-bubble p { margin: 0 0 0.7em; }
.ai-chat-bubble h1, .ai-chat-bubble h2, .ai-chat-bubble h3, .ai-chat-bubble h4 { margin: 0.6em 0 0.4em; line-height: 1.3; }
.ai-chat-bubble ul, .ai-chat-bubble ol { margin: 0 0 0.7em; padding-left: 1.4em; }
.ai-chat-bubble li { margin: 0.2em 0; }
.ai-chat-bubble a { color: inherit; text-decoration: underline; }
.ai-chat-turn--chatbot .ai-chat-bubble a { color: #79c0ff; }
.ai-chat-bubble code { font-family: var(--ai-mono); font-size: 0.88em; background: rgba(125,133,144,0.22); padding: 0.12em 0.36em; border-radius: 5px; }
.ai-chat-turn--user .ai-chat-bubble code { background: rgba(255,255,255,0.2); }
.ai-chat-bubble pre { background: var(--ai-code-bg); color: var(--ai-code-text); padding: 14px 16px; border-radius: 10px; overflow-x: auto; margin: 0 0 0.7em; border: 1.5px solid #9aa3b2; }
.ai-chat-bubble pre code { background: none; padding: 0; font-size: 0.85em; color: inherit; white-space: pre; }
.ai-chat-bubble table { border-collapse: collapse; margin: 0 0 0.7em; font-size: 0.92em; }
.ai-chat-bubble th, .ai-chat-bubble td { border: 1.5px solid #9aa3b2; padding: 6px 10px; text-align: left; }
@media (max-width: 520px) { .ai-chat-turn { max-width: 100%; } .ai-chat-log { padding: 16px; } }
@media (prefers-reduced-motion: reduce) { .ai-chat-page * { animation: none !important; transition: none !important; } }
"""

_THEME_MINIMAL = r"""/* aichat-template.css — MINIMAL theme
 * Flat, borderless, typographic. No bubbles — speaker labels carry the
 * structure. Scoped under .ai-chat-page.
 */

.ai-chat-page {
  width: 100%;
  --ai-bg: #ffffff;
  --ai-ink: #1a1a1a;
  --ai-user-ink: #1a1a1a;
  --ai-role: #999999;
  --ai-rule: #ececec;
  --ai-code-bg: #f5f5f5;
  --ai-code-text: #1a1a1a;
  --ai-font: "Helvetica Neue", Helvetica, Arial, sans-serif;
  --ai-mono: "SFMono-Regular", ui-monospace, Menlo, Consolas, monospace;

  box-sizing: border-box;
  display: flex; justify-content: center;
  padding: 32px 16px;
  background: var(--ai-bg);
  font-family: var(--ai-font);
  color: var(--ai-ink);
  line-height: 1.7;
}
.ai-chat-page *, .ai-chat-page *::before, .ai-chat-page *::after { box-sizing: border-box; }

.ai-chat-window { width: 100%; max-width: 680px; background: var(--ai-bg); }
.ai-chat-log { display: flex; flex-direction: column; gap: 0; }

.ai-chat-turn {
  display: block; max-width: 100%;
  padding: 22px 0;
  border-bottom: 1px solid var(--ai-rule);
}
.ai-chat-turn:last-child { border-bottom: none; }

.ai-chat-role {
  font-size: 0.7rem; font-weight: 700; letter-spacing: 0.16em;
  text-transform: uppercase; color: var(--ai-role); margin: 0 0 8px;
}
.ai-chat-turn--user .ai-chat-role { color: #1a1a1a; }

.ai-chat-bubble { padding: 0; background: none; }
.ai-chat-turn--user .ai-chat-bubble { font-weight: 500; }
.ai-chat-bubble > :first-child { margin-top: 0; }
.ai-chat-bubble > :last-child { margin-bottom: 0; }
.ai-chat-bubble p { margin: 0 0 0.7em; }
.ai-chat-bubble h1, .ai-chat-bubble h2, .ai-chat-bubble h3, .ai-chat-bubble h4 { margin: 0.6em 0 0.4em; line-height: 1.3; }
.ai-chat-bubble ul, .ai-chat-bubble ol { margin: 0 0 0.7em; padding-left: 1.3em; }
.ai-chat-bubble li { margin: 0.2em 0; }
.ai-chat-bubble a { color: #1a1a1a; text-decoration: underline; text-underline-offset: 2px; }
.ai-chat-bubble code { font-family: var(--ai-mono); font-size: 0.88em; background: var(--ai-code-bg); padding: 0.12em 0.36em; border-radius: 3px; }
.ai-chat-bubble pre { background: var(--ai-code-bg); color: var(--ai-code-text); padding: 14px 16px; border-radius: 4px; overflow-x: auto; margin: 0 0 0.7em; border-left: 2px solid #1a1a1a; }
.ai-chat-bubble pre code { background: none; padding: 0; font-size: 0.85em; color: inherit; white-space: pre; }
.ai-chat-bubble table { border-collapse: collapse; margin: 0 0 0.7em; font-size: 0.92em; }
.ai-chat-bubble th, .ai-chat-bubble td { border: 1px solid var(--ai-rule); padding: 6px 10px; text-align: left; }
@media (prefers-reduced-motion: reduce) { .ai-chat-page * { animation: none !important; transition: none !important; } }
"""

_THEME_WARM = r"""/* aichat-template.css — WARM theme
 * Soft paper background, rounded warm bubbles, friendly. Scoped under .ai-chat-page.
 */

.ai-chat-page {
  width: 100%;
  --ai-bg: #f7f1e8;
  --ai-window: #fffdf9;
  --ai-border: #ece2d2;
  --ai-user-bubble: #c9622f;
  --ai-user-text: #fffaf4;
  --ai-bot-bubble: #f0e7d8;
  --ai-bot-text: #3b3326;
  --ai-role: #a7937a;
  --ai-code-bg: #2c2519;
  --ai-code-text: #f2e9d8;
  --ai-radius: 20px;
  --ai-font: "Avenir Next", "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  --ai-mono: "SFMono-Regular", ui-monospace, Menlo, Consolas, monospace;

  box-sizing: border-box;
  display: flex; justify-content: center;
  padding: 28px 16px;
  background: var(--ai-bg);
  font-family: var(--ai-font);
  color: var(--ai-bot-text);
  line-height: 1.6;
}
.ai-chat-page *, .ai-chat-page *::before, .ai-chat-page *::after { box-sizing: border-box; }

.ai-chat-window {
  width: 100%; max-width: 720px;
  background: var(--ai-window);
  border: 1.5px solid #9aa3b2;
  border-radius: 24px;
  overflow: hidden;
  box-shadow: 0 2px 4px rgba(120,90,50,0.06), 0 14px 36px rgba(120,90,50,0.12);
}
.ai-chat-log { display: flex; flex-direction: column; gap: 20px; padding: 28px; }
.ai-chat-turn { display: flex; flex-direction: column; max-width: 84%; }
.ai-chat-turn--user { align-self: flex-end; align-items: flex-end; }
.ai-chat-turn--chatbot { align-self: flex-start; align-items: flex-start; }
.ai-chat-role {
  font-size: 0.7rem; font-weight: 700; letter-spacing: 0.08em;
  text-transform: uppercase; color: var(--ai-role); margin: 0 6px 5px;
}
.ai-chat-bubble { padding: 13px 18px; border-radius: var(--ai-radius); overflow-wrap: anywhere; }
.ai-chat-turn--user .ai-chat-bubble { background: var(--ai-user-bubble); color: var(--ai-user-text); border-bottom-right-radius: 6px; }
.ai-chat-turn--chatbot .ai-chat-bubble { background: var(--ai-bot-bubble); color: var(--ai-bot-text); border-bottom-left-radius: 6px; }
.ai-chat-bubble > :first-child { margin-top: 0; }
.ai-chat-bubble > :last-child { margin-bottom: 0; }
.ai-chat-bubble p { margin: 0 0 0.7em; }
.ai-chat-bubble h1, .ai-chat-bubble h2, .ai-chat-bubble h3, .ai-chat-bubble h4 { margin: 0.6em 0 0.4em; line-height: 1.3; }
.ai-chat-bubble ul, .ai-chat-bubble ol { margin: 0 0 0.7em; padding-left: 1.4em; }
.ai-chat-bubble li { margin: 0.2em 0; }
.ai-chat-bubble a { color: inherit; text-decoration: underline; }
.ai-chat-turn--chatbot .ai-chat-bubble a { color: var(--ai-user-bubble); }
.ai-chat-bubble code { font-family: var(--ai-mono); font-size: 0.88em; background: rgba(167,147,122,0.22); padding: 0.12em 0.36em; border-radius: 5px; }
.ai-chat-turn--user .ai-chat-bubble code { background: rgba(255,255,255,0.24); }
.ai-chat-bubble pre { background: var(--ai-code-bg); color: var(--ai-code-text); padding: 14px 16px; border-radius: 12px; overflow-x: auto; margin: 0 0 0.7em; }
.ai-chat-bubble pre code { background: none; padding: 0; font-size: 0.85em; color: inherit; white-space: pre; }
.ai-chat-bubble table { border-collapse: collapse; margin: 0 0 0.7em; font-size: 0.92em; }
.ai-chat-bubble th, .ai-chat-bubble td { border: 1.5px solid #9aa3b2; padding: 6px 10px; text-align: left; }
@media (max-width: 520px) { .ai-chat-turn { max-width: 100%; } .ai-chat-log { padding: 18px; } }
@media (prefers-reduced-motion: reduce) { .ai-chat-page * { animation: none !important; transition: none !important; } }
"""


# Bundled themes, selectable with --theme. The default theme is
# INTERNAL_DEFAULT_CSS above. Precedence at write time:
#   explicit --css-template file  >  --theme name  >  aichat-template.css if
#   it is in the folder  >  default
THEMES = {
    "default": INTERNAL_DEFAULT_CSS,
    "dark": _THEME_DARK,
    "minimal": _THEME_MINIMAL,
    "warm": _THEME_WARM,
}


# --------------------------------------------------------------------------- #
# CSS writing logic
# --------------------------------------------------------------------------- #

def resolve_css(write_mode: str, css_path: Path, template: str | None = None,
                theme: str | None = None) -> str:
    """Apply --write-css logic. Returns a short status string for reporting.

    template and theme are None when the user didn't ask for one. When writing,
    what the user named wins; aichat-template.css is only the fallback, because
    it ships with the tool and would otherwise always hide --theme.
    """
    if write_mode == "never":
        return "left CSS untouched (--write-css never)"

    if write_mode == "if-missing" and css_path.exists():
        hint = " - add --write-css overwrite to change the look" \
            if theme or template else ""
        return f"kept existing {css_path.name} (--write-css if-missing){hint}"

    # We are writing (overwrite, or if-missing with no file present).
    if template is not None and not Path(template).exists():
        sys.stderr.write(f"Warning: CSS template not found: {template}\n")
    template_path = Path(template or DEFAULT_CSS_TEMPLATE)
    css_path.parent.mkdir(parents=True, exist_ok=True)
    if template_path.exists() and (template or not theme):
        css_path.write_text(template_path.read_text(encoding="utf-8"),
                            encoding="utf-8")
        return f"wrote {css_path.name} from template {template_path.name}"

    css_path.write_text(THEMES[theme or "default"], encoding="utf-8")
    if theme:
        return f"wrote {css_path.name} from built-in '{theme}' theme"
    return f"wrote {css_path.name} from internal default"


def read_transcript(path: Path) -> str:
    """Read a transcript saved as UTF-8, UTF-16 (Notepad's 'Unicode') or, failing
    those, the older Windows encoding."""
    data = path.read_bytes()
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return data.decode("utf-16")
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        sys.stderr.write(f"Warning: {path} is not UTF-8; reading it as Windows-1252. "
                         "Check accented letters and quotes in the result.\n")
        return data.decode("cp1252", errors="replace")


# --------------------------------------------------------------------------- #
# CLI
# --------------------------------------------------------------------------- #

def main(argv=None) -> int:
    parser = argparse.ArgumentParser(
        description="Convert a marked-up AI chat transcript into a complete "
                    "HTML page plus CSS.",
    )
    parser.add_argument("--source", default=None,
                        help=f"Input transcript (default: {DEFAULT_SOURCE}, "
                             f"falling back to {DEFAULT_SOURCE_FALLBACK})")
    parser.add_argument("--output", default=DEFAULT_OUTPUT,
                        help=f"Output HTML file (default: {DEFAULT_OUTPUT})")
    parser.add_argument("--css", default=DEFAULT_CSS,
                        help=f"CSS file linked by the HTML (default: {DEFAULT_CSS})")
    parser.add_argument("--css-template", default=None,
                        help="Optional CSS template copied when writing CSS "
                             f"(default: {DEFAULT_CSS_TEMPLATE})")
    parser.add_argument("--theme", choices=["default", "dark", "minimal", "warm"],
                        default=None,
                        help="Built-in look to use when writing CSS. Takes "
                             f"precedence over {DEFAULT_CSS_TEMPLATE} unless you "
                             "pass --css-template yourself.")
    parser.add_argument("--write-css", choices=["never", "if-missing", "overwrite"],
                        default="if-missing",
                        help="When to write the CSS file (default: if-missing)")
    parser.add_argument("--word-output", nargs="?", default=None, const="",
                        help="Also write a Word-friendly transcript. Use the flag "
                             "alone to auto-name it from the output (e.g. "
                             "aichat.html -> aichat-word.html), or give a filename.")
    parser.add_argument("--word-style", choices=["default", "compact", "plain"],
                        default="default",
                        help="Look for the Word transcript (default, compact, "
                             "plain). Only applies with --word-output.")
    parser.add_argument("--title", default="AI Chat",
                        help="HTML <title> (default: 'AI Chat')")
    parser.add_argument("--math", action="store_true",
                        help="Render LaTeX math written between $...$ or $$...$$ "
                             "using KaTeX (loaded from a CDN). Off by default so "
                             "the page stays self-contained. Chat page only; the "
                             "Word version shows math as plain text.")
    args = parser.parse_args(argv)

    # Source resolution. If --source is given, use exactly that. If not,
    # default to aichat.txt, falling back to aichat.md when the .txt is absent.
    if args.source is not None:
        source_path = Path(args.source)
        if not source_path.exists():
            sys.stderr.write(f"Error: source file not found: {source_path}\n")
            return 1
    else:
        primary = Path(DEFAULT_SOURCE)
        fallback = Path(DEFAULT_SOURCE_FALLBACK)
        if primary.exists():
            source_path = primary
        elif fallback.exists():
            source_path = fallback
        else:
            sys.stderr.write(
                f"Error: no source file found. Looked for {DEFAULT_SOURCE} "
                f"then {DEFAULT_SOURCE_FALLBACK} in the current folder.\n"
                f"Create one, or pass --source <file>.\n"
            )
            return 1

    output_path = Path(args.output)
    css_path = Path(args.css)

    text = read_transcript(source_path)
    turns = parse_transcript(text)
    if not turns:
        sys.stderr.write(
            "Error: no turns found. Each turn must start with a line "
            "containing [USER] or [CHATBOT].\n"
        )
        return 1

    # The HTML links to the CSS by its filename relative to the HTML file.
    css_href = os.path.relpath(css_path, output_path.parent) \
        if output_path.parent != Path(".") else css_path.name
    page = build_html(turns, css_href=css_href, title=args.title, math=args.math)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(page, encoding="utf-8")

    css_status = resolve_css(args.write_css, css_path, args.css_template,
                             theme=args.theme)

    print(f"Read {source_path}  ({len(turns)} turns)")
    print(f"Wrote {output_path}")
    print(f"CSS:  {css_status}")

    # Optional Word-friendly transcript alongside the normal page.
    # None = not requested; "" = bare flag (derive name); else = explicit name.
    if args.word_output is not None:
        if args.word_output == "":
            # Derive from the main output: aichat.html -> aichat-word.html
            word_path = output_path.with_name(output_path.stem + "-word"
                                              + output_path.suffix)
        else:
            word_path = Path(args.word_output)
        word_css_path = word_path.with_name(word_path.stem + ".css")
        word_css_href = os.path.relpath(word_css_path, word_path.parent) \
            if word_path.parent != Path(".") else word_css_path.name
        word_page = build_word_html(turns, css_href=word_css_href,
                                    title=args.title, word_style=args.word_style)
        word_path.parent.mkdir(parents=True, exist_ok=True)
        word_path.write_text(word_page, encoding="utf-8")
        word_css_path.write_text(build_word_css(args.word_style), encoding="utf-8")
        print(f"Word: wrote {word_path} (+ {word_css_path.name}, "
              f"'{args.word_style}' style)")
        if args.theme not in (None, "default"):
            print(f"Note: --theme '{args.theme}' styles the chat page; the Word "
                  f"version uses its own '{args.word_style}' style.")
    elif args.word_style != "default":
        print("Note: --word-style was set but --word-output was not, so no Word "
              "file was written.")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
