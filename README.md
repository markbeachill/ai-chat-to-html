# AI Chat to HTML

Turn an AI chat into a clean web page or Word file. Collect the chat, edit it turn by turn, choose the colours and save it.

- **[Open the web app](https://markbeachill.github.io/ai-chat-to-html/web-app/)**: nothing to install.
- **[Download the desktop app](https://markbeachill.github.io/ai-chat-to-html/download.html)**: the same app for Windows, Mac and Linux, which works offline.

New versions come out regularly. The web app updates itself. The desktop app doesn't, and doesn't tell you about new versions, so look at the download page now and then and install the new one over the old.

[Website](https://markbeachill.github.io/ai-chat-to-html/) · [Guide](https://markbeachill.github.io/ai-chat-to-html/instructions.html) · [Styles](https://markbeachill.github.io/ai-chat-to-html/styling.html) · [Collector](https://markbeachill.github.io/ai-chat-to-html/collector.html)

## The web and desktop apps

Both collect a chat with a prompt, or open pasted text, a transcript or a ChatGPT or Claude export. You edit it turn by turn, pick a style, change any of its colours, and save a web page or a Word file. Maths written in LaTeX becomes proper formulas, which Word can edit. Chats stay on your device.

They share one set of screens, in [docs/web-app/](docs/web-app/), which the website serves directly. [desktop/](desktop/README.md) wraps the same files in Electron. Raising the version there and merging to `main` builds it for all three systems and updates the download page.

## The transcript format

Saved transcripts are plain Markdown with a role line before each turn:

```text
# **[USER]**
Tell me about gravity?
# **[CHATBOT]**
Gravity is the force that attracts objects with mass toward each other...
```

The [Conversation Collector Prompt](conversation-collector-prompt.md) asks a chatbot to write out a whole conversation this way. Check the result, as the chatbot can miss turns.

## The Python tool

It has been retired, because the apps do its job. The [last version](https://github.com/markbeachill/ai-chat-to-html/tree/v0.2.0) is in the v0.2.0 release.

## Publishing with GitHub Pages

This repo is Pages-ready with no build step:

1. Push the repo to GitHub.
2. In the repo: **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to *Deploy from a branch*,
   choose branch `main` and folder `/docs`, and save.
4. After a minute your site is live at
   `https://markbeachill.github.io/ai-chat-to-html/` — a site
   aimed at end users, with
   developer reference included.

## Repository layout

```
ai-chat-to-html/
├── conversation-collector-prompt.md  The collector prompt
├── desktop/               The desktop app (Electron), and the tests for both apps
├── test/                  A Markdown file for checking the converter by hand
├── AGENTS.md              Instructions for AI assistants
├── .github/               Builds, tests, and automatic-updates.md: how packages stay up to date
├── build-demos.js         Regenerates the site's example pages
├── build-download-page.py Puts a new app version on the download page
└── docs/                  The project website (served by GitHub Pages)
    ├── web-app/           The web app, and the desktop app's screens
    ├── lib/               The shared converter, and the libraries the apps use
    ├── index.html         Home
    ├── app.html           The desktop app
    ├── download.html      Download page
    ├── instructions.html  Guide to both apps
    ├── collector.html  styling.html  word.html  example.html  markdown-guide.html
    ├── example/           Example pages shown by the site
    ├── css/               Stylesheets from the old Python tool, for sites that link to them
    └── tool.html  setup.html  reference.html  online-converter.html
                           Kept so that old links still lead somewhere
```

## License

MIT — see [LICENSE](LICENSE).

