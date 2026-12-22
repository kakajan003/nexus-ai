import { shortDay } from "../../js/format.js";

const RIGHT = 56, TOP = 8, AXIS = 24, GRID = "#23262c", VALUE = "#9a80f5", MEAN = "#c8902f", BAND = { 1: "#22c985", "-1": "#ef6868" };

/** The candle under a finger. */
export const at = (svg, points, offsetX) => Math.max(0, Math.min(points.length - 1, Math.floor(offsetX / (svg.clientWidth - RIGHT) * points.length)));

/** A value and its average, `points` being { t, value, mean, side }; green behind an open LONG (side 1), red behind a SHORT (side -1). Only numbers and our own words go into the markup. */
export function drawLines(svg, points, label, touched = null) {
  const W = svg.clientWidth, H = svg.clientHeight;
  if (!W || !points.length) return;
  const plot = W - RIGHT, all = points.flatMap((p) => [p.value, p.mean]), space = (Math.max(...all) - Math.min(...all)) * 0.06, lo = Math.min(...all) - space, hi = Math.max(...all) + space;
  const bw = plot / points.length, x = (i) => (i + 0.5) * bw, y = (v) => TOP + (hi - v) / (hi - lo) * (H - TOP - AXIS), path = (key) => points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p[key]).toFixed(1)}`).join("");
  let o = "";
  for (let i = 0, end; i < points.length; i = end) {
    for (end = i + 1; end < points.length && points[end].side === points[i].side;) end++;
    if (points[i].side) o += `<rect class="on" x="${(i * bw).toFixed(2)}" y="${TOP}" width="${((end - i) * bw).toFixed(2)}" height="${H - TOP - AXIS}" fill="${BAND[points[i].side]}" fill-opacity=".16"/>`;
  }
  for (let k = 0; k < 4; k++) {
    const v = hi - (hi - lo) * (k + 0.5) / 4, Y = y(v);
    o += `<path d="M0 ${Y}H${plot}" stroke="${GRID}"/><text x="${W}" y="${Y + 4}" text-anchor="end">${label(v)}</text>`;
  }
  for (let k = 0; k < 4; k++) {
    const i = Math.floor((k + 0.5) / 4 * points.length);
    o += `<text x="${x(i)}" y="${H - 5}" text-anchor="middle">${shortDay(points[i].t)}</text>`;
  }
  o += `<path d="${path("mean")}" fill="none" stroke="${MEAN}" stroke-width="2" stroke-linejoin="round"/><path d="${path("value")}" fill="none" stroke="${VALUE}" stroke-width="2" stroke-linejoin="round"/>`;
  const i = touched ?? points.length - 1;
  if (touched !== null) o += `<path class="touch" d="M${x(i)} ${TOP}V${H - AXIS}" stroke="#92949e"/>`;
  o += `<circle cx="${x(i)}" cy="${y(points[i].value)}" r="4" fill="${VALUE}" stroke="#191b20" stroke-width="2"/>`;
  svg.innerHTML = o;
}
