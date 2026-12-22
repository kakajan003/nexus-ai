// Pieces that trend/ and dusus/ draw with.
import { el } from "../../js/dom.js";

/** Redraws a node only when what it says has changed. */
export function draw(node, content, build) {
  const key = JSON.stringify(content);
  if (node.dataset.key === key) return;
  node.dataset.key = key;
  node.replaceChildren(...build(content));
}
export const pairs = (rows) => rows.map(([name, value]) => { const box = el("div"); box.append(el("dt", "", name), el("dd", "", value)); return box; });
export function cell(main, className = "", ...small) {
  const td = el("td");
  td.append(el("span", className, main), ...small.map((s) => el("small", "", s)));
  return td;
}
export function table(head, rows) {
  const node = el("table"), row = (cells) => { const tr = el("tr"); tr.append(...cells); return tr; };
  node.append(row(head.map((h) => el("th", "", h))), ...rows.map(row));
  return node;
}
