// Drives the web app in a real browser, served as the website serves it.
// Needs Chrome, or CHROME set to the path of a Chromium.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const JSZip = require('jszip');
const { chromium, devices } = require('playwright-core');
const { exportZip } = require('./fixtures');

const docs = path.join(__dirname, '../../docs');
const shots = process.env.SHOTS;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((request, response) => {
  let file = path.join(docs, decodeURIComponent(request.url.split('?')[0]));
  if (file.endsWith(path.sep)) file += 'index.html';
  fs.readFile(file, (error, data) => {
    response.writeHead(error ? 404 : 200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
    response.end(data);
  });
});

(async () => {
  await new Promise(resolve => server.listen(0, resolve));
  const site = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: site });
  const errors = [];
  const watch = page => {
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => message.type() === 'error' && errors.push(message.text()));
    return page;
  };
  const page = watch(await context.newPage());
  const click = name => page.getByRole('button', { name, exact: true }).click();
  const turns = () => page.evaluate(() => chat.turns.map(t => [t.role, t.content]));
  const shot = async (name, from = page) => {
    if (!shots) return;
    await from.waitForTimeout(600); // let the preview finish drawing
    await from.screenshot({ path: path.join(shots, `web-${name}.png`) });
  };
  const download = async name => {
    const [file] = await Promise.all([page.waitForEvent('download'), click(name)]);
    return { name: file.suggestedFilename(), data: fs.readFileSync(await file.path()) };
  };

  // The old converter's address leads here.
  await page.goto(`${site}/online-converter.html`);
  await page.waitForURL(`${site}/web-app/`);

  await click('Copy collector prompt');
  await page.getByText('Prompt copied').waitFor();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^The conversation is now finished/);
  await shot('start');
  const reply = fs.readFileSync(path.join(docs, 'example/aichat.txt'), 'utf8');
  await page.evaluate(text => navigator.clipboard.writeText(text), reply);
  await click('Paste the reply');
  await page.locator('.turn').nth(3).waitFor();
  await shot('editor');

  // Colours: each style has its own, and they reach what is saved.
  await click('Colours');
  await page.getByLabel('User bubble').fill('#0b6e4f');
  await page.getByLabel('User text').fill('#ffffff');
  await page.frameLocator('#preview').locator('.ai-chat-user .ai-chat-bubble').first().waitFor();
  await page.waitForFunction(() => document.querySelector('#preview').srcdoc.includes('#0b6e4f'));
  await shot('colours');
  await page.selectOption('#theme', 'dark');
  assert.equal(await page.getByLabel('User bubble').inputValue(), '#1d4ed8');
  await page.selectOption('#theme', 'default');
  const html = await download('Save web page');
  assert.equal(html.name, 'Tell me about gravity.html');
  assert.match(html.data.toString(), /background: #0b6e4f;\s+color: #ffffff/);
  assert.match(html.data.toString(), /planet’s center/);
  assert.match(html.data.toString(), /<math [^>]*display="block">.*<mfrac>/);

  await page.locator('#viewWord').click();
  await page.getByLabel('User name').fill('#aa0044');
  const docx = await download('Save Word file');
  assert.equal(docx.name, 'Tell me about gravity.docx');
  const xml = await (await JSZip.loadAsync(docx.data)).file('word/document.xml').async('string');
  assert.match(xml, /w:color w:val="aa0044"/i);
  assert.match(xml, /&lt;!DOCTYPE html&gt;/);
  assert.match(xml, /<m:oMathPara[ >].*<m:f>/s);
  if (shots) fs.writeFileSync(path.join(shots, 'web.docx'), docx.data);
  await click('Copy for Word');
  await page.getByText('Paste it into Word').waitFor();
  await click('Reset colours');
  assert.equal(await page.getByLabel('User name').inputValue(), '#1a4f8b');
  await page.locator('#viewChat').click();

  // An edit made just before the page reloads is kept, and so are the colours.
  await page.fill('#title', 'Kept chat');
  const before = await turns();
  await page.reload();
  await page.getByRole('button', { name: /^Kept chat/ }).click();
  await page.locator('.turn').nth(3).waitFor();
  assert.deepEqual(await turns(), before);
  assert.equal(await page.locator('#swatches input').first().inputValue(), '#0b6e4f');

  // Pasting with the keyboard, and the box shown when the browser won't read the clipboard.
  await click('Start');
  await page.evaluate(() => navigator.clipboard.writeText('You said:\nhi\nChatGPT said:\nhello'));
  await page.keyboard.press('Control+v');
  await page.waitForFunction(() => chat.turns.length === 2 && chat.turns[1].content === 'hello');
  await click('Start');
  await page.evaluate(() => { navigator.clipboard.readText = () => Promise.reject(new Error('no')); });
  await click('Paste any text');
  await page.fill('#pasteText', '[USER]\nby hand');
  await click('Use this text');
  await page.waitForFunction(() => chat.turns[0].content === 'by hand');

  // Money is not maths, formulas are, and Settings can turn them off.
  await click('Start');
  await page.evaluate(() => importText('[USER]\n$5 and $10, \\(a_1\\) and $b$, not $\\bad{$\n\n\\[\n= c\n\\]'));
  const body = page.locator('.turn .body');
  assert.equal(await body.locator('math').count(), 3);
  assert.match(await body.innerText(), /\$5 and \$10, [^]*not \$\\bad\{\$/);
  await page.evaluate(() => importText('[USER]\n| A |\n| - |\n| $x$ |\n\n$\\sin x$ $\\begin{matrix} a & b \\\\ c \\\\ {} & d \\end{matrix}$'));
  await page.waitForFunction(() => chat.turns[0].content.startsWith('| A'));
  const small = await download('Save Word file');
  const smallXml = await (await JSZip.loadAsync(small.data)).file('word/document.xml').async('string');
  assert.match(smallXml, /<\/m:oMath><w:r>(?:(?!<w:p>).)*?<w:t[^>]*> </s); // so Word leaves it where it is
  assert.match(smallXml, />sin<(?:(?!<m:t).)*<m:t[^>]*>\u2009</s);
  assert.match(smallXml, /<m:e><m:r><m:t>\u200B</); // or Word draws a box in the empty cell
  assert.doesNotMatch(smallXml, /<m:e(\/>|><\/m:e>)/);
  await page.evaluate(() => importText('[USER]\n$a$ $b$ $c$'));
  await page.waitForFunction(() => chat.turns[0].content.startsWith('$a'));
  await click('Settings');
  await page.getByLabel('Show maths').uncheck();
  await click('Edit chat');
  assert.equal(await body.locator('math').count(), 0);
  await click('Settings');
  await page.getByLabel('Show maths').check();

  // An export.
  await click('Start');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), click('Open a file')]);
  await chooser.setFiles({ name: 'export.zip', mimeType: 'application/zip', buffer: await exportZip() });
  await page.getByText('2 chats').waitFor();
  await page.getByRole('button', { name: /^Gravity/ }).click();
  assert.deepEqual(await turns(), [['user', 'second wording'], ['chatbot', 'It falls.'],
    ['user', '[Image present in original chat — not included]\n\nAnd this?'], ['chatbot', 'An apple.']]);

  // Deleting asks first.
  await click('Start');
  page.once('dialog', dialog => dialog.accept());
  await click('Delete Kept chat');
  await page.getByText('Chat deleted.').waitFor();
  assert.equal(await page.getByRole('button', { name: /^Kept chat/ }).count(), 0);

  // A phone shows one pane at a time, with nothing off the side.
  const phone = watch(await browser.newPage(devices['iPhone 13']));
  await phone.goto(`${site}/web-app/`);
  await shot('phone-start', phone);
  await phone.setInputFiles('#fileInput', path.join(docs, 'example/aichat.txt'));
  await phone.locator('.turn').nth(3).waitFor();
  await shot('phone-turns', phone);
  assert(!await phone.locator('#preview').isVisible());
  await phone.getByRole('button', { name: 'Show preview' }).click();
  assert(await phone.locator('#preview').isVisible());
  await shot('phone-preview', phone);
  assert(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  // Every link between the website's own pages goes somewhere.
  for (const name of fs.readdirSync(docs).filter(file => file.endsWith('.html'))) {
    const text = fs.readFileSync(path.join(docs, name), 'utf8').replace(/<pre[\s\S]*?<\/pre>/g, '');
    for (const [, link] of text.matchAll(/(?:href|src)="(?!https?:|#|mailto:)([^"#]+)/g)) {
      assert(fs.existsSync(path.join(docs, link)), `${name} links to ${link}, which is missing`);
    }
  }

  await browser.close();
  server.close();
  assert.deepEqual(errors, []);
  console.log('Web app test passed.');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
