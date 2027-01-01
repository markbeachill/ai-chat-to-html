# Desktop app

An Electron app around the converter the online page uses (`docs/lib/converter.js`).
`npm run sync` copies that file and the collector prompt in; the other scripts run it for you.

```bash
npm install
npm start          # run it
npm test           # drive the real app (needs Playwright installed)
npm run dist       # build for this computer's system, into dist/
npm run dist -- --win portable --x64   # the single Windows .exe, from any system
```

- `main.js` has the windows, files, clipboard and saved data. Settings and chats
  are JSON files in the app's data folder.
- `exports.js` reads ChatGPT and Claude data exports.
- `renderer/` is the interface.

Builds are not signed, so Windows and macOS warn people the first time they open one.
