import { hhmm, money, num, pct, shortMonth, DIGITS } from "./format.js";

const RIGHT = 66, VOLUME = 46, TOP = 22, AXIS = 24;
const UP = "#22c985", DOWN = "#ef6868", GRID = "#23262c";

/** Three 5-minute candles become one, aligned to UTC quarters. */
export function toQuarters(candles) {
  const out = [];
  for (const k of candles) {
    const t = Math.floor(k.t / 900000) * 900000, last = out.at(-1);
    if (last?.t === t) {
      last.h = Math.max(last.h, k.h);
      last.l = Math.min(last.l, k.l);
      last.c = k.c;
      last.v += k.v;
    } else {
      out.push({ t, o: k.o, h: k.h, l: k.l, c: k.c, v: k.v });
    }
  }
  return out;
}

/** All values written into the markup are numbers or our own labels. Returns the candle under the finger. */
export function drawCandles(svg, { coin, candles, minutes, price, levels, marks, hoverX }) {
  const W = svg.clientWidth, H = svg.clientHeight;
  if (!W || !candles.length) { svg.replaceChildren(); return null; }
  const digits = DIGITS[coin], axisDigits = digits === 1 ? 0 : 1;
  const bottom = H - AXIS - VOLUME - 8;
  let list = minutes === 15 ? toQuarters(candles) : candles;
  list = list.slice(-Math.max(1, Math.floor((W - RIGHT) / (minutes === 15 ? 14 : 9))));
  const n = list.length, bw = (W - RIGHT) / n;
  let lo = Math.min(...list.map((k) => k.l), price), hi = Math.max(...list.map((k) => k.h), price);
  const span = hi - lo || 1;
  // A far level would squeeze the candles flat, so it only joins the scale when it is close.
  const shown = [["tepe", levels?.up, DOWN, 17], ["dip", levels?.down, UP, -8]].filter(([, v]) => v > lo - span * 0.6 && v < hi + span * 0.6);
  for (const [, v] of shown) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const pad = (hi - lo || 1) * 0.05;
  lo -= pad; hi += pad;
  const y = (v) => TOP + (hi - v) / (hi - lo) * (bottom - TOP), x = (i) => i * bw + bw / 2;
  const volume = Math.max(...list.map((k) => k.v)) || 1, py = y(price);
  let o = "";
  for (let i = 0; i < 4; i++) {
    const v = hi - (hi - lo) * (i + 0.5) / 4, Y = y(v);
    if (Math.abs(Y - py) > 15) o += `<text x="${W}" y="${Y + 4}" text-anchor="end">${num(v, axisDigits)}</text>`;
    o += `<path d="M0 ${Y}H${W - RIGHT}" stroke="${GRID}"/>`;
  }
  const every = Math.ceil(80 / bw);
  list.forEach((k, i) => {
    const up = k.c >= k.o, colour = up ? UP : DOWN, X = x(i), b = Math.max(2, Math.min(bw - 3, 14));
    const y1 = y(Math.max(k.o, k.c)), y2 = y(Math.min(k.o, k.c)), vh = k.v / volume * VOLUME;
    o += `<path d="M${X} ${y(k.h)}V${y(k.l)}" stroke="${colour}"/><rect x="${X - b / 2}" y="${y1}" width="${b}" height="${Math.max(1.5, y2 - y1)}" rx="1" fill="${up ? "#191b20" : colour}" stroke="${colour}"/>`
      + `<rect x="${X - b / 2}" y="${H - AXIS - vh}" width="${b}" height="${vh}" fill="#3a3e48"/>`;
    if (i % every === 0 && X > 18 && X < W - RIGHT - 10) o += `<text x="${X}" y="${H - 5}" text-anchor="middle">${hhmm(k.t)}</text>`;
  });
  for (const [name, v, colour, dy] of shown) {
    o += `<path d="M0 ${y(v)}H${W - RIGHT}" stroke="${colour}" stroke-dasharray="5 4"/><text x="4" y="${y(v) + dy}" style="fill:#f4f4f5;paint-order:stroke;stroke:#191b20;stroke-width:4px">4 saatlik ${name} ${num(v, digits)}</text>`;
  }
  for (const { t, push } of marks) {
    const i = list.findIndex((k) => t >= k.t && t < k.t + minutes * 60000);
    if (i < 0) continue;
    const Y = push > 0 ? y(list[i].h) - 6 : y(list[i].l) + 6, tip = push > 0 ? -9 : 9;
    o += `<path class="mark" d="M${x(i)} ${Y}l-6 ${tip}h12z" fill="#b7a4ff"/>`;
  }
  o += `<path d="M0 ${py}H${W - RIGHT}" stroke="#92949e" stroke-dasharray="2 3"/><rect x="${W - RIGHT + 3}" y="${py - 11}" width="${RIGHT - 3}" height="22" rx="5" fill="#f4f4f5"/><text x="${W - 4}" y="${py + 4.5}" text-anchor="end" style="fill:#101114;font-weight:600">${num(price, axisDigits)}</text>`;
  let chosen = list[n - 1];
  if (hoverX !== null && hoverX < W - RIGHT) {
    const i = Math.min(n - 1, Math.max(0, Math.floor(hoverX / bw)));
    chosen = list[i];
    o += `<path d="M${x(i)} ${TOP}V${H - AXIS}" stroke="#b7a4ff" stroke-opacity=".6"/>`;
  }
  svg.innerHTML = o;
  return chosen;
}

export const candleText = (coin, k) => `${hhmm(k.t)}  açılış ${money(coin, k.o)}, yüksek ${money(coin, k.h)}, düşük ${money(coin, k.l)}, kapanış ${money(coin, k.c)}, hacim ${num(k.v * k.c / 1e6, 1)} mn $`;

export function sparkline(values) {
  const lo = Math.min(...values), span = Math.max(...values) - lo || 1;
  return values.map((v, i) => `${i ? "L" : "M"}${(i / Math.max(1, values.length - 1) * 100).toFixed(1)} ${(38 - (v - lo) / span * 36).toFixed(1)}`).join("");
}

const BARS_LEFT = 34;
export const barAt = (svg, bars, offsetX) => Math.min(bars.length - 1, Math.max(0, Math.floor((offsetX - BARS_LEFT) / ((svg.clientWidth - BARS_LEFT) / bars.length))));

export function drawBars(svg, bars, breakEven, chosen = null) {
  const W = svg.clientWidth, H = svg.clientHeight;
  if (!W) return;
  const y = (v) => 12 + (100 - v) / 100 * (H - 40), bw = (W - BARS_LEFT) / bars.length, x = (i) => BARS_LEFT + i * bw + bw / 2;
  let o = "";
  for (const v of [0, 25, 50, 75, 100]) o += `<path d="M${BARS_LEFT} ${y(v)}H${W}" stroke="${GRID}"/><text x="0" y="${y(v) + 4}">${pct(v)}</text>`;
  bars.forEach((w, i) => {
    const v = w.won / (w.won + w.lost) * 100, B = Math.max(6, Math.min(24, bw - 4));
    if (v > 0) o += `<path d="M${x(i) - B / 2} ${y(0)}V${y(v) + 4}q0-4 4-4h${B - 8}q4 0 4 4V${y(0)}z" fill="${v >= breakEven ? "#b7a4ff" : "#575267"}" ${chosen === i ? 'stroke="#f4f4f5"' : ""}/>`;
    if (i % Math.ceil(48 / bw) === 0) o += `<text x="${x(i)}" y="${H - 4}" text-anchor="middle">${shortMonth(w.startMs)}</text>`;
  });
  o += `<path d="M${BARS_LEFT} ${y(breakEven)}H${W}" stroke="#f4f4f5" stroke-dasharray="5 4"/><text x="${W}" y="${y(100) + 14}" text-anchor="end" style="fill:#f4f4f5">Kesik çizgi başabaş, ${pct(breakEven, 1)}</text>`;
  svg.innerHTML = o;
}
