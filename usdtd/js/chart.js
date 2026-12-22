import { num, shortDay } from "../../js/format.js";

const RIGHT = 56, TOP = 8, AXIS = 24, GRID = "#23262c";
export const SHARE = "#9a80f5", MEAN = "#c8902f";

/** The candle under a finger. */
export const at = (svg, points, offsetX) => Math.max(0, Math.min(points.length - 1, Math.floor(offsetX / (svg.clientWidth - RIGHT) * points.length)));

/** USDT.D and its average, `points` being { t, share, mean, on }; green where a LONG was open. Only numbers and our own words go into the markup. */
export function drawShare(svg, points, touched = null) {
  const W = svg.clientWidth, H = svg.clientHeight;
  if (!W || !points.length) return;
  const plot = W - RIGHT, all = points.flatMap((p) => [p.share, p.mean]), space = (Math.max(...all) - Math.min(...all)) * 0.06, lo = Math.min(...all) - space, hi = Math.max(...all) + space;
  const bw = plot / points.length, x = (i) => (i + 0.5) * bw, y = (v) => TOP + (hi - v) / (hi - lo) * (H - TOP - AXIS), path = (key) => points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p[key]).toFixed(1)}`).join("");
  let o = "";
  for (let i = 0, end; i < points.length; i = end) {
    for (end = i + 1; end < points.length && points[end].on === points[i].on;) end++;
    if (points[i].on) o += `<rect class="on" x="${(i * bw).toFixed(2)}" y="${TOP}" width="${((end - i) * bw).toFixed(2)}" height="${H - TOP - AXIS}" fill="#22c985" fill-opacity=".16"/>`;
  }
  for (let k = 0; k < 4; k++) {
    const v = hi - (hi - lo) * (k + 0.5) / 4, Y = y(v);
    o += `<path d="M0 ${Y}H${plot}" stroke="${GRID}"/><text x="${W}" y="${Y + 4}" text-anchor="end">%${num(v * 100, 2)}</text>`;
  }
  for (let k = 0; k < 4; k++) {
    const i = Math.floor((k + 0.5) / 4 * points.length);
    o += `<text x="${x(i)}" y="${H - 5}" text-anchor="middle">${shortDay(points[i].t)}</text>`;
  }
  o += `<path d="${path("mean")}" fill="none" stroke="${MEAN}" stroke-width="2" stroke-linejoin="round"/><path d="${path("share")}" fill="none" stroke="${SHARE}" stroke-width="2" stroke-linejoin="round"/>`;
  const i = touched ?? points.length - 1;
  if (touched !== null) o += `<path class="touch" d="M${x(i)} ${TOP}V${H - AXIS}" stroke="#92949e"/>`;
  o += `<circle cx="${x(i)}" cy="${y(points[i].share)}" r="4" fill="${SHARE}" stroke="#191b20" stroke-width="2"/>`;
  svg.innerHTML = o;
}
