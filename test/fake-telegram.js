// A small in-memory stand-in for the Bot API, used only by tests.
export function fakeTelegram() {
  const messages = new Map();
  const pins = new Set();
  const files = new Map(); // every upload gets a new file id, as in Telegram
  let nextFile = 1;
  const upload = async (file) => {
    const fileId = `f${nextFile++}`;
    files.set(fileId, new Uint8Array(await file.arrayBuffer()));
    return { name: file.name, fileId, bytes: files.get(fileId) };
  };
  let nextId = 1;
  const reply = (result) => new Response(JSON.stringify({ ok: true, result }));
  const message = (id) => {
    const { fileId, name } = messages.get(id);
    return { message_id: id, document: { file_id: fileId, file_unique_id: `u${fileId}`, file_name: name } };
  };
  const state = {
    messages, pins, broken: null,
    async fetch(url, options) {
      const path = new URL(url).pathname;
      if (path.includes('/file/')) {
        return new Response(files.get(path.split('/').pop()));
      }
      const method = path.split('/').pop();
      if (state.broken === method) throw new TypeError(`network down ${url}`);
      const form = options.body;
      const id = Number(form.get('message_id'));
      if (method === 'getChat') return reply(pins.size ? { pinned_message: message(Math.max(...pins)) } : {});
      if (method === 'sendDocument') {
        messages.set(nextId, await upload(form.get('document')));
        return reply(message(nextId++));
      }
      if (method === 'editMessageMedia') {
        messages.set(id, await upload(form.get('file')));
        return reply(message(id));
      }
      if (method === 'getFile') return reply({ file_path: `documents/${form.get('file_id')}` });
      if (method === 'pinChatMessage') pins.add(id);
      if (method === 'unpinChatMessage') pins.delete(id);
      if (method === 'deleteMessage') { messages.delete(id); pins.delete(id); }
      return reply(true);
    },
  };
  return state;
}
