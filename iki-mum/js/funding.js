// Funding of ETHUSDT on Bybit: the live rate from its socket, the paid rates of the past from its public address.
const SOCKET = "wss://stream.bybit.com/v5/public/linear", HISTORY = "https://api.bybit.com/v5/market/funding/history?category=linear&symbol=ETHUSDT&limit=200";
const PING_MS = 20000, SILENT_MS = 45000, STALE_MS = 30000, RETRY_MS = [2000, 5000, 10000, 30000];

/** The first message has every field, later ones only what changed. */
export function mergeTicker(known, message) {
  if (message?.topic !== "tickers.ETHUSDT" || !message.data) return known;
  const { fundingRate, nextFundingTime, fundingIntervalHour } = message.data, next = message.type === "snapshot" ? {} : { ...known };
  const take = (key, value, valid) => { if (value !== undefined && value !== "" && valid(Number(value))) next[key] = Number(value); };
  take("rate", fundingRate, (x) => Math.abs(x) < 0.1);
  take("next", nextFundingTime, (x) => x > 0);
  take("hours", fundingIntervalHour, (x) => x > 0);
  return next;
}

export class LiveFunding {
  constructor(open = (url) => new WebSocket(url)) {
    Object.assign(this, { open, ticker: {}, heardAt: null, failures: 0, run: 0, socket: null });
    this.start();
    setInterval(() => this.watch(), 5000);
  }

  start() {
    const mine = ++this.run;
    this.triedAt = Date.now();
    this.socket?.close();
    const socket = this.socket = this.open(SOCKET);
    socket.onopen = () => socket.send(JSON.stringify({ op: "subscribe", args: ["tickers.ETHUSDT"] }));
    socket.onmessage = ({ data }) => {
      if (mine !== this.run) return;
      let message = null;
      try { message = JSON.parse(data); } catch { return; }
      if (message.topic !== "tickers.ETHUSDT") return;
      this.ticker = mergeTicker(this.ticker, message);
      this.heardAt = Date.now();
      this.failures = 0;
    };
    socket.onclose = () => {
      if (mine !== this.run) return;
      this.run++;
      setTimeout(() => { if (this.run === mine + 1) this.start(); }, RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)]);
    };
  }

  /** A socket that is open but silent is replaced. */
  watch() {
    const now = Date.now();
    if (now - Math.max(this.heardAt ?? 0, this.triedAt) > SILENT_MS) { this.start(); return; }
    if (this.socket.readyState === 1 && now - (this.pingedAt ?? 0) > PING_MS) { this.pingedAt = now; this.socket.send("{\"op\":\"ping\"}"); }
  }

  /** { rate, next, hours } or null when Bybit has been silent for too long. */
  get value() {
    return this.heardAt !== null && Date.now() - this.heardAt <= STALE_MS && this.ticker.rate !== undefined ? this.ticker : null;
  }
}

/** All payments from `from` on as [[time, rate]], oldest first. Throws when Bybit does not answer. */
export async function paidRates(from, now) {
  const rates = new Map();
  for (let end = now; end > from;) {
    const response = await fetch(`${HISTORY}&startTime=${from}&endTime=${end}`, { cache: "no-store", signal: AbortSignal.timeout(10000) });
    const body = response.ok ? await response.json() : null, list = body?.retCode === 0 ? body.result?.list : null;
    if (!Array.isArray(list)) throw new Error("Bybit did not answer");
    for (const { fundingRateTimestamp: t, fundingRate: r } of list) if (r !== "" && Number.isFinite(Number(r))) rates.set(Number(t), Number(r));
    if (list.length < 200) break;
    end = Math.min(...list.map((x) => Number(x.fundingRateTimestamp))) - 1;
  }
  return [...rates].sort((a, b) => a[0] - b[0]);
}
