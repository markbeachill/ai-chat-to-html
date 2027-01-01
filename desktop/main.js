const { app, BrowserWindow, ClipboardItem, Menu, clipboard, dialog, ipcMain, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { readExport, toTurns, dateOf } = require('./exports');

// Lets tests use a throwaway profile.
if (process.env.AICHAT_DATA) app.setPath('userData', process.env.AICHAT_DATA);

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const chatsDir = () => path.join(app.getPath('userData'), 'chats');
let win;
let lastSaved = null;
let exported = []; // chats in the export file that is open

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

// Write beside the file, then swap, so a crash can't leave half a file.
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

function chatFile(id) {
  if (!/^[a-z0-9-]{1,64}$/i.test(id)) throw new Error('Bad chat id');
  return path.join(chatsDir(), `${id}.json`);
}

function listChats() {
  if (!fs.existsSync(chatsDir())) return [];
  return fs.readdirSync(chatsDir())
    .filter(name => name.endsWith('.json'))
    .map(name => readJson(path.join(chatsDir(), name), null))
    .filter(Boolean)
    .map(({ id, title, updated, turns }) => ({ id, title, updated, turns: turns.length }))
    .sort((a, b) => b.updated - a.updated);
}

async function readAny(file) {
  if (!/\.(zip|json)$/i.test(file)) {
    return { name: path.parse(file).name, bytes: fs.readFileSync(file) };
  }
  exported = await readExport(file);
  return { chats: exported.map(chat => ({ title: chat.title || chat.name || 'Untitled chat', date: dateOf(chat) })) };
}

async function askWhereToSave(name, filters) {
  const folder = readJson(settingsFile(), {}).outputFolder;
  const base = folder && fs.existsSync(folder) ? folder : app.getPath('documents');
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    defaultPath: path.join(base, name), filters
  });
  return canceled ? null : filePath;
}

const handlers = {
  'settings:get': () => readJson(settingsFile(), {}),
  'settings:set': changes =>
    writeJson(settingsFile(), { ...readJson(settingsFile(), {}), ...changes }),
  'chats:list': listChats,
  'chats:load': id => readJson(chatFile(id), null),
  'chats:save': chat => writeJson(chatFile(chat.id), chat),
  'chats:delete': id => shell.trashItem(chatFile(id)),
  'clip:read': () => clipboard.readText(),
  'clip:write': ({ text, html }) => clipboard.write([
    new ClipboardItem({ 'text/plain': text, ...(html && { 'text/html': html }) })
  ]),
  'file:open': async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      filters: [{ name: 'Transcripts and chat exports', extensions: ['txt', 'md', 'markdown', 'zip', 'json'] }],
      properties: ['openFile']
    });
    return canceled ? null : readAny(filePaths[0]);
  },
  'file:read': file => readAny(file),
  'export:turns': index => toTurns(exported[index]),
  'file:save': async ({ name, kind, content }) => {
    const filters = {
      html: [{ name: 'Web page', extensions: ['html'] }],
      md: [{ name: 'Transcript', extensions: ['md', 'txt'] }],
      docx: [{ name: 'Word document', extensions: ['docx'] }]
    }[kind];
    const target = await askWhereToSave(`${name}.${kind}`, filters);
    if (!target) return null;
    let data = content;
    if (kind === 'docx') {
      const toDocx = require('@turbodocx/html-to-docx');
      data = Buffer.from(await toDocx(content, null, {
        title: name, font: 'Calibri', table: { row: { cantSplit: true } }
      }));
    }
    fs.writeFileSync(target, data);
    lastSaved = target;
    return target;
  },
  'file:openSaved': () => lastSaved && shell.openPath(lastSaved),
  'folder:choose': async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory']
    });
    return canceled ? null : filePaths[0];
  }
};

for (const [name, handler] of Object.entries(handlers)) {
  ipcMain.handle(name, (_event, arg) => handler(arg));
}

function createWindow() {
  const bounds = readJson(settingsFile(), {}).window || { width: 1280, height: 820 };
  win = new BrowserWindow({
    ...bounds,
    minWidth: 860,
    minHeight: 560,
    title: 'AI Chat to HTML',
    backgroundColor: '#f6f5f2',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.on('close', () => handlers['settings:set']({ window: win.getNormalBounds() }));
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(() => {
    // macOS needs a menu for copy and paste to work. Undo is left out because
    // the editor has its own.
    Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([
      { role: 'appMenu' },
      { label: 'Edit', submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
      { role: 'windowMenu' }
    ]) : null);
    createWindow();
    app.on('activate', () => BrowserWindow.getAllWindows().length || createWindow());
  });
  app.on('window-all-closed', () => process.platform === 'darwin' || app.quit());
} else {
  app.quit();
}
