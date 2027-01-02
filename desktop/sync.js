// The app's screens live in docs/web-app, where the website serves them as the
// web app. This copies them in here, and keeps the libraries in docs/lib at the
// versions package.json names. Commit any change it makes under docs/lib.
const fs = require('fs');
const path = require('path');

const docs = path.join(__dirname, '../docs');
const lib = path.join(docs, 'lib');

const prompt = fs.readFileSync(path.join(docs, '../conversation-collector-prompt.md'), 'utf8')
  .match(/```text\r?\n([\s\S]*?)\r?\n```/)[1].trim().replace(/\r\n/g, '\n');
fs.writeFileSync(path.join(lib, 'prompt.js'), `const DEFAULT_PROMPT = ${JSON.stringify(prompt)};\n`);

const vendor = (name, file) => fs.copyFileSync(path.join(__dirname, 'node_modules', file), path.join(lib, name));
vendor('html-to-docx.js', '@turbodocx/html-to-docx/dist/html-to-docx.browser.js');
vendor('html-to-docx-LICENSE.txt', '@turbodocx/html-to-docx/LICENSE');
vendor('katex.js', 'katex/dist/katex.min.js');
vendor('katex-LICENSE.txt', 'katex/LICENSE');
vendor('zip.js', '@zip.js/zip.js/dist/zip-core.min.js');
vendor('zip-LICENSE.txt', '@zip.js/zip.js/LICENSE');

const copy = (from, to, filter) => {
  fs.rmSync(path.join(__dirname, to), { recursive: true, force: true });
  fs.cpSync(from, path.join(__dirname, to), { recursive: true, filter });
};
copy(path.join(docs, 'web-app'), 'renderer');
// The desktop app makes Word files outside the page, so it has its own copy of that library.
copy(lib, 'lib', file => !path.basename(file).startsWith('html-to-docx'));
