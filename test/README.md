# Test files

The apps are tested in `desktop/`: `npm run test:web` for the web app, in Chrome, and
`npm test` for the desktop app.

This folder holds manual regression material for checking the converter the web and desktop apps share.

## `online-markdown-regression.md`

Paste the full contents of this file into the web app after making parser or styling changes.

It is designed to catch common browser-parser failures, especially:

- numbered lists restarting at `1`
- loose numbered-list continuation paragraphs escaping outside their list item
- pipe tables being treated as plain paragraphs
- fenced code blocks rendering as real HTML instead of escaped code
- local image paths being preserved when they should become placeholders
- multiple user/chatbot turns being merged incorrectly

The formulas near the end should show as maths.

The generated chat wrapper should use `div.ai-chat-page`, not `main.ai-chat-page`, so snippets can be embedded safely inside pages that already have a `<main>` element.

The regression file also includes a compact two-hyphen table separator such as `| -- |` and a right-aligned separator such as `| -------: |`, because these previously failed in an older parser.

The apps use `markdown-it` with raw HTML disabled. Regression checks should include dangerous links, data URI images, raw HTML outside code blocks, HTML inside fenced code blocks, autolinked URLs, and unterminated fences.
