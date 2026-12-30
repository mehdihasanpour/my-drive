// Sort choices for the list. Folders have no size, so they stay in name order there.
const byName = (a, b) => a.name.localeCompare(b.name, 'fa');
const bytes = (i) => i.size ?? i.body?.length ?? 0;

export const SORTS = {
  newest: { label: 'تازه‌ترین', compare: (a, b) => b.updatedAt - a.updatedAt },
  oldest: { label: 'قدیمی‌ترین', compare: (a, b) => a.updatedAt - b.updatedAt },
  largest: { label: 'بزرگ‌ترین', compare: (a, b) => bytes(b) - bytes(a) || byName(a, b) },
  smallest: { label: 'کوچک‌ترین', compare: (a, b) => bytes(a) - bytes(b) || byName(a, b) },
  name: { label: 'نام', compare: byName },
};

const KEY = 'ganje-sort';
export const currentSort = () => (SORTS[localStorage.getItem(KEY)] ? localStorage.getItem(KEY) : 'newest');
export const setSort = (value) => localStorage.setItem(KEY, value);
