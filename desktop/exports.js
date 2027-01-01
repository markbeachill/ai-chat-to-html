// Reads the data exports ChatGPT and Claude let you download: a .zip, or a
// conversations .json taken out of one.
const fs = require('fs');
const path = require('path');
const yauzl = require('yauzl');

const IMAGE = '[Image present in original chat — not included]';
const IS_CHATS = /(^|\/)conversations(-\d+)?\.json$/i;

function readZip(file) {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true }, (error, zip) => {
      if (error) return reject(error);
      const found = [];
      zip.on('error', reject);
      zip.on('end', () => resolve(found));
      zip.on('entry', entry => {
        if (!IS_CHATS.test(entry.fileName)) return zip.readEntry();
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError) return reject(streamError);
          const chunks = [];
          stream.on('data', chunk => chunks.push(chunk));
          stream.on('error', reject);
          stream.on('end', () => {
            found.push(Buffer.concat(chunks).toString('utf8'));
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}

// Editing a message or asking again leaves branches behind. Follow the one
// that was on screen last, from its final message back to the start.
function activeBranch(mapping, leaf) {
  const nodes = [];
  const seen = new Set();
  let id = leaf;
  while (id && mapping[id] && !seen.has(id)) {
    seen.add(id);
    nodes.push(mapping[id]);
    id = mapping[id].parent;
  }
  return nodes.reverse();
}

function newestLeaf(mapping) {
  return Object.entries(mapping)
    .filter(([, node]) => !node.children?.length)
    .sort(([, a], [, b]) => (b.message?.create_time || 0) - (a.message?.create_time || 0))[0]?.[0];
}

function chatGptTurns(chat) {
  return activeBranch(chat.mapping, chat.current_node || newestLeaf(chat.mapping)).map(({ message }) => {
    const role = { user: 'user', assistant: 'chatbot' }[message?.author?.role];
    const { content_type: type, parts } = message?.content || {};
    if (!role || !['text', 'multimodal_text'].includes(type)) return null;
    if (message.metadata?.is_visually_hidden_from_conversation) return null;
    if (message.recipient && message.recipient !== 'all') return null; // sent to a tool
    const text = (parts || []).map(part => {
      if (typeof part === 'string') return part;
      if (part?.content_type === 'image_asset_pointer') return IMAGE;
      return typeof part?.text === 'string' ? part.text : '';
    }).filter(Boolean).join('\n\n');
    // Citations are wrapped in private-use characters that only ChatGPT shows.
    return { role, content: text.replace(/\uE200[^\uE201]*\uE201/g, '').replace(/【\d+[^】]*†[^】]*】/g, '') };
  });
}

function claudeTurns(chat) {
  let messages = chat.chat_messages;
  if (messages.length && messages.every(m => m.uuid && m.parent_message_uuid)) {
    const mapping = Object.fromEntries(messages.map(m => [m.uuid, { parent: m.parent_message_uuid, m }]));
    const leaf = mapping[chat.current_leaf_message_uuid] ? chat.current_leaf_message_uuid : messages.at(-1).uuid;
    messages = activeBranch(mapping, leaf).map(node => node.m);
  }
  return messages.map(message => {
    const role = { human: 'user', assistant: 'chatbot' }[message.sender];
    if (!role) return null;
    const blocks = (message.content || []).filter(block => block.type === 'text').map(block => block.text);
    const text = blocks.length ? blocks.join('\n\n') : (message.content?.length ? '' : message.text || '');
    const files = [...(message.attachments || []), ...(message.files || [])]
      .map(file => `[File in original chat, not included: ${file.file_name || 'unnamed'}]`);
    return { role, content: [text, ...files].filter(Boolean).join('\n\n') };
  });
}

// One reply can be stored as several messages, with tool calls between them.
function tidy(turns) {
  const out = [];
  for (const turn of turns) {
    if (!turn?.content.trim()) continue;
    const last = out.at(-1);
    if (last?.role === turn.role && turn.role === 'chatbot') last.content += `\n\n${turn.content.trim()}`;
    else out.push({ role: turn.role, content: turn.content.trim() });
  }
  return out;
}

function toTurns(chat) {
  return tidy(chat.mapping ? chatGptTurns(chat) : claudeTurns(chat));
}

function dateOf(chat) {
  const when = chat.update_time || chat.create_time || chat.updated_at || chat.created_at;
  return (typeof when === 'number' ? when * 1000 : Date.parse(when)) || 0;
}

async function readExport(file) {
  const texts = path.extname(file).toLowerCase() === '.zip'
    ? await readZip(file) : [fs.readFileSync(file, 'utf8')];
  const chats = texts.flatMap(text => JSON.parse(text.replace(/^\uFEFF/, '')))
    .filter(chat => chat && (chat.mapping || Array.isArray(chat.chat_messages)))
    .sort((a, b) => dateOf(b) - dateOf(a));
  if (!chats.length) throw new Error('No ChatGPT or Claude chats were found in that file.');
  return chats;
}

module.exports = { readExport, toTurns, dateOf };
