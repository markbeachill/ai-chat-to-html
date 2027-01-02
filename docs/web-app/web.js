// What the desktop app's preload.js does, done by a browser instead. In the
// desktop app window.api is already there and this file does nothing.
// Settings are in localStorage and chats in IndexedDB, both on this device.
const isWeb = !window.api;

if (isWeb) (() => {
  document.documentElement.classList.add('web');

  const KEY = 'ai-chat-to-html-settings';
  let held = {}; // used if the browser won't store anything
  const readSettings = () => {
    try { return JSON.parse(localStorage.getItem(KEY)) || held; } catch { return held; }
  };

  const unsaved = new Map();
  let opening;
  const database = () => {
    opening ||= new Promise(resolve => {
      try {
        const request = indexedDB.open('ai-chat-to-html', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('chats', { keyPath: 'id' });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
    return opening;
  };
  const inChats = async (mode, run) => {
    const db = await database();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('chats', mode);
      const request = run(transaction.objectStore('chats'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error || new Error('the browser refused.'));
    });
  };

  function download(blob, name) {
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }

  // The Word library is large, so it is only fetched when it is first needed.
  let wordLibrary;
  const loadWordLibrary = () => {
    wordLibrary ||= new Promise((resolve, reject) => {
      document.head.append(Object.assign(document.createElement('script'), {
        src: '../lib/html-to-docx.js',
        onload: () => resolve(window.HTMLToDOCX),
        onerror: () => { wordLibrary = null; reject(new Error('the Word file maker did not load. Check your connection.')); }
      }));
    });
    return wordLibrary;
  };

  const TYPES = { html: 'text/html', md: 'text/markdown' };

  window.api = {
    getSettings: async () => readSettings(),
    setSettings: async changes => {
      held = { ...readSettings(), ...changes };
      try { localStorage.setItem(KEY, JSON.stringify(held)); } catch { /* kept until the page closes */ }
    },
    canKeep: async () => Boolean(await database()),
    listChats: async () => {
      const chats = await database() ? await inChats('readonly', store => store.getAll()) : [...unsaved.values()];
      return chats.map(({ id, title, updated, turns }) => ({ id, title, updated, turns: turns.length }))
        .sort((a, b) => b.updated - a.updated);
    },
    loadChat: async id => (await database() ? inChats('readonly', store => store.get(id)) : unsaved.get(id)),
    saveChat: async chat => {
      if (!await database()) return void unsaved.set(chat.id, structuredClone(chat));
      await inChats('readwrite', store => store.put(chat));
      navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear it to save space
    },
    deleteChat: async id => (await database() ? inChats('readwrite', store => store.delete(id)) : unsaved.delete(id)),
    readClipboard: () => navigator.clipboard.readText(),
    writeClipboard: ({ text, html }) => (html
      ? navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' })
      })])
      : navigator.clipboard.writeText(text)),
    saveFile: async ({ name, kind, content }) => {
      let blob;
      if (kind === 'docx') {
        const toDocx = await loadWordLibrary();
        blob = new Blob([await toDocx(content, null, {
          title: name, font: 'Calibri', table: { row: { cantSplit: true } }
        })],
          { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
      } else {
        blob = new Blob([content], { type: `${TYPES[kind]};charset=utf-8` });
      }
      download(blob, `${name}.${kind}`);
      return `${name}.${kind} to your downloads`;
    }
  };
})();
