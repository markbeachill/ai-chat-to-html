// The converter shared by the online page and the desktop app. Needs markdown-it loaded first.

// Keep these rules in step with parse_transcript in aichatprocess.py.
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

function createMarkdownRenderer() {
  if (!window.markdownit) return null;

  const md = window.markdownit({
    html: false,
    linkify: true,
    typographer: false,
    breaks: false
  });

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

function markdownToHtml(markdown) {
  if (!CHAT_MARKDOWN) {
    return '<p>[Markdown parser unavailable. Check the markdown-it dependency or use the local Python route.]</p>';
  }

  return CHAT_MARKDOWN.render(markdown).trim();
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

function wordStyles(styleName) {
  const common = {
    transcript: 'max-width:680px; font-family:Calibri,Arial,sans-serif;',
    ul: 'margin:0 0 8px 0; padding-left:22px;',
    ol: 'margin:0 0 8px 0; padding-left:22px;',
    li: 'margin:0 0 3px 0;'
  };

  if (styleName === 'compact') {
    return {
      ...common,
      turn: 'margin:0 0 9px 0; padding:0;',
      roleUser: 'margin:0 0 2px 0; font-family:Arial,sans-serif; font-size:10pt; font-weight:bold; color:#1a4f8b;',
      roleChatbot: 'margin:0 0 2px 0; font-family:Arial,sans-serif; font-size:10pt; font-weight:bold; color:#444444;',
      body: 'margin:0; font-family:Calibri,Arial,sans-serif; font-size:10pt; color:#1a1a1a; line-height:1.35;',
      p: 'margin:0 0 5px 0;',
      heading: 'margin:0 0 5px 0; font-family:Calibri,Arial,sans-serif; font-weight:bold; color:#1a1a1a;'
    };
  }

  if (styleName === 'plain') {
    return {
      ...common,
      turn: 'margin:0 0 14px 0; padding:0;',
      roleUser: 'margin:0 0 4px 0; font-family:Calibri,Arial,sans-serif; font-size:11pt; font-weight:bold; color:#000000;',
      roleChatbot: 'margin:0 0 4px 0; font-family:Calibri,Arial,sans-serif; font-size:11pt; font-weight:bold; color:#000000;',
      body: 'margin:0; font-family:Calibri,Arial,sans-serif; font-size:11pt; color:#000000; line-height:1.5;',
      p: 'margin:0 0 8px 0;',
      heading: 'margin:0 0 8px 0; font-family:Calibri,Arial,sans-serif; font-weight:bold; color:#000000;'
    };
  }

  return {
    ...common,
    turn: 'margin:0 0 18px 0; padding:0;',
    roleUser: 'margin:0 0 6px 0; font-family:Arial,sans-serif; font-size:11pt; font-weight:bold; color:#1a4f8b;',
    roleChatbot: 'margin:0 0 6px 0; font-family:Arial,sans-serif; font-size:11pt; font-weight:bold; color:#444444;',
    body: 'margin:0; font-family:Calibri,Arial,sans-serif; font-size:11pt; color:#1a1a1a; line-height:1.5;',
    p: 'margin:0 0 8px 0;',
    heading: 'margin:0 0 8px 0; font-family:Calibri,Arial,sans-serif; font-weight:bold; color:#1a1a1a;'
  };
}

function markdownToWordHtml(markdown, styleName) {
  const s = wordStyles(styleName);
  const html = markdownToHtml(markdown);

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
    .replace(/<a(?:\s+[^>]*)?>/g, match => match.replace('<a', '<a style="color:#0563c1; text-decoration:underline;"'))
    .replace(/<img(?:\s+[^>]*)?>/g, match => match.replace('<img', '<img style="max-width:100%; height:auto;"'));
}

function chatCss(theme) {
  const themes = {
    default: { page: '#f6f7fb', window: '#ffffff', line: '#d8dde7', strongLine: '#9aa3b2', user: '#e7f0ff', chatbot: '#f4f6f9', text: '#172033', muted: '#5f6b7a', quoteBg: 'rgba(0, 0, 0, 0.04)' },
    dark: { page: '#111827', window: '#172033', line: '#374151', strongLine: '#667085', user: '#1d4ed8', chatbot: '#273244', text: '#f9fafb', muted: '#cbd5e1', quoteBg: 'rgba(255, 255, 255, 0.06)' },
    minimal: { page: '#ffffff', window: '#ffffff', line: '#e5e7eb', strongLine: '#9aa3b2', user: '#ffffff', chatbot: '#ffffff', text: '#111827', muted: '#6b7280', quoteBg: 'rgba(0, 0, 0, 0.035)' },
    warm: { page: '#fbf7f2', window: '#fffaf5', line: '#ead8c8', strongLine: '#aa8f78', user: '#fdebd3', chatbot: '#fff4e8', text: '#2b2118', muted: '#7a624e', quoteBg: 'rgba(120, 90, 50, 0.08)' }
  };
  const t = themes[theme] || themes.default;

  return `.ai-chat-page {
  width: 100%;
  background: ${t.page};
  color: ${t.text};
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
  gap: 1rem;
}

.ai-chat-page .ai-chat-turn {
  display: grid;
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
  color: ${t.muted};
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
  color: ${theme === 'dark' ? '#79c0ff' : t.user === '#ffffff' ? '#1d4ed8' : t.user};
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

function renderChat(turns) {
  const parts = turns.map(turn => {
    const label = escapeHtml(turn.label || (turn.role === 'user' ? 'User' : 'Chatbot'));
    const cls = turn.role === 'user' ? 'ai-chat-turn--user ai-chat-user' : 'ai-chat-turn--chatbot ai-chat-chatbot';
    return `    <section class="ai-chat-turn ${cls}">
<div class="ai-chat-role">${label}</div>
<div class="ai-chat-bubble">
  ${indentHtml(markdownToHtml(turn.content), '        ')}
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

function renderWord(turns, styleName) {
  const s = wordStyles(styleName);
  const parts = turns.map(turn => {
    const label = escapeHtml(turn.label || (turn.role === 'user' ? 'User' : 'Chatbot'));
    const cls = turn.role === 'user' ? 'wt--user' : 'wt--chatbot';
    const roleStyle = turn.role === 'user' ? s.roleUser : s.roleChatbot;
    return `  <div class="wt ${cls}" style="${s.turn}">
    <p class="wt-role" style="${roleStyle}">${label}</p>
    <div class="wt-body" style="${s.body}">
${indentHtml(markdownToWordHtml(turn.content, styleName), '      ')}
    </div>
  </div>`;
  });

  return `<div class="word-transcript" style="${s.transcript}">
${parts.join('\n')}
</div>`;
}
