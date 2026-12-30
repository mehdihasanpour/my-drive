// Telegram server address. Fixed on purpose: a changeable value could leak the bot token.
export const API_BASE = 'https://api.telegram.org';

// Telegram does not let a web page read downloaded files, so the local server
// (serve.mjs) or the Android app fetches them for the page.
export const FILE_BASE = `${globalThis.location?.origin}/tg-file`;
