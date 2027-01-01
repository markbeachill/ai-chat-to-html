"""Run from the repo root: python3 -m unittest discover test"""
import contextlib
import html
import io
import os
import re
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import aichatprocess as tool  # noqa: E402


def render(body):
    return tool.turn_to_html(tool.make_markdown_converter(), "chatbot", body)


def word(body):
    return tool.word_turn_to_html(tool.make_markdown_converter(), "chatbot", body,
                                  tool.WORD_STYLES["default"])


def roles(text):
    with contextlib.redirect_stderr(io.StringIO()):
        return [role for role, _ in tool.parse_transcript(text)]


class Turns(unittest.TestCase):
    def test_marker_forms(self):
        for line in ["# **[USER]**", "[user]", "## [User]:", "**[USER]**", "# [USER] 10:32"]:
            self.assertEqual(roles(f"{line}\nhi"), ["user"], line)

    def test_mentions_are_not_markers(self):
        self.assertEqual(roles("[USER]\nSet [user] in config.\n[USER] is a token."), ["user"])

    def test_marker_inside_code_block(self):
        for fence in ("```", "```text", "~~~"):
            text = f"[USER]\n{fence}\n# **[CHATBOT]**\n{fence[:3]}\n[CHATBOT]\nok"
            self.assertEqual(roles(text), ["user", "chatbot"], fence)

    def test_unclosed_fence_does_not_swallow_turns(self):
        for later in ("", "\n```html\nx\n```", "\n```\nx\n```"):
            self.assertEqual(roles("[USER]\n```js\ncode\n[CHATBOT]\nhi" + later),
                             ["user", "chatbot"], later)


    def test_transcript_wrapped_in_a_code_block(self):
        for fence in ("```", "````"):
            for inner in ("hi", "```py\nx\n```\nhi"):
                turns = tool.parse_transcript(
                    f"{fence}markdown\n[USER]\nq\n[CHATBOT]\n{inner}\n{fence}")
                self.assertEqual(turns, [("user", "q"), ("chatbot", inner)], fence)


class Conversion(unittest.TestCase):
    CODE = "def f():\n    return 1\n\nx = 2\n"

    def test_code_is_unchanged(self):
        for convert in (render, word):
            out = convert(f"Look:\n\n```python\n{self.CODE}```\n\nDone\n\n- a\n- b")
            code = re.search(r"<pre[^>]*><code[^>]*>(.*?)</code></pre>", out, re.S)
            self.assertEqual(html.unescape(code.group(1)), self.CODE)

    def test_nothing_in_a_transcript_goes_live(self):
        bad = "<script>x</script>"
        for body in (bad, f"${bad}$", f"$${bad}$$", f"$$\n{bad}\n$$", f"```\n${bad}$\n```",
                     f"`${bad}$`"):
            for convert in (render, word):
                self.assertNotIn("<script", convert(body), body)
                self.assertIn("&lt;script&gt;", convert(body), body)
        self.assertNotIn("href", render("[x](javascript:alert(1))"))

    def test_maths_survives_but_prices_are_prose(self):
        for maths in (r"$$F = \{a_1\} \\ b_2$$", r"$x_1 \{ y_2$"):
            self.assertIn(maths, render(f"See {maths} here"))
        self.assertIn("$$\na\n= *b* *c*\n$$", "\n".join(
            ln.strip() for ln in render("$$\na\n= *b* *c*\n$$").splitlines()))
        self.assertIn("<strong>now</strong>", render("$5 **now** or $10"))

    def test_nested_bullets(self):
        for pad in ("  ", "   ", "    "):
            self.assertEqual(render(f"- one\n{pad}- two").count("<ul>"), 2)

    def test_images(self):
        self.assertIn('loading="lazy"', render("![a](https://e.com/a.png)"))
        self.assertIn("[image not included]", render("![a](local.png)"))

    def test_word_aligned_cells_keep_borders_and_alignment(self):
        cells = re.findall(r"<t[hd] [^>]*>", word("| A | B |\n| -- | --: |\n| 1 | 2 |"))
        self.assertEqual(len(cells), 4)
        self.assertTrue(all("border:" in c for c in cells))
        self.assertTrue(cells[3].endswith('text-align:right;">'), cells[3])


class CommandLine(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(tmp.name)
        Path("aichat.txt").write_text("[USER]\ncafé", encoding="utf-8")
        Path("aichat-template.css").write_text("/* mine */")

    def run_tool(self, *args):
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(tool.main(list(args)), 0)

    def css(self, *args):
        self.run_tool("--write-css", "overwrite", *args)
        return Path("aichat.css").read_text(encoding="utf-8")

    def test_css_precedence(self):
        Path("other.css").write_text("/* other */")
        self.assertEqual(self.css(), "/* mine */")
        self.assertEqual(self.css("--theme", "dark"), tool.THEMES["dark"])
        self.assertEqual(self.css("--theme", "dark", "--css-template", "other.css"), "/* other */")

    def test_encodings(self):
        for enc in ("utf-8-sig", "utf-16", "cp1252"):
            Path("in.txt").write_bytes("[USER]\ncafé".encode(enc))
            self.run_tool("--source", "in.txt")
            self.assertIn("café", Path("aichat.html").read_text(encoding="utf-8"), enc)

    def test_missing_output_folder(self):
        self.run_tool("--output", "a/b/o.html", "--css", "a/c/o.css", "--word-output")
        self.assertIn('href="../c/o.css"', Path("a/b/o.html").read_text(encoding="utf-8"))
        self.assertTrue(Path("a/b/o-word.html").exists())


if __name__ == "__main__":
    unittest.main()
