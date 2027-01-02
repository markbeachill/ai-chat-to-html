// Drives the real app: from source, or the build in dist/ with --packaged.
// On a Linux machine with no screen, run it under xvfb-run.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const JSZip = require('jszip');
const { _electron } = require('playwright-core');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aichat-'));
const shots = process.env.SHOTS;
const root = path.join(__dirname, '..');
const packaged = process.argv.includes('--packaged') && path.join(root, 'dist', {
  win32: 'win-unpacked/AI Chat to HTML.exe',
  darwin: `mac${process.arch === 'arm64' ? '-arm64' : ''}/AI Chat to HTML.app/Contents/MacOS/AI Chat to HTML`,
  linux: 'linux-unpacked/ai-chat-to-html'
}[process.platform]);

const node = (id, parent, role, content, more = {}) =>
  [id, { id, parent, children: [], message: role && { author: { role }, content, recipient: 'all', metadata: {}, ...more } }];
const text = (...parts) => ({ content_type: 'text', parts });
const gpt = [{
  title: 'Gravity', update_time: 1760000000, current_node: 'f',
  mapping: Object.fromEntries([
    node('r', null), node('s', 'r', 'system', text('hidden')),
    node('old', 's', 'user', text('first wording')), node('a', 's', 'user', text('second wording')),
    node('b', 'a', 'assistant', { content_type: 'thoughts', thoughts: [] }),
    node('c', 'b', 'assistant', { content_type: 'code', text: 'search()' }, { recipient: 'web' }),
    node('d', 'c', 'assistant', text('It falls.\uE200cite\uE202turn0\uE201')),
    node('e', 'd', 'user', { content_type: 'multimodal_text', parts: [{ content_type: 'image_asset_pointer' }, 'And this?'] }),
    node('f', 'e', 'assistant', text('An apple.'))
  ])
}];
const claude = [{
  name: 'Poem', updated_at: '2026-01-02T00:00:00Z', chat_messages: [
    { sender: 'human', text: 'Write one', content: [{ type: 'text', text: 'Write one' }], files: [{ file_name: 'a.pdf' }] },
    { sender: 'assistant', text: 'x', content: [{ type: 'thinking', thinking: 'hmm' }, { type: 'text', text: 'Roses' }] }
  ]
}];

(async () => {
  const launch = () => _electron.launch({
    args: [...(packaged ? [] : [root]), ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    executablePath: packaged || require('electron'),
    env: { ...process.env, AICHAT_DATA: path.join(tmp, 'data') }
  });
  let app = await launch();
  let page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(15000);
  const shot = async name => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });
  const click = (name, scope = page) => scope.getByRole('button', { name, exact: true }).click();
  const clip = value => app.evaluate(({ clipboard }, v) => clipboard.writeText(v), value);
  const saveAs = name => app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, path.join(tmp, name));
  const open = name => app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, path.join(tmp, name));
  const turns = () => page.evaluate(() => (chat ? chat.turns.map(t => [t.role, t.content]) : []));
  // Opening a chat takes a moment, so wait for its turns rather than reading them at once.
  const opened = async expected => {
    for (let i = 0; i < 50; i += 1) {
      if (JSON.stringify(await turns()) === JSON.stringify(expected)) return;
      await page.waitForTimeout(200);
    }
    assert.deepEqual(await turns(), expected);
  };

  const ready = () => page.locator('#goStart[aria-current]').waitFor(); // set once the settings have loaded
  await ready();

  // Collector: copy the prompt, keep an edited one, paste the reply back.
  await click('Copy collector prompt');
  await page.getByText('Prompt copied').waitFor();
  assert.match(await app.evaluate(({ clipboard }) => clipboard.readText()), /^The conversation is now finished/);
  await click('Edit prompt');
  await page.fill('#promptText', 'Short prompt');
  await page.fill('#promptName', 'Short');
  await click('Save as new');
  await shot('start');
  await clip('Some of it is missing.\n# **[USER]**\nHi <b>x</b>\n# **[CHATBOT]**\nOne\n\nTwo\n# **[CHATBOT]**\n```py\ndef f():\n    return 1\n```\n\n| A | B |\n| - | - |\n| 1 | 2 |');
  await click('Paste the reply');
  await page.getByText('Worth checking').waitFor();
  assert.equal((await turns()).length, 3);
  assert.equal(await page.inputValue('#title'), 'Hi <b>x</b>');
  assert.match(await page.innerText('#checks'), /Some of it is missing[\s\S]*Turns 2 and 3 have the same speaker/);

  // Editor: format, split, undo, swap, move, join, delete.
  await page.locator('.body').nth(1).click();
  const area = page.locator('.turn.editing textarea');
  await area.evaluate(a => a.setSelectionRange(0, 3));
  await click('Bold');
  assert.equal((await turns())[1][1], '**One**\n\nTwo');
  await click('Bold');
  assert.equal((await turns())[1][1], 'One\n\nTwo');
  await area.evaluate(a => a.setSelectionRange(5, 5));
  await click('Split here');
  assert.deepEqual((await turns()).slice(1, 3), [['chatbot', 'One'], ['user', 'Two']]);
  await shot('edit');
  await area.pressSequentially('!!');
  assert.equal((await turns())[2][1], '!!Two');
  await page.keyboard.press('Control+z');
  assert.equal((await turns())[2][1], 'Two');
  await page.keyboard.press('Control+z');
  assert.equal((await turns())[1][1], 'One\n\nTwo');
  await page.keyboard.press('Control+y');
  const card = n => page.locator('.turn').nth(n);
  await click('User ⇄', card(2));
  await click('Join to above', card(2));
  assert.equal((await turns())[1][1], 'One\n\nTwo');
  await click('Up', card(1));
  assert.equal((await turns())[0][0], 'chatbot');
  await click('Undo');
  await click('Delete', card(1));
  assert.equal((await turns()).length, 2);

  // Settings reach the output.
  await click('Settings');
  await page.fill('#userLabel', 'Mark <3');
  await page.fill('#customCss', '.mine { color: red }');
  await shot('settings');
  await click('Edit chat');
  await page.selectOption('#theme', 'dark');
  await page.fill('#title', 'My: chat?');

  await saveAs('o.html');
  await click('Save web page');
  await page.getByText('o.html').waitFor();
  const html = fs.readFileSync(path.join(tmp, 'o.html'), 'utf8');
  for (const part of ['Mark &lt;3', '.mine { color: red }', '#111827', 'def f():\n    return 1\n', '&lt;b&gt;x']) {
    assert(html.includes(part), part);
  }
  await saveAs('o.docx');
  await click('Save Word file');
  await page.getByText('o.docx').waitFor();
  const docx = await JSZip.loadAsync(fs.readFileSync(path.join(tmp, 'o.docx')));
  assert.match(await docx.file('word/document.xml').async('string'), /def f\(\):(?:(?!return).)*<w:br(?:(?!return).)*\u00a0{4}return 1/s);
  await click('Copy for Word');
  await page.getByText('Paste it into Word').waitFor();
  assert.match(await app.evaluate(({ clipboard }) => clipboard.read()
    .then(items => items[0].getType('text/html')).then(blob => blob.text())), /word-transcript/);

  // Everything is still there after a restart.
  const before = await turns();
  await app.close();
  app = await launch();
  page = await app.firstWindow();
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(15000);
  await ready();
  assert.equal(await page.inputValue('#theme'), 'dark');
  assert.equal(await page.locator('#promptPick option:checked').textContent(), 'Short');
  await page.getByRole('button', { name: /^My: chat\?/ }).click();
  await opened(before);

  // Without the collector: plain text, a copied ChatGPT page, a file.
  await click('Start');
  await clip('just some words');
  await click('Paste any text');
  await opened([['user', 'just some words']]);
  await click('Start');
  await clip('You said:\nhi\nChatGPT said:\nhello');
  await click('Paste any text');
  await opened([['user', 'hi'], ['chatbot', 'hello']]);
  fs.writeFileSync(path.join(tmp, 'café.txt'), Buffer.from('\uFEFF[USER]\ncafé', 'utf16le'));
  await open('café.txt');
  await click('Start');
  await click('Open a file');
  await opened([['user', 'café']]);

  // Exports, zipped as they arrive.
  const zip = new JSZip();
  zip.file('user.json', '{}');
  zip.file('conversations-000.json', JSON.stringify(gpt));
  zip.file('conversations-001.json', JSON.stringify(claude));
  fs.writeFileSync(path.join(tmp, 'export.zip'), await zip.generateAsync({ type: 'nodebuffer' }));
  const pick = async (title, expected) => {
    await click('Start');
    await open('export.zip');
    await click('Open a file');
    await page.getByText('2 chats').waitFor();
    await shot('pick');
    await page.fill('#search', title.slice(0, 3));
    await page.getByRole('button', { name: new RegExp(`^${title}`) }).click();
    await opened(expected);
  };
  await pick('Gravity', [['user', 'second wording'], ['chatbot', 'It falls.'],
    ['user', '[Image present in original chat — not included]\n\nAnd this?'], ['chatbot', 'An apple.']]);
  await pick('Poem',
    [['user', 'Write one\n\n[File in original chat, not included: a.pdf]'], ['chatbot', 'Roses']]);
  fs.writeFileSync(path.join(tmp, 'bad.json'), '{}');
  await click('Start');
  await open('bad.json');
  await click('Open a file');
  await page.getByText('No ChatGPT or Claude chats were found').waitFor();

  await app.close();
  assert.deepEqual(errors, []);
  if (shots) fs.copyFileSync(path.join(tmp, 'o.docx'), path.join(shots, 'o.docx'));
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('App test passed.');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
