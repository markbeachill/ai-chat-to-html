// A small made-up export from each service, zipped together.
const JSZip = require('jszip');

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

async function exportZip() {
  const zip = new JSZip();
  zip.file('user.json', '{}');
  zip.file('conversations-000.json', JSON.stringify(gpt));
  zip.file('conversations-001.json', JSON.stringify(claude));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

module.exports = { exportZip };
