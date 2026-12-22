// The money card: a typed amount and a leverage, on the open trade, on the two years, and with the live funding of Bybit.
import { $, el, segment, show, text } from "../../js/dom.js";
import { num, pct } from "../../js/format.js";
import { LEVERAGES, fundingOf, liquidationMove, readAmount, resultOf, totalOf } from "./money.js";
import { RULE, adverse, netOf } from "./rule.js";
import { duration, price, signed, usd } from "./words.js";
import { pairs, table } from "./page-parts.js";

const AMOUNT = "iki-mum-amount", LEVERAGE = "iki-mum-x";

export class Wallet {
  constructor({ stored, remember, changed }) {
    const x = Number(stored(LEVERAGE));
    Object.assign(this, { x: LEVERAGES.includes(x) ? x : 1, amount: readAmount(stored(AMOUNT) ?? "") ?? 100, test: null });
    $("amount").value = num(this.amount, Number.isInteger(this.amount) ? 0 : 2);
    $("amount").addEventListener("input", () => {
      const value = readAmount($("amount").value);
      show($("amount-help"), value === null);
      if (value === null) return;
      this.amount = value;
      remember(AMOUNT, String(value).replace(".", ","));
      changed();
    });
    segment("leverage", LEVERAGES.map((v) => [String(v), `${v}x`]), () => this.x, (v) => { this.x = Number(v); remember(LEVERAGE, v); changed(); });
  }

  /** The rows of deneme.json, back as trades. */
  learn({ trades }) {
    this.test = trades.map(([side, hit, net, worst, funding]) => ({ side: side > 0 ? "LONG" : "SHORT", hit: hit === 1, net, worst, funding }));
  }

  /** What a finished trade of the list is worth here. */
  of(trade, rates) {
    return resultOf({ ...trade, funding: fundingOf(trade, rates ?? []) }, this.x, this.amount);
  }

  render({ position, order, current, ticker, now, rates }) {
    const { x, amount } = this, size = amount * x;
    text($("size"), `${num(amount, amount % 1 ? 2 : 0)} $ ile ${x}x, yani ${num(size, size % 1 ? 2 : 0)} dolarlık işlem.`);
    const plan = position ?? (order ? { side: order.side, entry: order.level } : null), move = plan ? liquidationMove(plan.side, x) : Math.min(liquidationMove("LONG", x), liquidationMove("SHORT", x)), rows = [];
    if (position) {
      const open = { ...position, net: netOf(position.side, position.entry, current.c), worst: Math.min(position.worst, adverse(position, current)), funding: fundingOf({ ...position, exitTime: now - RULE.barMs }, rates ?? []) };
      const live = resultOf(open, x, amount), goal = resultOf({ ...open, net: netOf(position.side, position.entry, position.target) }, x, amount);
      rows.push(["Şu an", live.wiped ? `${usd(-amount)}, sıfırlandı` : usd(live.money)], ["Hedefe değerse", live.wiped ? "–" : usd(goal.money)]);
    } else if (order) rows.push(["Hedefe değerse", usd(amount * x * netOf(order.side, order.level, order.target))]);
    if (this.test) {
      const average = (list) => totalOf(list, x, amount).money / list.length, hits = this.test.filter((t) => t.hit), stops = this.test.filter((t) => !t.hit);
      if (!position && !order) rows.push(["Hedefe değen, ortalama", usd(average(hits))]);
      rows.push(["Değmeyen, ortalama", usd(average(stops))]);
    }
    const sign = plan?.side === "LONG" ? -1 : 1;
    rows.push(["Paran sıfırlanır", move >= 0.98 ? "Bu x’te çok zor" : plan ? `${price(plan.entry * (1 + sign * move))} olursa` : `${pct(move * 100, 1)} ters giderse`]);
    pairs($("money"), rows);
    this.renderFunding(ticker, now, size);
    if (this.test) this.renderLadder();
  }

  renderFunding(ticker, now, size) {
    text($("bybit"), ticker ? "Bybit canlı" : "Bybit bekleniyor");
    $("bybit-dot").style.background = ticker ? "var(--up)" : "var(--amb)";
    const pay = ticker ? size * ticker.rate : null;
    pairs($("funding"), [
      ["Oran, şu an", ticker ? signed(ticker.rate, 4) : "–"], ["Ödemeye kalan", ticker?.next ? duration(ticker.next - now) : "–"],
      ["LONG açıksa", ticker ? usd(-pay) : "–"], ["SHORT açıksa", ticker ? usd(pay) : "–"],
    ]);
  }

  renderLadder() {
    const { test, x, amount } = this, key = `${x}|${amount}`;
    if ($("ladder").dataset.key === key) return;
    $("ladder").dataset.key = key;
    text($("ladder-note"), `Her işleme ${num(amount, amount % 1 ? 2 : 0)} $ koysaydın, iki yıldaki ${test.length} işlemin toplamı. Komisyon ve fonlama içinde.`);
    const node = table(["x", "Hedefe değen", "İki yıl toplam", "Sıfırlanan"], LEVERAGES.map((v) => {
      const all = totalOf(test, v, amount), hits = test.filter((t) => t.hit), sum = el("td", all.money < 0 ? "dn" : "up", usd(all.money));
      return [`${v}x`, usd(totalOf(hits, v, amount).money / hits.length), sum, num(all.wiped)];
    }));
    [...node.querySelectorAll("tr")].forEach((tr, k) => { if (LEVERAGES[k - 1] === x) tr.className = "on"; });
    $("ladder").replaceChildren(node);
  }
}
