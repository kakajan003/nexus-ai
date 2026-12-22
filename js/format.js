import { TIME_ZONE } from "./config.js";

export const NAMES = { BTC: "Bitcoin", ETH: "Ethereum" };
export const DIGITS = { BTC: 1, ETH: 2 };
const known = (x) => typeof x === "number" && Number.isFinite(x);

export const num = (x, digits = 0) => (known(x)
  ? x.toLocaleString("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits }) : "–");
export const pct = (x, digits = 0) => (known(x) ? `%${num(x, digits)}` : "–");
export const money = (coin, x) => num(x, DIGITS[coin]);

const format = (options) => {
  const f = new Intl.DateTimeFormat("tr-TR", { timeZone: TIME_ZONE, ...options });
  return (ms) => f.format(ms);
};
export const hhmm = format({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const hhmmss = format({ hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
export const day = format({ day: "numeric", month: "long" });
export const shortDay = format({ day: "numeric", month: "short" });
export const shortMonth = format({ month: "short" });
export const monthYear = format({ month: "long", year: "numeric" });
export const longDay = format({ day: "numeric", month: "long", weekday: "long" });

export function minutes(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export const odds = (x) => (x === 0 ? "%1’den az" : pct(x));
