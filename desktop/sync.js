// Copy the shared converter and the collector prompt into the app.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(__dirname, 'renderer', 'lib');
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(path.join(root, 'docs/lib/converter.js'), path.join(out, 'converter.js'));
fs.copyFileSync(path.join(root, 'docs/lib/markdown-it-14.1.0.min.js'), path.join(out, 'markdown-it.js'));

const prompt = fs.readFileSync(path.join(root, 'conversation-collector-prompt.md'), 'utf8')
  .match(/```text\r?\n([\s\S]*?)\r?\n```/)[1].trim();
fs.writeFileSync(path.join(out, 'prompt.js'), `const DEFAULT_PROMPT = ${JSON.stringify(prompt)};\n`);
