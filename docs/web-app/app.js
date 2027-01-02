const $ = id => document.getElementById(id);
const settings = { theme: 'default', wordStyle: 'default', view: 'chat', userLabel: '', botLabel: '',
  outputFolder: '', customCss: '', colours: {}, maths: true, prompts: [], prompt: '' };

let chat = null;       // { id, title, note, turns: [{ id, role, content }], updated }
let editing = null;    // id of the turn being edited
let past = [];
let future = [];
let typing = null;     // the edit that further typing belongs to
let timers = {};

const newId = () => crypto.randomUUID();
const labelFor = role => (role === 'user' ? settings.userLabel || 'User' : settings.botLabel || 'Chatbot');
const other = role => (role === 'user' ? 'chatbot' : 'user');

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function say(message, saved = false) {
  $('status').textContent = message;
  $('openSaved').hidden = !saved || isWeb; // a web page can't open what it downloaded
}

function later(name, ms, run) {
  clearTimeout(timers[name]?.id);
  timers[name] = { run, id: setTimeout(() => { delete timers[name]; run(); }, ms) };
}

function saveSettings(changes) {
  Object.assign(settings, changes);
  return window.api.setSettings(changes);
}

// ---------------------------------------------------------------- screens

function show(screen) {
  $('pick').hidden = screen !== 'pick';
  for (const name of ['start', 'edit', 'settings']) {
    $(name).hidden = name !== screen;
    const tab = $(`go${name[0].toUpperCase()}${name.slice(1)}`);
    if (name === screen) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  $('goEdit').disabled = !chat;
  if (screen === 'start') showRecent();
  if (screen === 'edit') drawAll();
}

async function showRecent() {
  await saveNow();
  const chats = await window.api.listChats();
  $('recent').replaceChildren(...chats.map(item => el('li', {},
    el('button', { className: 'open', onclick: async () => openChat(await window.api.loadChat(item.id)) },
      item.title || 'Untitled chat',
      el('small', { textContent: `${item.turns} turns, ${new Date(item.updated).toLocaleString()}` })),
    el('button', { className: 'link', textContent: 'Delete', ariaLabel: `Delete ${item.title}`, onclick: async () => {
      if (isWeb && !confirm(`Delete "${item.title}"? This can't be undone.`)) return;
      await window.api.deleteChat(item.id);
      if (chat?.id === item.id) { clearTimeout(timers.save?.id); delete timers.save; chat = null; $('goEdit').disabled = true; }
      say(isWeb ? 'Chat deleted.' : 'Chat moved to the recycle bin.');
      showRecent();
    } })
  )));
  if (!chats.length && !isWeb) $('recent').append(el('p', { className: 'hint', textContent: 'Chats you open are kept here.' }));
}

// ---------------------------------------------------------------- chats

function openChat(next) {
  if (!next) return say('That chat could not be opened.');
  chat = next;
  editing = null;
  past = [];
  future = [];
  show('edit');
}

async function importText(text, name = '') {
  if (!text.trim()) return say('There is no text to use. Copy the chatbot\'s reply first.');
  await saveNow();
  let turns = parseTranscript(text);
  // Selecting a whole ChatGPT page copies "You said:" and "ChatGPT said:" lines.
  const marked = text.replace(/^[ \t]*(You|ChatGPT|Claude|Gemini|Copilot) said:?[ \t]*$/gim,
    (_line, who) => (who.toLowerCase() === 'you' ? '[USER]' : '[CHATBOT]'));
  if (!turns.length && marked !== text) {
    text = marked;
    turns = parseTranscript(text);
  }
  let note = '';
  if (turns.length) {
    const lines = text.split(/\r?\n/);
    const before = lines.slice(0, lines.findIndex(roleOf)).filter(line => !FENCE.test(line)).join('\n').trim();
    if (before) note = `Text before the first turn was left out: "${before.slice(0, 300)}"`;
  } else {
    turns = [{ role: 'user', content: text.trim() }];
    note = 'No [USER] or [CHATBOT] markers were found, so everything is in one turn. '
      + 'Click in the text where the speaker changes, then press Split here.';
  }
  startChat(turns, name, note);
}

function startChat(turns, name, note) {
  const title = name || turns[0].content.split('\n')[0].replace(/^[#>\-\s]+/, '').replace(/[*`]/g, '').trim().slice(0, 60) || 'Untitled chat';
  openChat({ id: newId(), title, note, turns: turns.map(t => ({ id: newId(), ...t })), updated: Date.now() });
  scheduleSave();
  say(`Opened ${turns.length} ${turns.length === 1 ? 'turn' : 'turns'}.`);
}

// A file is either one transcript or an export holding many chats.
async function openAny(file) {
  say('Opening…');
  try {
    if (!/\.(zip|json)$/i.test(file.name)) {
      return await importText(decode(await file.arrayBuffer()), file.name.replace(/\.[^.]*$/, ''));
    }
    const chats = await readExport(file);
    say('');
    await saveNow();
    show('pick');
    $('search').value = '';
    drawPicks(chats);
    $('search').oninput = () => drawPicks(chats);
    $('search').focus();
  } catch (error) {
    say(`Could not open that file. ${error.message}`);
  }
}

function drawPicks(chats) {
  const wanted = $('search').value.trim().toLowerCase();
  const matches = chats.map(item => ({ item, title: item.title || item.name || 'Untitled chat', date: dateOf(item) }))
    .filter(item => item.title.toLowerCase().includes(wanted));
  const shown = matches.slice(0, 200);
  $('found').textContent = shown.length < matches.length
    ? `Showing the newest ${shown.length} of ${matches.length} chats. Search to narrow them down.`
    : `${matches.length} ${matches.length === 1 ? 'chat' : 'chats'}`;
  $('picks').replaceChildren(...shown.map(({ item, title, date }) => el('li', {}, el('button', {
    className: 'open',
    onclick: () => {
      const turns = toTurns(item);
      if (!turns.length) return say('That chat has no text to show.');
      startChat(turns, title, '');
    }
  }, title, el('small', { textContent: date ? new Date(date).toLocaleDateString() : '' })))));
}

// UTF-8, Notepad's UTF-16, or failing those the older Windows encoding.
function decode(bytes) {
  const data = new Uint8Array(bytes);
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('windows-1252').decode(data);
  }
}

function scheduleSave() {
  later('save', 400, () => {
    chat.updated = Date.now();
    window.api.saveChat(chat).catch(error => say(`Could not save: ${error.message}`));
  });
}

async function saveNow() {
  const pending = timers.save;
  if (!pending) return;
  clearTimeout(pending.id);
  delete timers.save;
  chat.updated = Date.now();
  await window.api.saveChat(chat);
}

// ---------------------------------------------------------------- undo

const snapshot = () => JSON.stringify({ title: chat.title, turns: chat.turns, note: chat.note });

function remember() {
  past.push(snapshot());
  if (past.length > 200) past.shift();
  future = [];
}

// Record one undo step per burst of typing, not one per letter.
function rememberTyping(key) {
  if (typing !== key) remember();
  typing = key;
  later('typing', 900, () => { typing = null; });
}

function travel(from, to) {
  if (!chat || !from.length) return;
  to.push(snapshot());
  Object.assign(chat, JSON.parse(from.pop()));
  typing = null;
  if (!chat.turns.some(t => t.id === editing)) editing = null;
  drawAll();
  scheduleSave();
}

function change(run) {
  remember();
  typing = null;
  run();
  drawAll();
  scheduleSave();
}

// ---------------------------------------------------------------- turns

function findProblems() {
  const problems = chat.note ? [{ text: chat.note }] : [];
  chat.turns.forEach((turn, i) => {
    const n = i + 1;
    const add = text => problems.push({ id: turn.id, text });
    if (i && chat.turns[i - 1].role === turn.role) add(`Turns ${i} and ${n} have the same speaker. A turn may be missing between them.`);
    if (!turn.content.trim()) add(`Turn ${n} is empty.`);
    let open = null;
    for (const line of turn.content.split('\n')) {
      const match = line.match(FENCE);
      if (!match || (match[1][0] === '`' && match[2].includes('`'))) continue;
      const fence = { chars: match[1], info: match[2].trim() };
      if (!open) open = fence;
      else if (closesFence(fence, open)) open = null;
    }
    if (open) add(`Turn ${n} has a code block that never ends.`);
    if (/\[Image present in original chat/i.test(turn.content)) add(`Turn ${n} had an image that was not copied.`);
  });
  return problems;
}

function drawChecks() {
  const problems = findProblems();
  $('checks').hidden = !problems.length;
  if (!problems.length) return;
  $('checks').replaceChildren(el('strong', { textContent: 'Worth checking' }), el('ul', {},
    ...problems.map(p => el('li', {}, p.id
      ? el('button', { textContent: p.text, onclick: () => document.querySelector(`[data-id="${p.id}"]`).scrollIntoView({ behavior: 'smooth', block: 'center' }) })
      : el('span', {}, `${p.text} `, el('button', { textContent: 'Dismiss', onclick: () => change(() => { chat.note = ''; }) }))))));
}

const TOOLS = [
  ['Bold', area => wrap(area, '**')],
  ['Italic', area => wrap(area, '*')],
  ['Heading', area => prefix(area, () => '## ')],
  ['Bullets', area => prefix(area, () => '- ')],
  ['Numbers', area => prefix(area, i => `${i + 1}. `)],
  ['Quote', area => prefix(area, () => '> ')],
  ['Link', area => insert(area, text => [`[${text || 'link text'}](https://)`, -1])],
  ['Code', area => wrap(area, '`')],
  ['Code block', area => insert(area, text => [`\n\`\`\`\n${text}\n\`\`\`\n`, -5])]
];

function put(area, start, end, text, from, to) {
  area.setRangeText(text, start, end);
  area.setSelectionRange(from, to);
  area.dispatchEvent(new Event('input'));
  area.focus();
}

function wrap(area, mark) {
  const { selectionStart: s, selectionEnd: e, value } = area;
  const n = mark.length;
  const text = value.slice(s, e);
  const isMark = at => value.slice(at, at + n) === mark && (n > 1 || (value[at - 1] !== mark && value[at + 1] !== mark));
  if (s >= n && isMark(s - n) && isMark(e)) return put(area, s - n, e + n, text, s - n, e - n);
  put(area, s, e, mark + text + mark, s + n, e + n);
}

function prefix(area, mark) {
  const { selectionStart, selectionEnd, value } = area;
  const s = value.lastIndexOf('\n', selectionStart - 1) + 1;
  const found = value.indexOf('\n', selectionEnd);
  const e = found < 0 ? value.length : found;
  const lines = value.slice(s, e).split('\n');
  const has = lines.every((line, i) => line.startsWith(mark(i)));
  const text = lines.map((line, i) => (has ? line.slice(mark(i).length) : mark(i) + line)).join('\n');
  put(area, s, e, text, s, s + text.length);
}

function insert(area, make) {
  const { selectionStart: s, selectionEnd: e, value } = area;
  const [text, back] = make(value.slice(s, e));
  const at = s + text.length + back;
  put(area, s, e, text, at, at);
}

function fit(area) {
  const scroll = $('turns').parentElement.scrollTop;
  area.style.height = 'auto';
  area.style.height = `${area.scrollHeight + 2}px`;
  $('turns').parentElement.scrollTop = scroll;
}

function edit(id) {
  editing = id;
  drawTurns();
  document.querySelector('.turn.editing textarea')?.focus({ preventScroll: true });
}

function drawTurn(turn, i) {
  const { turns } = chat;
  const active = turn.id === editing;
  const button = (textContent, onclick, more = {}) => el('button', { textContent, onclick, ...more });
  const head = el('div', { className: 'turn-head' },
    button(`${labelFor(turn.role)} ⇄`, () => change(() => { turn.role = other(turn.role); }),
      { className: 'who', title: `Change the speaker to ${labelFor(other(turn.role))}` }),
    button('Up', () => change(() => { [turns[i - 1], turns[i]] = [turns[i], turns[i - 1]]; }), { disabled: i === 0 }),
    button('Down', () => change(() => { [turns[i + 1], turns[i]] = [turns[i], turns[i + 1]]; }), { disabled: i === turns.length - 1 }),
    button('Join to above', () => change(() => {
      turns[i - 1].content = [turns[i - 1].content, turn.content].filter(Boolean).join('\n\n');
      turns.splice(i, 1);
      if (active) editing = turns[i - 1].id;
    }), { disabled: i === 0 }),
    button('Delete', () => change(() => turns.splice(i, 1))),
    button(active ? 'Done' : 'Edit', () => (active ? edit(null) : edit(turn.id)))
  );
  const card = el('article', { className: `turn ${turn.role}${active ? ' editing' : ''}` }, head);
  card.dataset.id = turn.id;

  if (!active) {
    const body = el('div', { className: 'body', onclick: event => {
      event.preventDefault();
      if (getSelection().isCollapsed) edit(turn.id);
    } });
    if (turn.content.trim()) body.innerHTML = markdownToHtml(turn.content, maths());
    else body.append(el('p', { className: 'empty', textContent: 'Empty turn. Click to write.' }));
    card.append(body);
    return card;
  }

  const area = el('textarea', { value: turn.content, ariaLabel: `Text of turn ${i + 1}`, oninput: () => {
    rememberTyping(turn.id);
    turn.content = area.value;
    fit(area);
    afterTyping();
  } });
  const split = button('Split here', () => {
    const at = area.selectionStart;
    change(() => {
      const next = { id: newId(), role: other(turn.role), content: turn.content.slice(at).trim() };
      turn.content = turn.content.slice(0, at).trim();
      turns.splice(i + 1, 0, next);
      editing = next.id;
    });
    const nextArea = document.querySelector('.turn.editing textarea');
    nextArea.focus();
    nextArea.setSelectionRange(0, 0);
  }, { title: 'Start a new turn at the cursor' });
  const tools = el('div', { className: 'tools' }, ...TOOLS.map(([name, run]) => button(name, () => run(area))), split);
  tools.onmousedown = event => event.preventDefault(); // keep the cursor in the text
  card.append(tools, area);
  return card;
}

function drawTurns() {
  const pane = $('turns').parentElement;
  const scroll = pane.scrollTop;
  $('turns').replaceChildren(...chat.turns.map(drawTurn));
  const area = document.querySelector('.turn.editing textarea');
  if (area) fit(area);
  pane.scrollTop = scroll;
}

function afterTyping() {
  drawUndo();
  later('preview', 200, () => { drawChecks(); drawPreview(); });
  scheduleSave();
}

function drawUndo() {
  $('undo').disabled = !past.length;
  $('redo').disabled = !future.length;
}

function drawAll() {
  if (!chat) return;
  if (document.activeElement !== $('title')) $('title').value = chat.title;
  drawTurns();
  drawChecks();
  drawUndo();
  drawPreview();
}

// ---------------------------------------------------------------- output

const maths = () => settings.maths && showFormula;
const labelled = () => chat.turns.map(t => ({ ...t, label: labelFor(t.role) }));
const fileName = () => (chat.title || 'aichat').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/\.+$/, '') || 'aichat';
// Keep "</style>" in someone's CSS from ending the style block.
const pageCss = () => `${chatCss(settings.theme, coloursFor('chat'))}\n${settings.customCss}`.replace(/<\/(style)/gi, '<\\/$1');
const chatSnippet = () => `<style>\n${pageCss()}\n</style>\n\n${renderChat(labelled(), maths())}`;

function page(body, css = '') {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(chat.title || 'AI Chat')}</title>
  <style>body { margin: 0; }${css}</style>
</head>
<body>
${body}
</body>
</html>
`;
}

// Only the colours someone has changed are stored, under 'chat-dark', 'word-plain' and so on.
const styleKey = view => `${view}-${view === 'word' ? settings.wordStyle : settings.theme}`;
const coloursFor = view => settings.colours[styleKey(view)] || {};

const COLOUR_NAMES = {
  chat: { user: 'User bubble', userText: 'User text', chatbot: 'Chatbot bubble', chatbotText: 'Chatbot text',
    label: 'Names', link: 'Links', window: 'Chat background', page: 'Page background', line: 'Borders' },
  word: { user: 'User name', chatbot: 'Chatbot name', text: 'Text', heading: 'Headings', link: 'Links' }
};

function setColours(changed) {
  const colours = { ...settings.colours, [styleKey(settings.view)]: changed };
  if (!Object.keys(changed).length) delete colours[styleKey(settings.view)];
  settings.colours = colours;
  $('resetColours').disabled = !Object.keys(changed).length;
  // The picker reports every step of a drag.
  later('colours', 200, () => { window.api.setSettings({ colours }); drawPreview(); });
}

function drawColours() {
  const { view } = settings;
  const start = (view === 'word' ? WORD_COLOURS[settings.wordStyle] : CHAT_COLOURS[settings.theme]);
  const now = { ...start, ...coloursFor(view) };
  $('swatches').replaceChildren(...Object.entries(COLOUR_NAMES[view]).map(([key, name]) => el('label', {},
    el('input', { type: 'color', value: now[key], oninput: event => {
      const { [key]: _old, ...rest } = coloursFor(view);
      const { value } = event.target;
      setColours(value === start[key] ? rest : { ...rest, [key]: value });
    } }), name)));
  $('resetColours').disabled = !Object.keys(coloursFor(view)).length;
}

const wordBody = (formula = maths()) => renderWord(labelled(), settings.wordStyle, coloursFor('word'), formula);

function drawPreview() {
  const word = settings.view === 'word';
  $('viewChat').setAttribute('aria-pressed', String(!word));
  $('viewWord').setAttribute('aria-pressed', String(word));
  $('theme').hidden = word;
  $('wordStyle').hidden = !word;
  $('preview').srcdoc = word ? page(wordBody(), wordCss(settings.wordStyle)) : page(chatSnippet());
}

const transcript = () => chat.turns
  .map(t => `# **[${t.role.toUpperCase()}]**\n\n${t.content.trim()}\n`).join('\n');

async function save(kind, make) {
  say('Saving…');
  try {
    const target = await window.api.saveFile({ name: fileName(), kind, content: await make() });
    if (target) say(`Saved ${target}`, true);
    else say('');
  } catch (error) {
    say(`Could not save: ${error.message}`);
  }
}

// ---------------------------------------------------------------- prompts

const currentPrompt = () => settings.prompts.find(p => p.id === settings.prompt)
  || { id: '', name: 'Standard prompt', text: DEFAULT_PROMPT };

function drawPrompts() {
  const current = currentPrompt();
  $('promptPick').replaceChildren(new Option('Standard prompt', ''), ...settings.prompts.map(p => new Option(p.name, p.id)));
  $('promptPick').value = current.id;
  $('promptPick').hidden = !settings.prompts.length;
  $('promptName').value = current.id ? current.name : 'My prompt';
  $('promptText').value = current.text;
  $('savePrompt').hidden = $('deletePrompt').hidden = !current.id;
}

function storePrompt(id) {
  const prompt = { id, name: $('promptName').value.trim() || 'My prompt', text: $('promptText').value };
  const prompts = settings.prompts.some(p => p.id === id)
    ? settings.prompts.map(p => (p.id === id ? prompt : p)) : [...settings.prompts, prompt];
  saveSettings({ prompts, prompt: id });
  drawPrompts();
  say(`Saved "${prompt.name}".`);
}

// ---------------------------------------------------------------- wiring

async function copy(what, done) {
  try {
    await window.api.writeClipboard(what);
    say(done);
  } catch (error) {
    say(`Could not copy: ${error.message}`);
  }
}

const on = (id, run, type = 'click') => $(id).addEventListener(type, run);

on('goStart', () => show('start'));
on('goEdit', () => show('edit'));
on('goSettings', () => show('settings'));
on('openSaved', () => window.api.openSaved());

on('copyPrompt', async () => {
  await copy({ text: $('promptEditor').hidden ? currentPrompt().text : $('promptText').value },
    'Prompt copied. Paste it at the end of your chat.');
});
on('promptPick', () => { saveSettings({ prompt: $('promptPick').value }); drawPrompts(); }, 'change');
on('editPrompt', () => {
  $('promptEditor').hidden = !$('promptEditor').hidden;
  $('editPrompt').textContent = $('promptEditor').hidden ? 'Edit prompt' : 'Close editor';
  drawPrompts();
});
on('savePrompt', () => storePrompt(settings.prompt));
on('saveNewPrompt', () => storePrompt(newId()));
on('deletePrompt', () => {
  saveSettings({ prompts: settings.prompts.filter(p => p.id !== settings.prompt), prompt: '' });
  drawPrompts();
});

async function paste() {
  let text;
  try {
    text = await window.api.readClipboard();
  } catch { // a browser can refuse, or have no way to ask
    $('pasteText').value = '';
    return $('pasteBox').showModal();
  }
  bringIn(text);
}

function bringIn(text) {
  if (text.trim() === currentPrompt().text.trim()) return say('That is still the prompt. Copy the chatbot\'s reply, then paste it here.');
  importText(text);
}
on('pasteReply', paste);
on('pasteAny', paste);
on('pasteBox', () => { if ($('pasteBox').returnValue) bringIn($('pasteText').value); }, 'close');
document.addEventListener('paste', event => {
  if ($('start').hidden || event.target.closest?.('input, textarea')) return;
  event.preventDefault();
  bringIn(event.clipboardData.getData('text/plain'));
});
on('openFile', () => $('fileInput').click());
on('fileInput', () => {
  const [file] = $('fileInput').files;
  if (file) openAny(file);
  $('fileInput').value = ''; // so the same file can be picked again
}, 'change');
on('blank', async () => {
  await saveNow();
  openChat({ id: newId(), title: 'Untitled chat', note: '', updated: Date.now(),
    turns: [{ id: newId(), role: 'user', content: '' }, { id: newId(), role: 'chatbot', content: '' }] });
  edit(chat.turns[0].id);
});
document.addEventListener('dragover', event => event.preventDefault());
document.addEventListener('drop', event => {
  const file = event.dataTransfer.files[0];
  if (!file) return;
  event.preventDefault();
  if (!/\.(txt|md|markdown|zip|json)$/i.test(file.name)) return say('Drop a .txt or .md transcript, or a ChatGPT or Claude export.');
  openAny(file);
});

on('title', () => { rememberTyping('title'); chat.title = $('title').value; afterTyping(); }, 'input');
on('undo', () => travel(past, future));
on('redo', () => travel(future, past));
on('addTurn', () => {
  change(() => {
    const last = chat.turns.at(-1);
    const turn = { id: newId(), role: last ? other(last.role) : 'user', content: '' };
    chat.turns.push(turn);
    editing = turn.id;
  });
  document.querySelector('.turn.editing textarea').focus();
});

on('saveHtml', () => save('html', () => page(chatSnippet())));
// The Word file writer ignores line breaks and runs of spaces in code blocks.
const docxBody = formula => wordBody(formula).replace(/(<pre[^>]*>)([\s\S]*?)(<\/pre>)/g, (_all, start, code, end) =>
  start + code.replace(/\n(<\/code>)$/, '$1').replace(/\n/g, '<br>')
    .replace(/(<[^>]*>)|  /g, (_match, tag) => tag || '\u00a0\u00a0') + end);

// The writer doesn't know formulas either, so marks hold their places until
// the finished file can be given real Word equations.
async function makeWordFile() {
  const equations = [];
  const hold = (tex, display, source) => {
    try {
      return equationMark(equations.push(mathmlToOmml(formulaToMathml(tex, display), display)) - 1);
    } catch {
      return escapeHtml(source);
    }
  };
  const file = await window.api.makeWord({ html: page(docxBody(settings.maths && hold)), title: fileName() });
  return equations.length ? addEquations(file, equations) : file;
}

on('saveDocx', () => save('docx', makeWordFile));
on('saveMd', () => save('md', transcript));
on('copyHtml', async () => {
  await copy({ text: chatSnippet() }, 'HTML copied, ready to paste into a web page.');
});
on('copyWord', async () => {
  // Word can't read formulas from a browser's clipboard, so they go as their LaTeX.
  await copy({ html: wordBody(settings.maths && ((_tex, _display, source) => escapeHtml(source))), text: transcript() }, 'Copied. Paste it into Word.');
});

const restyle = changes => { saveSettings(changes); drawColours(); drawPreview(); };
on('viewChat', () => restyle({ view: 'chat' }));
on('viewWord', () => restyle({ view: 'word' }));
for (const id of ['theme', 'wordStyle']) on(id, () => restyle({ [id]: $(id).value }), 'change');
on('showColours', () => {
  $('colours').hidden = !$('colours').hidden;
  $('showColours').setAttribute('aria-expanded', String(!$('colours').hidden));
});
on('resetColours', () => { setColours({}); drawColours(); });
on('swapPane', () => {
  const preview = $('edit').classList.toggle('previewing');
  $('swapPane').textContent = preview ? 'Show turns' : 'Show preview';
  $('swapPane').setAttribute('aria-pressed', String(preview));
});
for (const id of ['userLabel', 'botLabel', 'customCss']) on(id, () => saveSettings({ [id]: $(id).value }), 'input');
on('maths', () => saveSettings({ maths: $('maths').checked }), 'change');
on('pickFolder', async () => {
  const outputFolder = await window.api.chooseFolder();
  if (outputFolder) { saveSettings({ outputFolder }); $('folder').textContent = outputFolder; }
});

document.addEventListener('keydown', event => {
  if (!(event.ctrlKey || event.metaKey) || $('edit').hidden) return;
  const key = event.key.toLowerCase();
  const area = document.querySelector('.turn.editing textarea');
  const run = {
    z: () => (event.shiftKey ? travel(future, past) : travel(past, future)),
    y: () => travel(future, past),
    s: () => $('saveHtml').click(),
    b: () => area && wrap(area, '**'),
    i: () => area && wrap(area, '*')
  }[key];
  if (!run) return;
  event.preventDefault();
  run();
  if (key === 'z' || key === 'y') document.querySelector('.turn.editing textarea')?.focus({ preventScroll: true });
});

window.addEventListener('beforeunload', () => { saveNow(); });
// Phones often close a page without the event above.
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });

(async () => {
  Object.assign(settings, await window.api.getSettings());
  for (const id of ['theme', 'wordStyle', 'userLabel', 'botLabel', 'customCss']) $(id).value = settings[id];
  $('maths').checked = settings.maths;
  $('folder').textContent = settings.outputFolder || 'Documents';
  drawPrompts();
  drawColours();
  if (isWeb && !await window.api.canKeep()) {
    $('keeping').textContent = 'This browser is not letting the page store anything, so chats are lost when you close it. Save a transcript of any you want to keep.';
  }
  show('start');
})();
