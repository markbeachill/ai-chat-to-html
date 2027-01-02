// Makes the example pages in docs/example/ with the converter the web and
// desktop apps use. Run it with node after changing the converter or aichat.txt.
const fs = require('fs');
const path = require('path');

const docs = path.join(__dirname, 'docs');
const markdownit = require(path.join(docs, 'lib/markdown-it-14.1.0.min.js'));
const katex = require(path.join(docs, 'lib/katex.js'));
const code = fs.readFileSync(path.join(docs, 'lib/converter.js'), 'utf8');
const { parseTranscript, renderChat, chatCss, renderWord, wordCss } =
  new Function('window', `${code}\nreturn { parseTranscript, renderChat, chatCss, renderWord, wordCss };`)({ markdownit, katex });

const turns = parseTranscript(fs.readFileSync(path.join(docs, 'example/aichat.txt'), 'utf8'));
const own = { user: '#0b6e4f', userText: '#ffffff', chatbot: '#eef6f1', page: '#dcebe3', line: '#b9d3c6', label: '#3f6b58' };
const pages = { default: [], dark: [], minimal: [], warm: [], own: ['default', own] };

const save = (file, title, css, body) => {
  fs.mkdirSync(path.dirname(path.join(docs, 'example', file)), { recursive: true });
  fs.writeFileSync(path.join(docs, 'example', file), `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>AI Chat example, ${title}</title>
  <style>body { margin: 0; }
${css}</style>
</head>
<body>
${body}
</body>
</html>
`);
};

for (const [name, [theme = name, colours]] of Object.entries(pages)) {
  save(`app/${name}.html`, name === 'own' ? 'own colours' : `${name} style`, chatCss(theme, colours), renderChat(turns));
}
for (const style of ['default', 'compact', 'plain']) {
  save(`word/word-${style}.html`, `Word ${style} style`, wordCss(style), renderWord(turns, style));
}
