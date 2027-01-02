# Desktop app

An Electron app around the same screens as the web app. They live in
[`docs/web-app/`](../docs/web-app/), so edit them there. `npm run sync` copies
them in, and the other scripts run it for you.

```bash
npm install
npm start          # run it
npm test           # drive the real desktop app
npm run test:web   # drive the web app in Chrome
npm run dist       # build for this computer's system, into dist/
npm run dist -- --win portable --x64   # the single Windows .exe, from any system
```

- `main.js` has the windows, saving, clipboard and stored data. Settings and chats
  are JSON files in the app's data folder.
- `docs/web-app/web.js` does those same jobs in a browser.
- `docs/web-app/exports.js` reads ChatGPT and Claude data exports in both.
- `docs/web-app/equations.js` turns formulas into Word equations in both.
- `npm run sync` also refreshes the libraries in `docs/lib/` from the versions in
  `package.json`, and the collector prompt. Commit what it changes there.

## Releasing

Raise `version` in `package.json` and merge to `main`. The build in
`.github/workflows/build.yml` tests the app on all three systems, makes a GitHub
release and puts the new links on the website's download page.

Updates to Electron and other packages merge and release by themselves, at most once a
month: see [automatic updates](../.github/automatic-updates.md).

Builds are not signed, so Windows and macOS warn people the first time they open one.
