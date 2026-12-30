// Small UI building blocks: icons, messages and dialogs.
export const $ = (id) => document.getElementById(id);

const PATHS = {
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  note: '<path d="M5 4h14v16H5z"/><path d="M8.5 9h7M8.5 12.5h7M8.5 16h4"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m4 18 5-5 4 4 3-3 4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  more: '<path d="M12 5h.01M12 12h.01M12 19h.01"/>',
  back: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  select: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="m8 12 3 3 5-6"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2 6.3"/><path d="M20 4v7h-7"/>',
  lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  key: '<circle cx="8" cy="14" r="4"/><path d="m11 11 9-8M16 6l3 3"/>',
  qr: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 20v-2"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
  move: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 13h6M13 10.500l2.500 2.500-2.500 2.500"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13.500 6.500l4 4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 16.9l-5.3 2.7 1-5.8-4.2-4.1 5.9-.9z"/>',
  sort: '<path d="M7 4v16M4 17l3 3 3-3M14 6h6M14 11h4.5M14 16h3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
};

export function icon(name) {
  const el = document.createElement('span');
  el.className = 'icon';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<svg viewBox="0 0 24 24">${PATHS[name]}</svg>`; // fixed text only
  return el;
}

// Creates an element. Text is set with textContent, so names can never run as code.
export function h(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children.filter(Boolean));
  return el;
}

// Selects match number `n` of `query` in a text box and scrolls it to the middle.
// `n` wraps around. Returns { n, total }, or null when there is no match.
export function jumpTo(box, query, n = 0) {
  const full = box.value;
  const text = full.toLocaleLowerCase(), word = query.toLocaleLowerCase();
  const found = [];
  for (let at = word ? text.indexOf(word) : -1; at >= 0; at = text.indexOf(word, at + word.length)) found.push(at);
  if (!found.length) return null;
  n = ((n % found.length) + found.length) % found.length;
  const at = found[n];
  // Measure the height of the text above the match, using the box itself.
  box.style.cssText = 'flex: none; height: 0; min-height: 0';
  box.value = full.slice(0, at);
  const above = box.scrollHeight;
  box.value = full;
  box.style.cssText = '';
  box.focus({ preventScroll: true });
  box.setSelectionRange(at, at + query.length);
  box.scrollTop = above - box.clientHeight / 2;
  return { n, total: found.length };
}

let toastTimer;
export function toast(text, { error = false, sticky = false } = {}) {
  const el = $('toast');
  clearTimeout(toastTimer);
  $('toastText').textContent = text;
  el.classList.toggle('error', error);
  el.hidden = !text;
  if (text && !sticky) toastTimer = setTimeout(() => (el.hidden = true), error ? 8000 : 3000);
}

export function progress(value) {
  $('progress').hidden = value === null;
  if (value !== null) $('progress').value = value;
}

// Opens a bottom sheet and resolves with the chosen value, or null when closed.
export function sheet(title, options) {
  const dialog = $('sheet');
  return new Promise((resolve) => {
    let chosen = null;
    $('sheetTitle').textContent = title;
    $('sheetList').replaceChildren(...options.map(({ label, value, iconName, danger, depth = 0 }) => {
      const button = h('button', { type: 'button', className: danger ? 'row danger' : 'row' }, icon(iconName), h('span', { textContent: label }));
      button.style.paddingInlineStart = `${0.75 + depth * 1.25}rem`;
      button.onclick = () => { chosen = value; dialog.close(); };
      return button;
    }));
    dialog.onclose = () => resolve(chosen);
    dialog.showModal();
  });
}

// Question box. With `fields` it returns their values, otherwise true. Cancel gives null.
export function ask({ title, text = '', fields = [], confirm = 'تأیید', danger = false }) {
  const dialog = $('ask');
  const form = $('askForm');
  return new Promise((resolve) => {
    $('askTitle').textContent = title;
    $('askText').textContent = text;
    $('askFields').replaceChildren(...fields.map(({ name, label, type = 'text', value = '', minLength }) =>
      h('label', {}, label, h('input', { name, type, value, required: true, ...(minLength && { minLength }), autocomplete: 'off' }))));
    $('askOk').textContent = confirm;
    $('askOk').className = danger ? 'primary danger' : 'primary';
    let result = null;
    form.onsubmit = (event) => {
      event.preventDefault();
      result = fields.length ? Object.fromEntries(new FormData(form)) : true;
      dialog.close();
    };
    $('askCancel').onclick = () => dialog.close();
    dialog.onclose = () => { form.reset(); resolve(result); };
    dialog.showModal();
  });
}
