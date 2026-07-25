/** BSW — localStorage facade. */
export function load(key, fallback = null) {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : v;
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    /* ignore */
  }
}

export function loadNumber(key, allowed, fallback) {
  const n = Number(load(key, ''));
  return allowed.has(n) ? n : fallback;
}

export function loadChoice(key, allowed, fallback) {
  const v = load(key, fallback);
  return allowed.has(v) ? v : fallback;
}
