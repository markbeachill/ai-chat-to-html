// Makes the example pages in docs/example/app/ with the converter the web and
// desktop apps use. build-demos.sh runs this.
const fs = require('fs');
const path = require('path');

const docs = path.join(__dirname, 'docs');
const markdownit = require(path.join(docs, 'lib/markdown-it-14.1.0.min.js'));
const code = fs.readFileSync(path.join(docs, 'lib/converter.js'), 'utf8');
const { parseTranscript, renderChat, chatCss } =
  new Function('window', `${code}\nreturn { parseTranscript, renderChat, chatCss };`)({ markdownit });

const turns = parseTranscript(fs.readFileSync(path.join(docs, 'example/aichat.txt'), 'utf8'));
const own = { user: '#0b6e4f', userText: '#ffffff', chatbot: '#eef6f1', page: '#dcebe3', line: '#b9d3c6', label: '#3f6b58' };
const pages = { default: [], dark: [], minimal: [], warm: [], own: ['default', own] };

fs.mkdirSync(path.join(docs, 'example/app'), { recursive: true });
for (const [name, [theme = name, colours]] of Object.entries(pages)) {
  fs.writeFileSync(path.join(docs, `example/app/${name}.html`), `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>AI Chat example, ${name === 'own' ? 'own colours' : `${name} style`}</title>
  <style>body { margin: 0; }
${chatCss(theme, colours)}</style>
</head>
<body>
${renderChat(turns)}
</body>
</html>
`);
}
