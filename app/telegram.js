const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Telegram {
  constructor(token, chatId, base, fetchFn = (...a) => fetch(...a), fileBase = `${base}/file`) {
    Object.assign(this, { token, chatId, base, fileBase, fetch: fetchFn });
  }

  async request(step, url, options) {
    try {
      return await this.fetch(url, options);
    } catch {
      // Never show the original error: it can contain the URL with the token.
      throw new Error(`ارتباط با Telegram برقرار نشد (مرحله: ${step}). اینترنت یا فیلترشکن را بررسی کن.`);
    }
  }

  async call(method, params = {}) {
    const body = new FormData();
    body.set('chat_id', this.chatId);
    for (const [k, v] of Object.entries(params)) Array.isArray(v) ? body.set(k, v[0], v[1]) : body.set(k, v);
    for (let attempt = 0; ; attempt++) {
      const res = await this.request(method, `${this.base}/bot${this.token}/${method}`, { method: 'POST', body });
      const json = await res.json().catch(() => ({}));
      if (json.ok) return json.result;
      const wait = json.parameters?.retry_after; // Telegram asks us to slow down
      if (wait && attempt < 3) { await sleep(wait * 1000); continue; }
      throw new Error(`خطای Telegram در ${method}: ${json.description || res.status}`);
    }
  }

  // Returns the newest pinned message, or null when nothing is pinned.
  async getPinned() {
    return (await this.call('getChat')).pinned_message ?? null;
  }

  async sendDocument(bytes, name) {
    const msg = await this.call('sendDocument', {
      document: [new Blob([bytes]), name],
      disable_content_type_detection: true,
      disable_notification: true,
    });
    // Telegram may file some types as audio, video, animation or sticker.
    const file = msg.document ?? msg.animation ?? msg.audio ?? msg.video ?? msg.sticker;
    return { fileId: file.file_id, messageId: msg.message_id, version: file.file_unique_id };
  }

  // Replaces the file inside an existing message. No new message is posted.
  async replaceDocument(messageId, bytes, name) {
    const msg = await this.call('editMessageMedia', {
      message_id: messageId,
      media: JSON.stringify({ type: 'document', media: 'attach://file', disable_content_type_detection: true }),
      file: [new Blob([bytes]), name],
    });
    return { version: msg.document.file_unique_id };
  }

  async download(fileId) {
    const file = await this.call('getFile', { file_id: fileId });
    const res = await this.request('download', `${this.fileBase}/bot${this.token}/${file.file_path}`);
    if (!res.ok) throw new Error(`دانلود ناموفق بود (${res.status}).`);
    return new Uint8Array(await res.arrayBuffer());
  }

  pin(messageId) { return this.call('pinChatMessage', { message_id: messageId, disable_notification: true }); }
  unpin(messageId) { return this.call('unpinChatMessage', { message_id: messageId }); }
  deleteMessage(messageId) { return this.call('deleteMessage', { message_id: messageId }); }
}
