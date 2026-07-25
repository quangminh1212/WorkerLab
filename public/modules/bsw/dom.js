/** BSW — DOM helpers (MCAL/driver equivalent). */
export const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

export const svgEl = (tag, attrs = {}) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v != null) node.setAttribute(k, String(v));
  }
  return node;
};

export const setText = (node, text) => {
  const next = text == null ? '' : String(text);
  if (node && node.textContent !== next) node.textContent = next;
};

export const setClass = (node, className) => {
  if (node && node.className !== className) node.className = className;
};

export const qs = (sel, root = document) => root.querySelector(sel);
export const qsa = (sel, root = document) => [...root.querySelectorAll(sel)];
