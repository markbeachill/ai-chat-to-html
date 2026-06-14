# Online Markdown Regression Test

Use this file to test the browser-based online converter.

It is deliberately broad: it includes the Markdown features most likely to break in the lightweight JavaScript parser.

Expected support:
- user/chatbot turn markers
- headings
- paragraphs
- bold, italic, inline code, and links
- blockquotes
- unordered lists
- compact ordered lists
- loose ordered lists with continuation paragraphs
- fenced code blocks
- pipe tables
- external image links
- local/non-portable image placeholders

Expected limitation:
- maths markup is included as plain text only. The online converter does not currently render LaTeX/MathJax.

Paste everything below into the online converter.

---

# **[USER]**

Can you test the Markdown handling in this converter?

# **[CHATBOT]**

# Heading 1

## Heading 2

### Heading 3

This is a normal paragraph. It includes **bold text**, *italic text*, `inline code`, and a [link to Example](https://example.com).

This is a second paragraph after a blank line. It should not merge into the first paragraph.

> This is a blockquote.
> It has a second quoted line.

Here is an unordered list:

- First bullet
- Second bullet with **bold**
- Third bullet with `inline code`

Here is an ordered list with loose spacing and continuation lines:

1. **First numbered item**

   This continuation paragraph should stay inside item one.

2. **Second numbered item**

   This continuation paragraph should stay inside item two.

3. **Third numbered item**

   This continuation paragraph should stay inside item three.

Here is a compact ordered list:

1. Alpha
2. Beta
3. Gamma

Here is a pipe table:

| Feature | Judgement | Comment |
| --- | --- | --- |
| Main focus | Partly clear | The broad topic is clear, but the exact angle needs narrowing. |
| Topic sentence | Too broad | It introduces the topic but not the argument. |
| Evidence | Useful | The examples are relevant but need explanation. |

Here is a fenced code block:

````html
<section class="demo">
  <p>This should stay escaped as code.</p>
</section>
````

Here is an external image:

![Example image](https://via.placeholder.com/320x160.png)

Here is a local/non-portable image:

![Local image](my-local-image.png)

Math should currently remain plain text, not rendered:

Inline math: \(x^2 + y^2 = z^2\)

Block math:

\[
E = mc^2
\]

Final paragraph after all test items.

# **[USER]**

Please test whether another user turn is parsed correctly.

# **[CHATBOT]**

This is the second chatbot turn.

It includes another small table:

| Item | Value |
| --- | --- |
| A | 10 |
| B | 20 |



Here is a compact separator table. This catches table separators that use two hyphens and right-aligned columns:

| ID | Type of mistake | Quantity |
| -- | --------------- | -------: |
| 1  | Subject-verb agreement | 2 |
| 2  | Clarity | 1 |
| 3  | Word choice | 1 |

And another numbered list:

1. One
2. Two
3. Three


## Adversarial Markdown cases

Raw HTML outside code blocks should be escaped, not rendered as live HTML:

<script>alert("raw html should not run")</script>

A dangerous Markdown link should not become an active `javascript:` link:

[do not run this](javascript:alert("bad-link"))

A data URI image should be replaced by the project image placeholder:

![data image should not render](data:image/svg+xml,<svg/onload=alert("bad-image")>)

A normal autolink should become a link if `linkify` is enabled:

https://example.com/test-path?source=regression

HTML inside a fenced code block should remain visible code:

```html
<section>
  <p>This is an HTML example inside a code block.</p>
</section>
```

An unterminated code fence should remain code to the end of the turn:

```js
const example = "<script>not live html</script>";
console.log(example);
