# Test files

This folder contains manual regression material for checking the online converter.

## `online-markdown-regression.md`

Paste the full contents of this file into the online converter after making parser or styling changes.

It is designed to catch common browser-parser failures, especially:

- numbered lists restarting at `1`
- loose numbered-list continuation paragraphs escaping outside their list item
- pipe tables being treated as plain paragraphs
- fenced code blocks rendering as real HTML instead of escaped code
- local image paths being preserved when they should become placeholders
- multiple user/chatbot turns being merged incorrectly

Maths markup is intentionally included only as a limitation check. The online converter is not expected to render LaTeX/MathJax at this stage.

The generated chat wrapper should use `div.ai-chat-page`, not `main.ai-chat-page`, so snippets can be embedded safely inside pages that already have a `<main>` element.
