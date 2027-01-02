// The converter shared by the web app and the desktop app. Needs markdown-it and
// KaTeX loaded first.

const ROLE_LINE = /^\s*(?:#{1,6}\s*[*_]*\s*\[\s*(USER|CHATBOT)\s*\].*|[>*_\s]*\[\s*(USER|CHATBOT)\s*\][*_:\s]*)$/i;
const FENCE = /^\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])\s+)?(`{3,}|~{3,})(.*)$/;

const WORD_BROWSER_CSS = {"default": "/* Word-friendly transcript styles (default) \u2014 browser view only.\n * Inline styles on each element are what survive a paste into Word; these\n * rules just tidy the browser view.\n */\nbody { background: #ffffff; margin: 24px; }\n.word-transcript { max-width: 680px; font-family: Calibri, Arial, sans-serif; }\n.wt { margin:0 0 18px 0; padding:0; }\n\n.wt-role { margin:0 0 6px 0; font-family:Arial,sans-serif; font-size:11pt; font-weight:bold; color:#444444; }\n.wt--user .wt-role { margin:0 0 6px 0; font-family:Arial,sans-serif; font-size:11pt; font-weight:bold; color:#1a4f8b; }\n.wt-body { margin:0; font-family:Calibri,Arial,sans-serif; font-size:11pt; color:#1a1a1a; line-height:1.5; }\n.wt-body p { margin:0 0 8px 0; }\n.wt-body ul, .wt-body ol { margin:0 0 8px 0; padding-left:22px; }\n.wt-body li { margin:0 0 3px 0; }\n.wt-body pre { margin:0 0 10px 0; padding:10px 12px; background:#f3f3f3; border:1px solid #cccccc; font-family:Consolas,monospace; font-size:10pt; white-space:pre-wrap; }\n.wt-body code { font-family:Consolas,monospace; font-size:10pt; background:#f3f3f3; }\n.wt-body pre code { background: none; }\n", "compact": "/* Word-friendly transcript styles (compact) \u2014 browser view only.\n * Inline styles on each element are what survive a paste into Word; these\n * rules just tidy the browser view.\n */\nbody { background: #ffffff; margin: 24px; }\n.word-transcript { max-width: 680px; font-family: Calibri, Arial, sans-serif; }\n.wt { margin:0 0 9px 0; padding:0; }\n.wt:last-child { border-bottom: none; }\n.wt-role { margin:0 0 2px 0; font-family:Arial,sans-serif; font-size:10pt; font-weight:bold; color:#444444; }\n.wt--user .wt-role { margin:0 0 2px 0; font-family:Arial,sans-serif; font-size:10pt; font-weight:bold; color:#1a4f8b; }\n.wt-body { margin:0; font-family:Calibri,Arial,sans-serif; font-size:10pt; color:#1a1a1a; line-height:1.35; }\n.wt-body p { margin:0 0 5px 0; }\n.wt-body ul, .wt-body ol { margin:0 0 5px 0; padding-left:20px; }\n.wt-body li { margin:0 0 1px 0; }\n.wt-body pre { margin:0 0 6px 0; padding:7px 9px; background:#f3f3f3; border:1px solid #cccccc; font-family:Consolas,monospace; font-size:9pt; white-space:pre-wrap; }\n.wt-body code { font-family:Consolas,monospace; font-size:9pt; background:#f3f3f3; }\n.wt-body pre code { background: none; }\n", "plain": "/* Word-friendly transcript styles (plain) \u2014 browser view only.\n * Inline styles on each element are what survive a paste into Word; these\n * rules just tidy the browser view.\n */\nbody { background: #ffffff; margin: 24px; }\n.word-transcript { max-width: 680px; font-family: Calibri, Arial, sans-serif; }\n.wt { margin:0 0 14px 0; padding:0; }\n.wt:last-child { border-bottom: none; }\n.wt-role { margin:0 0 4px 0; font-family:Calibri,Arial,sans-serif; font-size:11pt; font-weight:bold; color:#000000; }\n.wt--user .wt-role { margin:0 0 4px 0; font-family:Calibri,Arial,sans-serif; font-size:11pt; font-weight:bold; color:#000000; }\n.wt-body { margin:0; font-family:Calibri,Arial,sans-serif; font-size:11pt; color:#000000; line-height:1.5; }\n.wt-body p { margin:0 0 8px 0; }\n.wt-body ul, .wt-body ol { margin:0 0 8px 0; padding-left:22px; }\n.wt-body li { margin:0 0 3px 0; }\n.wt-body pre { margin:0 0 10px 0; padding:8px 10px; border:1px solid #cccccc; font-family:Consolas,monospace; font-size:10pt; white-space:pre-wrap; }\n.wt-body code { font-family:Consolas,monospace; font-size:10pt; }\n.wt-body pre code { background: none; }\n"};

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function roleOf(line) {
  const match = line.match(ROLE_LINE);
  return match ? (match[1] || match[2]).toLowerCase() : null;
}

function closesFence(fence, opener) {
  return !fence.info && fence.chars.startsWith(opener.chars);
}

// Indexes of lines inside closed code fences, where markers don't count.
// An unclosed fence must not swallow the turns after it, so a fence that
// only closes beyond a role marker is believed only if no new fence opens
// first and the remaining fences still pair up. A fence that opens before
// the first turn and runs past a marker wraps the whole transcript: look
// inside it, and drop its leftover closing fence.
function codeLines(lines) {
  const fences = [];
  lines.forEach((line, index) => {
    const match = line.match(FENCE);
    if (match && !(match[1][0] === '`' && match[2].includes('`'))) {
      fences.push({ index, chars: match[1], info: match[2].trim() });
    }
  });
  const hasRole = (from, to) => lines.slice(from, to).some(roleOf);
  const inside = new Set();
  const unpaired = [];
  let wrapped = false;
  let n = 0;
  while (n < fences.length) {
    const opener = fences[n];
    let close = fences.findIndex((f, m) => m > n && closesFence(f, opener));
    if (close > 0 && hasRole(opener.index + 1, fences[close].index)) {
      if (!hasRole(0, opener.index)) {
        wrapped = true;
        n += 1;
        continue;
      }
      const reopened = fences.slice(n + 1, close)
        .some(f => f.info && hasRole(opener.index + 1, f.index));
      let open = null;
      for (const f of fences.slice(close + 1)) {
        if (!open) open = f;
        else if (closesFence(f, open)) open = null;
      }
      if (reopened || open) close = -1;
    }
    if (close < 0) {
      if (!opener.info) unpaired.push(opener.index);
      n += 1;
      continue;
    }
    for (let i = opener.index; i <= fences[close].index; i += 1) inside.add(i);
    n = close + 1;
  }
  return { inside, dropped: wrapped ? unpaired.pop() : undefined };
}

function parseTranscript(text) {
  const lines = text.split(/\r?\n/);
  const { inside: code, dropped } = codeLines(lines);
  const turns = [];
  let role = null;
  let buffer = [];

  function closeTurn() {
    const content = buffer.join('\n').replace(/^(?:[ \t]*\n)+/, '').trimEnd();
    if (role && content) turns.push({ role, content });
    buffer = [];
  }

  lines.forEach((line, index) => {
    if (index === dropped) return;
    const marker = code.has(index) ? null : roleOf(line);
    if (marker) {
      closeTurn();
      role = marker;
    } else if (role) {
      buffer.push(line);
    }
  });

  closeTurn();
  return turns;
}

// Formulas are LaTeX between $...$, $$...$$, \(...\) or \[...\]. A single dollar
// only counts when it hugs its formula and no letter or digit follows the
// closing one, so that "$5 and $10" stays as money.
const MATHS_MARKS = [['$$', '$$', true], ['\\[', '\\]', true], ['\\(', '\\)', false], ['$', '$', false]];

function mathsInline(state, silent) {
  if (!state.env.maths) return false;
  const { src, pos } = state;
  const marks = MATHS_MARKS.find(([open]) => src.startsWith(open, pos));
  if (!marks) return false;
  const [open, close, display] = marks;
  const start = pos + open.length;
  let end = src.indexOf(close, start);
  while (end > 0 && src[end - 1] === '\\' && close[0] === '$') end = src.indexOf(close, end + 1);
  if (end < 0) return false;
  const content = src.slice(start, end);
  if (!content.trim() || content.includes('`')) return false;
  if (open === '$' && (/^\s|\s$/.test(content) || /\w/.test(src[end + 1] || ''))) return false;
  if (!silent) {
    const token = state.push('maths', '', 0);
    Object.assign(token, { content: content.trim(), block: display, markup: src.slice(pos, end + close.length) });
  }
  state.pos = end + close.length;
  return true;
}

// A formula on lines of its own, whose text could look like a list or heading.
function mathsBlock(state, line, lastLine, silent) {
  if (!state.env.maths || state.sCount[line] - state.blkIndent >= 4) return false;
  const text = n => state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n]).trim();
  const marks = MATHS_MARKS.find(([open, , display]) => display && text(line).startsWith(open));
  if (!marks) return false;
  const [open, close] = marks;
  const parts = [];
  for (let n = line; n < lastLine; n += 1) {
    if (n > line && text(n) && state.sCount[n] < state.blkIndent) return false;
    const part = n === line ? text(n).slice(open.length) : text(n);
    const end = part.indexOf(close);
    if (end < 0) {
      parts.push(part);
      continue;
    }
    if (end + close.length !== part.length) return false; // more follows, so it is part of a sentence
    parts.push(part.slice(0, end));
    const content = parts.filter(Boolean).join('\n').trim();
    if (!content) return false;
    if (silent) return true;
    const token = state.push('maths', '', 0);
    Object.assign(token, { content, block: true, markup: `${open}${content}${close}`, map: [line, n + 1] });
    state.line = n + 1;
    return true;
  }
  return false;
}

// MathML, which browsers draw themselves, so a saved page needs no fonts or scripts.
function formulaToMathml(tex, display) {
  return spacedFunctions(window.katex.renderToString(tex, { output: 'mathml', displayMode: display, throwOnError: true })
    .replace(/^<span class="katex">|<\/span>$/g, ''));
}

// KaTeX follows a name such as sin or lim with an invisible sign, which neither
// Word nor browsers give any room, so "sin x" would read "sinx". Add a thin
// space after the name, or after its subscript, unless a bracket comes next.
function spacedFunctions(mathml) {
  const open = []; // the elements we are inside, and whether each ends with a name
  let out = '';
  for (let at = 0; at < mathml.length;) {
    const [piece, closing, tag] = mathml.slice(at).match(/^<(\/?)([\w-]+)[^>]*>|^[^<]+/);
    out += piece;
    at += piece.length;
    if (!tag) {
      if (piece === '\u2061') open.at(-1).name = true;
    } else if (!closing) {
      open.push({ tag, name: false });
    } else if (open.pop().name) {
      const rest = mathml.slice(at);
      const parent = open.at(-1);
      if (/^m(sub|sup|under|over)/.test(parent.tag) || rest.startsWith('</mrow>')) parent.name = true;
      else if (!/^(<\/|(<mrow>)?<mo[^>]*>[([{])/.test(rest)) out += '<mspace width="0.1667em"></mspace>';
    }
  }
  return out;
}

// Browsers ignore MathML's request for bold, script or blackboard letters and
// expect the special characters for them instead.
const MATHS_LETTERS = { // where each alphabet starts: capitals, small letters, digits
  bold: [0x1D400, 0x1D41A, 0x1D7CE], 'bold-italic': [0x1D468, 0x1D482], script: [0x1D49C, 0x1D4B6], fraktur: [0x1D504, 0x1D51E],
  'double-struck': [0x1D538, 0x1D552, 0x1D7D8], 'sans-serif': [0x1D5A0, 0x1D5BA, 0x1D7E2], monospace: [0x1D670, 0x1D68A, 0x1D7F6]
};
const MATHS_ODD_LETTERS = { // these were given characters earlier, elsewhere
  script: 'BℬEℰFℱHℋIℐLℒMℳRℛeℯgℊoℴ', fraktur: 'CℭHℌIℑRℜZℨ', 'double-struck': 'CℂHℍNℕPℙQℚRℝZℤ'
};

function styledLetters(mathml) {
  return mathml.replace(/<(m[ino]|mtext) mathvariant="([\w-]+)">([^<&]*)</g, (all, tag, variant, text) => {
    const starts = MATHS_LETTERS[variant];
    if (!starts) return all;
    const odd = MATHS_ODD_LETTERS[variant] || '';
    return `<${tag} mathvariant="normal">${text.replace(/[A-Za-z0-9]/g, letter => {
      const known = [...odd].findIndex((c, i) => i % 2 === 0 && c === letter);
      if (known >= 0) return odd[known + 1];
      const kind = letter <= '9' ? 2 : letter <= 'Z' ? 0 : 1;
      return starts[kind] ? String.fromCodePoint(starts[kind] + letter.charCodeAt(0) - '0Aa'.charCodeAt([1, 2, 0][kind])) : letter;
    })}<`;
  });
}

// Browsers also ignore the column alignment that lines up equals signs.
function alignedColumns(mathml) {
  const tables = [];
  return mathml.replace(/<(\/?)(mtable|mtr|mtd)\b([^>]*)>/g, (all, closing, tag, attributes) => {
    if (tag === 'mtable') {
      if (closing) tables.pop();
      else tables.push({ sides: (attributes.match(/columnalign="([^"]*)"/)?.[1] || '').split(' '), column: 0 });
    } else if (!closing && tag === 'mtr') {
      tables.at(-1).column = 0;
    } else if (!closing) {
      const table = tables.at(-1);
      const side = table.sides[table.column];
      table.column += 1;
      if (/^(left|right)$/.test(side)) return `<mtd style="text-align:${side}"${attributes}>`;
    }
    return all;
  });
}

function showFormula(tex, display, source) {
  try {
    return alignedColumns(styledLetters(formulaToMathml(tex, display)));
  } catch { // not valid LaTeX, or KaTeX is missing
    return escapeHtml(source);
  }
}

function createMarkdownRenderer() {
  if (!window.markdownit) return null;

  const md = window.markdownit({
    html: false,
    linkify: true,
    typographer: false,
    breaks: false
  });

  md.block.ruler.before('fence', 'maths', mathsBlock, { alt: ['paragraph', 'blockquote', 'list'] });
  md.inline.ruler.before('escape', 'maths', mathsInline);
  md.renderer.rules.maths = (tokens, index, _options, env) => {
    const { content, block, markup, map } = tokens[index];
    const html = env.maths(content, block, markup);
    return map ? `<p>${html}</p>\n` : html; // only the block rule sets map
  };

  const defaultImageRenderer = md.renderer.rules.image || function(tokens, idx, options, env, self) {
    return self.renderToken(tokens, idx, options);
  };

  md.renderer.rules.image = function(tokens, idx, options, env, self) {
    const token = tokens[idx];
    const srcIndex = token.attrIndex('src');
    const src = srcIndex >= 0 ? String(token.attrs[srcIndex][1]).trim() : '';
    const alt = token.content || '';

    if (/^https?:\/\//i.test(src)) {
      return defaultImageRenderer(tokens, idx, options, env, self);
    }

    return escapeHtml(`[Image present in original chat — not included${alt ? ': ' + alt : ''}]`);
  };

  return md;
}

const CHAT_MARKDOWN = createMarkdownRenderer();

// maths says what to do with each formula: a function given its LaTeX, whether
// it has its own line, and the text it came from. false leaves dollars alone.
function markdownToHtml(markdown, maths = showFormula) {
  if (!CHAT_MARKDOWN) {
    return '<p>[Markdown parser unavailable. Reload the page to try again.]</p>';
  }

  return CHAT_MARKDOWN.render(markdown, { maths }).trim();
}

// Indent generated HTML for readability, except inside <pre>, where the
// extra spaces would show up in the code.
function indentHtml(html, pad) {
  let inPre = false;
  return html.split('\n').map((line, i) => {
    const out = i === 0 || inPre ? line : pad + line;
    if (line.includes('<pre') || line.includes('</pre>')) {
      inPre = line.lastIndexOf('<pre') > line.lastIndexOf('</pre>');
    }
    return out;
  }).join('\n');
}

// The colours each style starts with. Any of them can be replaced by passing
// { key: '#rrggbb' } as the last argument of the functions below.
const CHAT_COLOURS = {
  default: { page: '#f6f7fb', window: '#ffffff', user: '#e7f0ff', userText: '#172033', chatbot: '#f4f6f9', chatbotText: '#172033', label: '#5f6b7a', line: '#d8dde7', link: '#1d4ed8' },
  dark: { page: '#111827', window: '#172033', user: '#1d4ed8', userText: '#f9fafb', chatbot: '#273244', chatbotText: '#f9fafb', label: '#cbd5e1', line: '#374151', link: '#79c0ff' },
  minimal: { page: '#ffffff', window: '#ffffff', user: '#ffffff', userText: '#111827', chatbot: '#ffffff', chatbotText: '#111827', label: '#6b7280', line: '#e5e7eb', link: '#1d4ed8' },
  warm: { page: '#fbf7f2', window: '#fffaf5', user: '#fdebd3', userText: '#2b2118', chatbot: '#fff4e8', chatbotText: '#2b2118', label: '#7a624e', line: '#ead8c8', link: '#9a3f12' }
};

const WORD_COLOURS = {
  default: { user: '#1a4f8b', chatbot: '#444444', heading: '#1a1a1a', text: '#1a1a1a', link: '#0563c1' },
  compact: { user: '#1a4f8b', chatbot: '#444444', heading: '#1a1a1a', text: '#1a1a1a', link: '#0563c1' },
  plain: { user: '#000000', chatbot: '#000000', heading: '#000000', text: '#000000', link: '#0563c1' }
};

function wordStyles(styleName, colours) {
  const c = { ...(WORD_COLOURS[styleName] || WORD_COLOURS.default), ...colours };
  const look = {
    compact: { turn: '9px', gap: '2px', size: '10pt', line: '1.35', p: '5px', labels: 'Arial,sans-serif' },
    plain: { turn: '14px', gap: '4px', size: '11pt', line: '1.5', p: '8px', labels: 'Calibri,Arial,sans-serif' }
  }[styleName] || { turn: '18px', gap: '6px', size: '11pt', line: '1.5', p: '8px', labels: 'Arial,sans-serif' };
  const role = colour => `margin:0 0 ${look.gap} 0; font-family:${look.labels}; font-size:${look.size}; font-weight:bold; color:${colour};`;

  return {
    transcript: 'max-width:680px; font-family:Calibri,Arial,sans-serif;',
    ul: 'margin:0 0 8px 0; padding-left:22px;',
    ol: 'margin:0 0 8px 0; padding-left:22px;',
    li: 'margin:0 0 3px 0;',
    turn: `margin:0 0 ${look.turn} 0; padding:0;`,
    roleUser: role(c.user),
    roleChatbot: role(c.chatbot),
    body: `margin:0; font-family:Calibri,Arial,sans-serif; font-size:${look.size}; color:${c.text}; line-height:${look.line};`,
    p: `margin:0 0 ${look.p} 0;`,
    heading: `margin:0 0 ${look.p} 0; font-family:Calibri,Arial,sans-serif; font-weight:bold; color:${c.heading};`,
    link: `color:${c.link}; text-decoration:underline;`
  };
}

function markdownToWordHtml(markdown, s, maths) {
  const html = markdownToHtml(markdown, maths);

  return html
    .replace(/<p>/g, `<p style="${s.p}">`)
    .replace(/<ul>/g, `<ul style="${s.ul}">`)
    .replace(/<ol>/g, `<ol style="${s.ol}">`)
    .replace(/<li>/g, `<li style="${s.li}">`)
    .replace(/<table>/g, '<table style="border-collapse:collapse; margin:0 0 10px 0; width:100%;">')
    .replace(/<th(?:\s+[^>]*)?>/g, '<th style="border:1.5px solid #666666; padding:4px 6px; font-family:Calibri,Arial,sans-serif; font-size:10pt; font-weight:bold; text-align:left; background:#f2f2f2;">')
    .replace(/<td(?:\s+[^>]*)?>/g, '<td style="border:1.5px solid #666666; padding:4px 6px; font-family:Calibri,Arial,sans-serif; font-size:10pt; text-align:left; vertical-align:top;">')
    .replace(/<h[1-6]>/g, `<p style="${s.heading}">`)
    .replace(/<\/h[1-6]>/g, '</p>')
    .replace(/<code(?:\s+[^>]*)?>/g, '<code style="font-family:Consolas,monospace; font-size:10pt;">')
    .replace(/<a(?:\s+[^>]*)?>/g, match => match.replace('<a', `<a style="${s.link}"`))
    .replace(/<img(?:\s+[^>]*)?>/g, match => match.replace('<img', '<img style="max-width:100%; height:auto;"'));
}

function chatCss(theme, colours) {
  const t = {
    ...(CHAT_COLOURS[theme] || CHAT_COLOURS.default),
    strongLine: { dark: '#667085', warm: '#aa8f78' }[theme] || '#9aa3b2',
    quoteBg: { dark: 'rgba(255, 255, 255, 0.06)', minimal: 'rgba(0, 0, 0, 0.035)', warm: 'rgba(120, 90, 50, 0.08)' }[theme] || 'rgba(0, 0, 0, 0.04)',
    ...colours
  };

  return `.ai-chat-page {
  width: 100%;
  background: ${t.page};
  color: ${t.chatbotText};
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  line-height: 1.55;
}

.ai-chat-page,
.ai-chat-page *,
.ai-chat-page *::before,
.ai-chat-page *::after {
  box-sizing: border-box;
}

.ai-chat-page .ai-chat-window {
  width: min(100%, 860px);
  max-width: 860px;
  margin-inline: auto;
  margin-block: 0;
  padding: 1rem;
  background: ${t.window};
  border: 1px solid ${t.line};
  border-radius: 1rem;
}

.ai-chat-page .ai-chat-log {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem;
}

.ai-chat-page .ai-chat-turn {
  display: grid;
  grid-template-columns: minmax(0, auto);
  gap: 0.35rem;
  max-width: 85%;
}

.ai-chat-page .ai-chat-turn--user,
.ai-chat-page .ai-chat-user {
  justify-self: end;
}

.ai-chat-page .ai-chat-turn--chatbot,
.ai-chat-page .ai-chat-chatbot {
  justify-self: start;
}

.ai-chat-page .ai-chat-role {
  color: ${t.label};
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  margin: 0;
}

.ai-chat-page .ai-chat-bubble {
  padding: 1rem;
  border: 1px solid ${t.line};
  border-radius: 0.85rem;
  overflow-wrap: anywhere;
  color: inherit;
}

.ai-chat-page .ai-chat-turn--user .ai-chat-bubble,
.ai-chat-page .ai-chat-user .ai-chat-bubble {
  background: ${t.user};
  color: ${t.userText};
}

.ai-chat-page .ai-chat-turn--chatbot .ai-chat-bubble,
.ai-chat-page .ai-chat-chatbot .ai-chat-bubble {
  background: ${t.chatbot};
}

.ai-chat-page .ai-chat-bubble > :first-child {
  margin-top: 0;
}

.ai-chat-page .ai-chat-bubble > :last-child {
  margin-bottom: 0;
}

.ai-chat-page .ai-chat-bubble p {
  margin: 0 0 0.7em;
  color: inherit;
}

.ai-chat-page .ai-chat-bubble h1,
.ai-chat-page .ai-chat-bubble h2,
.ai-chat-page .ai-chat-bubble h3,
.ai-chat-page .ai-chat-bubble h4,
.ai-chat-page .ai-chat-bubble h5,
.ai-chat-page .ai-chat-bubble h6 {
  margin: 0.6em 0 0.4em;
  line-height: 1.3;
  color: inherit;
  font-weight: 700;
}

.ai-chat-page .ai-chat-bubble h1 { font-size: 1.45em; }
.ai-chat-page .ai-chat-bubble h2 { font-size: 1.3em; }
.ai-chat-page .ai-chat-bubble h3 { font-size: 1.15em; }
.ai-chat-page .ai-chat-bubble h4,
.ai-chat-page .ai-chat-bubble h5,
.ai-chat-page .ai-chat-bubble h6 { font-size: 1em; }

.ai-chat-page .ai-chat-bubble strong,
.ai-chat-page .ai-chat-bubble b {
  color: inherit;
  font-weight: 700;
}

.ai-chat-page .ai-chat-bubble em,
.ai-chat-page .ai-chat-bubble i {
  color: inherit;
  font-style: italic;
}

.ai-chat-page .ai-chat-bubble math {
  font-family: "Cambria Math", "STIX Two Math", "STIX Math", "Latin Modern Math", "Noto Sans Math", math;
  font-size: 1.1em;
}

.ai-chat-page .ai-chat-bubble menclose {
  border: 1px solid;
  padding: 0.2em;
}

.ai-chat-page .ai-chat-bubble math[display="block"] {
  margin: 0.3em 0;
  overflow-x: auto;
  overflow-y: hidden;
}

.ai-chat-page .ai-chat-bubble ul,
.ai-chat-page .ai-chat-bubble ol {
  margin: 0 0 0.7em;
  padding-left: 1.4em;
  color: inherit;
}

.ai-chat-page .ai-chat-bubble ul {
  list-style-type: disc;
}

.ai-chat-page .ai-chat-bubble ol {
  list-style-type: decimal;
}

.ai-chat-page .ai-chat-bubble li {
  display: list-item;
  margin: 0.2em 0;
  padding-left: 0;
  color: inherit;
}

.ai-chat-page .ai-chat-bubble li::marker {
  color: inherit;
}

.ai-chat-page .ai-chat-bubble blockquote {
  margin: 0 0 0.7em;
  padding: 0.65em 0.85em;
  border-left: 4px solid ${t.strongLine};
  background: ${t.quoteBg};
  color: inherit;
}

.ai-chat-page .ai-chat-bubble blockquote > :first-child {
  margin-top: 0;
}

.ai-chat-page .ai-chat-bubble blockquote > :last-child {
  margin-bottom: 0;
}

.ai-chat-page .ai-chat-bubble a {
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 0.12em;
}

.ai-chat-page .ai-chat-turn--chatbot .ai-chat-bubble a,
.ai-chat-page .ai-chat-chatbot .ai-chat-bubble a {
  color: ${t.link};
}

.ai-chat-page .ai-chat-bubble code {
  font-family: "SFMono-Regular", ui-monospace, Menlo, Consolas, monospace;
  font-size: 0.88em;
  background: rgba(135, 144, 154, 0.18);
  color: inherit;
  padding: 0.12em 0.36em;
  border-radius: 5px;
}

.ai-chat-page .ai-chat-turn--user .ai-chat-bubble code,
.ai-chat-page .ai-chat-user .ai-chat-bubble code {
  background: rgba(255, 255, 255, 0.22);
}

.ai-chat-page .ai-chat-bubble pre {
  overflow-x: auto;
  padding: 1rem;
  border-radius: 0.65rem;
  background: #111827;
  color: #f9fafb;
  margin: 0 0 0.7em;
  font-family: "SFMono-Regular", ui-monospace, Menlo, Consolas, monospace;
}

.ai-chat-page .ai-chat-bubble pre code {
  background: none;
  padding: 0;
  color: inherit;
  white-space: pre;
  font-size: 0.88em;
}

.ai-chat-page .ai-chat-bubble table {
  border-collapse: collapse;
  width: 100%;
  margin: 0 0 0.9em;
  font-size: 0.92em;
  color: inherit;
}

.ai-chat-page .ai-chat-bubble thead,
.ai-chat-page .ai-chat-bubble tbody,
.ai-chat-page .ai-chat-bubble tr {
  color: inherit;
}

.ai-chat-page .ai-chat-bubble th,
.ai-chat-page .ai-chat-bubble td {
  border: 1.5px solid ${t.strongLine};
  padding: 6px 8px;
  text-align: left;
  vertical-align: top;
  color: inherit;
}

.ai-chat-page .ai-chat-bubble th {
  background: ${t.quoteBg};
  font-weight: 700;
}

.ai-chat-page .ai-chat-bubble img {
  max-width: 100%;
  height: auto;
  border-radius: 0.5rem;
  margin: 0 0 0.7em;
}

@media (max-width: 520px) {
  .ai-chat-page .ai-chat-turn { max-width: 100%; }
  .ai-chat-page .ai-chat-window { padding: 0.75rem; }
}`;
}

function wordCss(styleName) {
  return WORD_BROWSER_CSS[styleName] || WORD_BROWSER_CSS.default;
}

function renderChat(turns, maths) {
  const parts = turns.map(turn => {
    const label = escapeHtml(turn.label || (turn.role === 'user' ? 'User' : 'Chatbot'));
    const cls = turn.role === 'user' ? 'ai-chat-turn--user ai-chat-user' : 'ai-chat-turn--chatbot ai-chat-chatbot';
    return `    <section class="ai-chat-turn ${cls}">
<div class="ai-chat-role">${label}</div>
<div class="ai-chat-bubble">
  ${indentHtml(markdownToHtml(turn.content, maths), '        ')}
</div>
    </section>`;
  });

  return `<div class="ai-chat-page">
  <div class="ai-chat-window">
  <div class="ai-chat-log">
${parts.join('\n\n')}
  </div>
  </div>
</div>`;
}

function renderWord(turns, styleName, colours, maths) {
  const s = wordStyles(styleName, colours);
  const parts = turns.map(turn => {
    const label = escapeHtml(turn.label || (turn.role === 'user' ? 'User' : 'Chatbot'));
    const cls = turn.role === 'user' ? 'wt--user' : 'wt--chatbot';
    const roleStyle = turn.role === 'user' ? s.roleUser : s.roleChatbot;
    return `  <div class="wt ${cls}" style="${s.turn}">
    <p class="wt-role" style="${roleStyle}">${label}</p>
    <div class="wt-body" style="${s.body}">
${indentHtml(markdownToWordHtml(turn.content, s, maths), '      ')}
    </div>
  </div>`;
  });

  return `<div class="word-transcript" style="${s.transcript}">
${parts.join('\n')}
</div>`;
}
