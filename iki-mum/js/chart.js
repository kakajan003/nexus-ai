import { hhmm, num } from "../../js/format.js";
import { RULE, heikinAshi, isPivotHigh, isPivotLow } from "./rule.js";

const RIGHT = 58, TOP = 14, AXIS = 24, LINE_BARS = 30, LABELS = 118;
const UP = "#22c985", DOWN = "#ef6868", GRID = "#23262c", PIVOT = "#e8965a";
const LINES = [["entry", "GİRİŞ", "#1b8f62"], ["level", "KIRILIM", "#3f7fe0"], ["target", "HEDEF", "#8a63e8"]];

/** The last candles with the pivots of the rule and the lines of the waiting order, the open or the last trade. Only numbers and our own words go into the markup. */
export function drawChart(svg, { bars, forming, ashi, trade, open }) {
  const W = svg.clientWidth, H = svg.clientHeight;
  if (!W || !bars.length) return;
  const all = forming ? [...bars, { ...forming, ha: heikinAshi(forming, bars.at(-1).ha) }] : bars;
  const last = all.at(-1).t, drawn = trade && (open || last - trade.time <= LINE_BARS * RULE.barMs);
  // The labels stand to the right of the candles, where the lines run on into the future.
  const plot = W - RIGHT, room = drawn ? plot - LABELS : plot, n = Math.min(all.length, Math.max(20, Math.floor(room / 7)));
  const first = all.length - n, list = all.slice(first), shape = (b) => (ashi ? b.ha : b), bw = room / n, price = list.at(-1).c;
  const from = drawn ? Math.max(0, list.findIndex((b) => b.t >= trade.time)) : 0;
  let lines = drawn ? LINES.filter(([key]) => key !== "level" || Math.abs(trade.level / trade.entry - 1) > 1e-4).map(([key, name, colour]) => ({ name, colour, value: trade[key] })) : [];
  let lo = Math.min(...list.map((b) => shape(b).l), price), hi = Math.max(...list.map((b) => shape(b).h), price);
  const span = hi - lo || 1;
  // A line far away would squeeze the candles flat.
  lines = lines.filter(({ value }) => value > lo - span && value < hi + span);
  lo = Math.min(lo, ...lines.map((l) => l.value));
  hi = Math.max(hi, ...lines.map((l) => l.value));
  const pad = (hi - lo) * 0.07;
  lo -= pad; hi += pad;
  const y = (v) => TOP + (hi - v) / (hi - lo) * (H - TOP - AXIS), x = (i) => (i + 0.5) * bw, py = y(price);
  let o = "";
  for (let k = 0; k < 5; k++) {
    const v = hi - (hi - lo) * (k + 0.5) / 5, Y = y(v);
    o += `<path d="M0 ${Y}H${plot}" stroke="${GRID}"/>${Math.abs(Y - py) > 16 ? `<text x="${W}" y="${Y + 4}" text-anchor="end">${num(v, 1)}</text>` : ""}`;
  }
  const every = Math.ceil(84 / bw);
  list.forEach((b, i) => {
    const s = shape(b), up = s.c >= s.o, colour = up ? UP : DOWN, X = x(i), w = Math.max(2, Math.min(bw - 2, 12)), top = y(Math.max(s.o, s.c));
    o += `<path d="M${X} ${y(s.h)}V${y(s.l)}" stroke="${colour}"/><rect x="${X - w / 2}" y="${top}" width="${w}" height="${Math.max(1.5, y(Math.min(s.o, s.c)) - top)}" rx="1" fill="${up ? "#191b20" : colour}" stroke="${colour}"/>`;
    if (isPivotHigh(all, first + i)) o += `<path class="pivot" d="M${X} ${y(s.h) - 4}l-4 -7h8z" fill="${PIVOT}"/>`;
    if (isPivotLow(all, first + i)) o += `<path class="pivot" d="M${X} ${y(s.l) + 4}l-4 7h8z" fill="${PIVOT}"/>`;
    if (i % every === 0 && X > 16 && X < room) o += `<text x="${X}" y="${H - 5}" text-anchor="middle">${hhmm(b.t)}</text>`;
  });
  const labels = lines.map((l) => ({ ...l, at: y(l.value) })).sort((a, b) => a.at - b.at);
  labels.forEach((l, k) => { l.box = Math.max(l.at - 10, k ? labels[k - 1].box + 22 : 0); });
  for (const { name, colour, value, at, box } of labels) {
    const words = `${name} ${num(value, 2)}`, width = words.length * 7.1 + 12;
    o += `<path class="line" d="M${x(from)} ${at}H${plot}" stroke="${colour}" stroke-width="2"/><rect x="${plot - width}" y="${box}" width="${width}" height="20" rx="5" fill="${colour}"/><text x="${plot - width / 2}" y="${box + 14.5}" text-anchor="middle" style="fill:#fff;font-weight:600;font-size:12px">${words}</text>`;
  }
  o += `<path d="M0 ${py}H${plot}" stroke="#92949e" stroke-dasharray="2 3"/><rect x="${plot + 2}" y="${py - 11}" width="${RIGHT - 2}" height="22" rx="5" fill="#f4f4f5"/><text x="${W - 4}" y="${py + 4.5}" text-anchor="end" style="fill:#101114;font-weight:600">${num(price, 1)}</text>`;
  svg.innerHTML = o;
}
