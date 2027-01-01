# Recommendation: Use `markdown-it` for the Online AI Chat to HTML Converter

## Current recommendation

Use **`markdown-it`** for the online browser converter.

Keep:

- raw HTML disabled by default
- transcript parsing custom
- image handling custom
- CSS/styling custom
- Python route unchanged for now

No second browser Markdown library is needed for the current project.

---

## Why this recommendation stands

The online route previously used a hand-written Markdown parser. That parser has already needed fixes for ordinary Markdown cases:

- ordered lists restarting incorrectly
- loose numbered-list continuation text escaping the list item
- pipe tables not rendering
- compact table separators such as `| -- |` not being recognised
- style-isolation work for Markdown elements

These are not exotic examples. They are normal AI-chat outputs.

That suggests the project is now maintaining a partial Markdown implementation. Markdown has many edge cases, including nested lists, fenced code blocks inside lists, blockquotes containing lists, escaped pipes in tables, alignment rows, raw HTML, and unusual spacing.

A maintained Markdown library is the better long-term choice.

---

## Recommended library

Use:

```js
markdown-it
```

Recommended online configuration:

```js
const md = window.markdownit({
  html: false,
  linkify: true,
  typographer: false,
  breaks: false
});
```

| Option | Value | Reason |
| --- | --- | --- |
| `html` | `false` | Raw HTML outside code blocks should be escaped, not rendered as live HTML. |
| `linkify` | `true` | Plain URLs in chat transcripts can become normal links. Must be covered by tests. |
| `typographer` | `false` | Avoid changing AI/user text unexpectedly. |
| `breaks` | `false` | Keep closer to standard Markdown paragraph behaviour. Reconsider only if chat-style single-line breaks become important. |

---

## Important safety distinction

HTML examples inside fenced code blocks should work.

Example Markdown:

````md
```html
<section>
  <p>Hello</p>
</section>
```
````

Expected behaviour:

- show the HTML as visible code
- do not render it as live page markup

Raw HTML outside code blocks should not be rendered as live HTML.

Example Markdown:

```md
<script>alert("hello")</script>
<img src=x onerror="alert('xss')">
```

Expected behaviour:

- escape it as text
- do not execute it
- do not allow it to modify the page

With `html: false`, this is the intended behaviour.

---

## Link safety

`markdown-it` includes link validation and filters dangerous protocols such as obvious `javascript:` links. The project should still test this rather than merely assume it.

Recommended tests:

```md
[do not run this](javascript:alert("bad-link"))
```

and, with `linkify: true`:

```md
https://example.com/test-path?source=regression
```

The first should not become an unsafe active link. The second should become a normal link if linkify remains enabled.

---

## Table handling

Pipe tables are not part of base CommonMark, but `markdown-it` supports them in its default behaviour.

The project should test table cases directly, including:

```md
| ID | Type | Quantity |
| -- | ---- | -------: |
| 1  | Example | 2 |
```

Test coverage should include:

- compact separators such as `| -- |`
- right-aligned separators such as `| -------: |`
- escaped pipes inside table cells where possible
- multiple tables in one chat turn

---

## Image handling should remain custom

The project has a specific image policy:

- preserve external Markdown images using `http://` or `https://`
- replace local, pasted, uploaded, or non-portable images with a placeholder

Recommended placeholder:

```text
[Image present in original chat — not included]
```

This should remain custom because it is project-specific.

A `data:` image should not render:

```md
![data image should not render](data:image/svg+xml,<svg/onload=alert("bad-image")>)
```

Expected behaviour:

- render the project placeholder text
- do not render the image

---

## DOMPurify position

Do **not** add DOMPurify for the current core use case.

With `html: false`, raw HTML is not rendered as live HTML, so DOMPurify is not required for the current design.

DOMPurify becomes relevant only if the project deliberately enables raw HTML in Markdown in the future.

If that ever happens, the safe pipeline would be:

```js
const unsafeHtml = md.render(markdown);
const safeHtml = DOMPurify.sanitize(unsafeHtml);
```

But raw HTML support should be treated as a separate, explicit feature decision with tests.

---

## Python route

> Update: the Python route now uses `markdown-it-py`, because nested lists, raw
> HTML and tables were being handled differently from the online converter.

The Python route already uses a Markdown library.

Recommendation:

- keep Python-Markdown for now
- do not change the Python route just because the online route changes
- consider `markdown-it-py` only if Python/browser output parity becomes a recurring problem

Reason:

- the immediate bugs are in the online custom parser
- changing both routes at once creates unnecessary risk
- Python-Markdown is already working for the local route

---

## Implementation recommendation

1. Add `markdown-it` to the online converter.
2. Configure it with `html: false`.
3. Keep transcript parsing custom.
4. Keep image rendering custom.
5. Keep Word and chat CSS custom.
6. Remove or retire the hand-written online Markdown parser.
7. Expand the regression fixture.

---

## Recommended regression additions

Add tests for:

- headings
- bold and italic
- inline code
- fenced code blocks
- unordered lists
- ordered lists
- loose ordered-list continuation paragraphs
- nested lists
- blockquotes
- blockquotes containing lists
- pipe tables
- compact table separators such as `| -- |`
- right-aligned separators such as `| -------: |`
- multiple tables in one turn
- escaped pipes in tables
- external `https://` images
- local image placeholders
- `data:` URI image placeholders
- raw HTML outside code blocks
- HTML inside fenced code blocks
- dangerous `javascript:` Markdown links
- autolinked URLs if `linkify: true`
- unterminated code fences

---

## Final decision

Use `markdown-it` for the online browser converter.

Use it because it gives the project:

- a mature Markdown parser
- built-in handling of the Markdown cases the project is already encountering
- table support without adding a table-specific plugin
- configurable raw HTML behaviour
- a simpler integration path than a full unified/remark/rehype pipeline

Keep the rest of the project architecture stable.
