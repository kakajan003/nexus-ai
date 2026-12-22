import { el } from "../../js/dom.js";

/** Name and value pairs. Nothing is touched when nothing changed. */
export function pairs(node, rows) {
  const key = JSON.stringify(rows);
  if (node.dataset.key === key) return;
  node.dataset.key = key;
  node.replaceChildren(...rows.map(([name, value]) => { const box = el("div"); box.append(el("dt", "", name), el("dd", "", value)); return box; }));
}

/** A row is a list of texts or ready cells. */
export function table(head, rows) {
  const node = el("table"), line = (cells, tag) => { const tr = el("tr"); tr.append(...cells.map((c) => (typeof c === "string" ? el(tag, "", c) : c))); return tr; };
  node.append(line(head, "th"), ...rows.map((r) => line(r, "td")));
  return node;
}

export function cell(main, className = "", ...small) {
  const td = el("td");
  td.append(el("span", className, main), ...small.map((s) => el("small", "", s)));
  return td;
}
