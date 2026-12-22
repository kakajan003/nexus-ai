export const $ = (id) => document.getElementById(id);

/** Touches the page only when something changed, so a tap never lands on a replaced button. */
const cache = new WeakMap();
export function put(node, key, value, apply) {
  let seen = cache.get(node);
  if (!seen) cache.set(node, seen = {});
  if (seen[key] === value) return;
  seen[key] = value;
  apply(value);
}
export const text = (node, value) => put(node, "text", value, (v) => { node.textContent = v; });
/** Only for markup made of numbers and our own words. Text from outside goes through `text`. */
export const html = (node, value) => put(node, "html", value, (v) => { node.innerHTML = v; });
export const tone = (node, value) => put(node, "class", value, (v) => { node.className = v; });
export const show = (node, value) => put(node, "shown", value, (v) => { node.hidden = !v; });

export function el(tag, className = "", content = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content) node.textContent = content;
  return node;
}

const COLOURS = { LONG: "var(--up)", SHORT: "var(--dn)" };
export const colour = (word) => COLOURS[word] ?? "var(--mut)";

/** A row of buttons of which one is pressed. */
export function segment(id, options, current, choose) {
  const box = $(id);
  const mark = () => { for (const b of box.children) b.setAttribute("aria-pressed", b.dataset.v === String(current())); };
  box.replaceChildren(...options.map(([value, label]) => {
    const b = el("button", "", label);
    b.type = "button";
    b.dataset.v = value;
    b.addEventListener("click", () => { choose(value); mark(); });
    return b;
  }));
  mark();
}
