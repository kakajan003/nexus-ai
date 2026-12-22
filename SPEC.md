# NEXUS AI: full specification

Personal website. Estimates whether BTC and ETH will be higher or lower after 10, 30 and 60 minutes. Output: LONG, SHORT or BEKLE (wait). The user enters trades by hand on MEXC Event Futures, which settles on the MEXC index price.

**Order of truth when sources disagree:** `data/expected-signals.csv` > this file > `design/nexus.html` > your own judgment.

---

## 1. What is already decided. Do not reopen it.

The rule below was built on 93.8 days of OKX 5-minute candles (BTC and ETH) and later measured on 537 days it had never seen (27 December 2024 to 18 June 2026). Every constant is frozen under `RULE_VERSION = "core-1.0.0"`.

| Horizon | 537 unseen days, 7,141 signals | Güçlü (3,283) | Normal (3,858) | Entered 1 minute late | The 93.8 days it was built on |
|---|---|---|---|---|---|
| 10 min | 58.1% | 59.4% | 57.0% | 55.7% | 65.3% |
| 30 min, the main horizon | 57.7% | 59.6% | 56.2% | 57.2% | 61.5% |
| 60 min | 55.4% | 56.8% | 54.2% | 55.1% | 58.1% |

**The honest numbers are the unseen ones.** Those of the 93.8 days are too good and may only be shown as a remark. The Güçlü/Normal split was itself chosen by looking at the 537 days, so a Güçlü signal is shown one point lower than measured. Break-even at an 87% payout is 53.5%.

The rule of the second package, `octo-2.0.0` ("Ahtapot"), reached 55.9 / 56.7 / 56.3% on the same unseen days. It does not decide. It takes notes in silence (3.9), and the live record shows which one is better.

**Tested and rejected. Never add these to the decision:** waiting for price to come back inside the range before signalling (about 50%); equal voting of 20 indicators (49%); machine learning on candles (49 to 53%); futures premium over spot (52% on unseen days); round-number wicks (49.8%); huge volume with a tiny body; a five-clue "trap score" (its gain vanished on unseen days); following strong buy or sell pressure; gold, USDT or USDC as leaders.

You may report an idea to the user. You may not change a constant, add a filter, or let a silent detector influence a decision.

---

## 2. Repository layout

```
index.html            the site
test.html             connection test page
css/app.css
fonts/                self-hosted Geist woff2 + its licence
js/config.js          every constant of this file, nothing hard-coded elsewhere
js/engine.js          pure functions, no DOM, no network, runs in browser and Node
js/feeds.js           sockets, history loading, clock, feed health
js/store.js           IndexedDB
js/signals.js         locking, entry zones, states, settlement
js/strength.js        the Güçlü / Normal label (3.8)
js/octo.js            the silent rule and the tendency (3.9, 4)
js/book.js            counting: live record, stop light, check of imported records
js/core.js            the pipeline between feeds, rules and store
js/detectors.js       silent detectors (phase 4)
js/texts.js, js/ui.js, js/karne.js, js/chart.js, js/dom.js, js/sound.js, js/backup.js
data/candles-5m.csv, data/expected-signals.csv, data/events.json
data/octo/            candles and expected results of the second package, never edited
data/history-2y.csv   every signal of both rules since December 2024, written by tools/history.mjs
data/performance.json produced by tools/backtest.mjs, read by the site
version.json          the same number as SITE_VERSION
design/nexus.html     visual reference, never linked from the site
tools/                backtest.mjs, history.mjs, shots.mjs
test/                 node --test files
.github/workflows/    phase 5 only
.nojekyll, README.md (Turkish, short), CLAUDE.md, SPEC.md
```

Plain HTML, CSS and ES modules. No framework, no build step, no runtime dependency. Dev-only npm packages are fine if they are not needed by the site. It is served by GitHub Pages from `main` at `/`, so all paths are relative (the site lives under `/nexus-ai/`). The site never downloads the CSV files; only tests and tools read them.

**Updates:** GitHub Pages lets browsers cache files for about 10 minutes, so a fresh deploy can mix old and new files. Keep `SITE_VERSION` in `config.js` and in `version.json`; on start and every 10 minutes fetch `version.json` with `cache: "no-store"`, and if the two differ show "Yeni sürüm var" with a reload button. Never reload by itself while a signal is open.

---

## 3. Engine (`js/engine.js`)

### 3.1 Input

`candles`: closed 5-minute candles of ONE coin, oldest first, no gaps. Each: `t` (open time, ms UTC), `o h l c`, `v` (volume in coin). In the CSV that is `volCoin`; from OKX it is array index 6 (`volCcy`), never index 5.

### 3.2 Series, for candle i

Notation: `x[i-1]` is the previous candle. A window "last N including i" is `i-N+1 … i`. A window "previous N" is `i-N … i-1`. Use the arithmetic exactly as written.

```
TR[0]   = h[0]-l[0]
TR[i]   = max(h[i]-l[i], |h[i]-c[i-1]|, |l[i]-c[i-1]|)
ATR[0]  = TR[0];  ATR[i] = ATR[i-1] + (TR[i]-ATR[i-1])/14

d[i]    = c[i]-c[i-1]                       (from i=1)
G[1]    = max(d[1],0);   G[i] = G[i-1] + (max(d[i],0)-G[i-1])/14
L[1]    = max(-d[1],0);  L[i] = L[i-1] + (max(-d[i],0)-L[i-1])/14
RSI[i]  = 100 - 100/(1+G[i]/L[i])           (L=0 and G>0 gives 100)

MA[i], SD[i] = mean and SAMPLE standard deviation (divide by 19) of the last 20 closes including i

VWAP[i] = sum(tp*v)/sum(v) over candles of the same UTC calendar day up to and including i,
          tp=(h+l+c)/3, day taken from the OPEN time
Z[i]    = (c[i]-VWAP[i])/ATR[i]

H24,L24 = highest high, lowest low of the last 288 candles including i
POS[i]  = (c[i]-L24)/(H24-L24)

RV[i]   = v[i] / mean(v of the previous 20 candles)

LEVEL_UP[i] = highest high of the previous 48 candles     (4 hours, candle i excluded)
LEVEL_DN[i] = lowest low  of the previous 48 candles

VOLA[i]  = ATR[i]/c[i]
VR[i]    = VOLA[i] / median(VOLA of the previous 1440 candles)
           (use as many as exist, minimum 288; the median of an even count is the mean of the two middle values)
```

### 3.3 Five voters. Each returns +1 (LONG), -1 (SHORT) or 0.

| Voter | +1 | -1 |
|---|---|---|
| vRsi | RSI < 30 | RSI > 70 |
| vBoll | c < MA-2·SD | c > MA+2·SD |
| vVwap | Z < -3 | Z > 3 |
| vRange | POS < 0.1 | POS > 0.9 |
| vVol | RV > 2 and c < o | RV > 2 and c > o |

All comparisons are strict.

### 3.4 Break

```
up break:   c[i] > LEVEL_UP[i]  and  o[i] <= LEVEL_UP[i]    -> push=+1, side=SHORT, s=-1, level=LEVEL_UP
down break: c[i] < LEVEL_DN[i]  and  o[i] >= LEVEL_DN[i]    -> push=-1, side=LONG,  s=+1, level=LEVEL_DN
```

### 3.5 Conditions. A break is a VALID signal only if all four hold.

```
1. ext = push*(c[i]-level)/ATR[i-1]                      ext >= 0.3
2. VR[i]                                                  VR  <  1.8
3. net = s * (vRsi+vBoll+vVwap+vRange+vVol)               net >= 1
4. run = how many of candles i-1, i-2, i-3 have sign(c-o) equal to push    run >= 2
```

A fifth, live-only condition: data is fresh (section 5.4). No averaging, no majority: all must hold.

### 3.6 Exports

`computeSeries(candles)`, `evaluateAt(series, i)` returning every intermediate number, `evaluateLast(candles)`, `evaluateProvisional(closedCandles, formingCandle)` (treats the forming candle as if it closed now), `arrivalOdds(distance, horizon)`, `breakEven(payoutPct)` = `100/(1+payoutPct/100)`.

### 3.7 Mandatory proof

`test/engine.test.mjs` runs the engine over `data/candles-5m.csv` for candle index 600 and later of each coin and must match `data/expected-signals.csv`:

- the same 2,433 breaks, no more, no fewer; the same 1,029 valid ones
- `side`, `level`, `close`, the five votes, `net`, `run`, `valid` identical; `ext` and `volRatio` within 0.000002
- the same over `data/octo/candles-5m.csv` against `data/octo/expected-core.csv`: 4,961 breaks, 2,186 valid
- `r10`, `r30`, `r60`: sign of the move in the signal's favour from this close to the close 2, 6 and 12 candles later (1 won, -1 lost, 0 tied, empty if the file ends first)

`tools/backtest.mjs` writes `data/performance.json` and must reproduce, for valid signals, won/lost/tied: 10 min 671/356/2, 30 min 632/395/0, 60 min 595/429/1. BTC 10 min 364/205/1, ETH 10 min 307/151/1. Longest losing streaks, ordered by time and then BTC before ETH, ties ignored: 11, 12, 16. They stay in the file as `firstPackage`. The site takes its totals, the monthly bars, the label and coin split, the late entry and the streaks of the 537 unseen days from the same file; `tools/backtest.mjs` counts them from `data/history-2y.csv`.

If a number differs, your engine is wrong. Find the bug. Never edit the CSV files, never loosen a test.

### 3.8 The label Güçlü / Normal (`js/strength.js`)

It never opens or stops a signal. It only chooses the probability of section 4. Eight votes of the user's other site (its 30-minute set) from the same OKX 5-minute candles, +1 up, -1 down, 0 none, at candle i:

| Vote | Value |
|---|---|
| momentum | sign of the 30-minute change, 0 if smaller than 0.25 × the usual 30-minute move (root mean square of the last 288 log changes × √6) |
| short | sign of the 5- and 15-minute change if equal |
| trend | c against the EMA 21 of the last 80 finished 15-minute closes |
| hour | EMA 9 against EMA 21 of the last 49 finished hourly closes |
| rsi | RSI 14 over the last 120 closes: below 30 up, above 70 down |
| vwap | c against the VWAP of the last 288 candles |
| pressure | where the last finished 15-minute candle closed in its range: above +0.1 up, below -0.1 down, on a scale from -1 to +1 |
| sibling | sign of the other coin's last 15 minutes |

`score = push × sum of the votes`. Güçlü when `score >= 6`, else Normal. The votes lean with the push and the signal goes against it, so a high score means a stretched move. The ninth vote of that site, taker buying, is not in OKX candles. A missing label counts as Normal.

### 3.9 The silent rule (`js/octo.js`, `octo-2.0.0`)

Frozen. Constants in `OCTO`. From candle 1,500 on:

```
r[k]   = ln c[k] - ln c[k-1]
sigma  = sqrt( sum over 1440 candles of 0.5^(age/144) * r² / sum of the weights )
S      = mean over n in {1,2,3,6} of (ln c[i] - ln c[i-n]) / (sigma * sqrt(n))
push   = direction of the break of 3.4, otherwise sign(S);  side = against the push
candidate = a break of 3.4, or |S| >= 1.5
score  = 0.29 + 0.06*core + -0.09*min(|S|,4) + 0.07*clamp(ln RV,-1,2.5) + 0.24*morning + 0.36*afternoon
         - 0.32*usOpen + 0.17*break12h - 0.20*funding
signal = candidate and score >= 0.44, at least 30 minutes after the last signal of the same coin
```

`core` = valid by 3.5. New York time of the close on weekdays: morning 06:00 to 08:00, afternoon 12:00 to 17:00, usOpen 09:30 to 10:30. `break12h` = the close is beyond every high or low of the previous 144 candles. `funding` = within 30 minutes of 00:00, 08:00, 16:00 UTC. Proof: `data/octo/expected-signals.csv`, 8,832 candidates and 1,068 signals, identical.

Its signals are stored beside ours under their own `ruleVersion` and settled the same way. A test proves that forcing any output of it changes no decision, no record and no card.

---

## 4. Probabilities and arrival odds

Percent for an entry inside each part of the entry window, counted after the candle close:

| Horizon | Güçlü | Normal |
|---|---|---|
| 10 min | 57 until 1:00, 55 until 2:00 | 55, 54 |
| 30 min | 58 until 1:00, 57 until 3:00, 57 until 5:00 | 55, 55, 54 |
| 60 min | 56 until 1:00, 55 until 3:00, 55 until 5:00 | 53, 53, 53 |

Each is the mean hit rate of its minutes on the unseen days, rounded down, and one point less for Güçlü. `test/backtest.test.mjs` recomputes them. Never raise them by hand and never from the 93.8 days.

**Payout gate:** the entry window ends before the first part whose probability is not above `breakEven(payout)`. If no part is left, that horizon shows BEKLE with the reason. Default payout 87, range 60 to 95, stored on the device.

**Tendency.** While there is no signal the card shows the likelier side by the size of S (3.9), against the last push: below 0.25 "yazı tura" 50%; below 0.5 "yazı tura" 51%; below 1 "çok zayıf" 53 / 52 / 51%; below 1.5 "çok zayıf" 54 / 53 / 52%; above "zayıf, sinyal değil" 55 / 54 / 53%. It is grey, it is never counted and it is never called a signal.

**Arrival odds** (percent), by distance from the last price to a level in ATR units: `(level - price)/ATR` for the upper level, `(price - level)/ATR` for the lower. Level = highest high or lowest low of the last 48 CLOSED candles; ATR = that of the last closed candle.

| Distance up to | Close beyond the level within 10 / 30 / 60 min | Valid signal within 10 / 30 / 60 min |
|---|---|---|
| 0.25 | 48 / 65 / 76 | 22 / 29 / 35 |
| 0.5 | 36 / 56 / 67 | 16 / 24 / 31 |
| 1 | 22 / 42 / 55 | 9 / 18 / 25 |
| 1.5 | 10 / 27 / 41 | 4 / 11 / 19 |
| 2 | 4 / 17 / 30 | 2 / 8 / 14 |
| 3 | 2 / 9 / 20 | 1 / 5 / 11 |
| 5 | 0 / 2 / 8 | 0 / 2 / 5 |
| 8 | 0 / 0 / 2 | 0 / 0 / 2 |
| more | 0 / 0 / 1 | 0 / 0 / 1 |

Show 0 as "%1’den az". If the price is already beyond the level, do not show odds; show the provisional evaluation (section 6.2).

---

## 5. Live data (`js/feeds.js`)

### 5.1 Sources

All are public and need no key. Check each message format in the official documentation before coding it; where the docs contradict this table, follow the docs and tell the user. You probably cannot reach these hosts from your own environment. That is expected: build against recorded or hand-written sample messages, and let `test.html` prove access on the user's iPhone.

| Id | Address | Subscribe | Role |
|---|---|---|---|
| mexcIndex | `wss://contract.mexc.com/edge` | `{"method":"sub.index.price","param":{"symbol":"BTC_USDT"},"gzip":false}` and `ETH_USDT`; pushes on `push.index.price` (`data.price`, `ts`). Send `{"method":"ping"}` every 15 s. | settlement price, critical |
| okxCandle | `wss://ws.okx.com:8443/ws/v5/business` | `{"op":"subscribe","args":[{"channel":"candle5m","instId":"BTC-USDT-SWAP"}, …ETH]}`; last field `confirm`: "1" = closed. Send the text `ping` every 20 s. | the rule, critical |
| okxPublic | `wss://ws.okx.com:8443/ws/v5/public` | `tickers` and `trades` for both swaps, `trades` for `BTC-USDT` and `ETH-USDT` spot, `index-tickers` for `BTC-USDT` and `ETH-USDT`, `open-interest`, `liquidation-orders` (`instType: SWAP`, filter by `instId`), `books` only in phase 4. Text `ping` every 20 s. | price display, detectors |
| binance | `wss://fstream.binance.com/market/stream?streams=btcusdt@aggTrade/ethusdt@aggTrade/btcusdt@forceOrder/ethusdt@forceOrder/btcusdt@markPrice@1s/ethusdt@markPrice@1s` | in the address | detectors |
| bybit | `wss://stream.bybit.com/v5/public/linear` | `{"op":"subscribe","args":["allLiquidation.BTCUSDT","allLiquidation.ETHUSDT","tickers.BTCUSDT","tickers.ETHUSDT"]}`, `{"op":"ping"}` every 20 s | detectors |
| coinbase | `wss://advanced-trade-ws.coinbase.com` | channels `heartbeats` and `market_trades` for `BTC-USD`, `ETH-USD`, one subscribe message per channel, no JWT | detectors |
| hyperliquid | `wss://api.hyperliquid.xyz/ws` | `{"method":"subscribe","subscription":{"type":"trades","coin":"BTC"}}` and `ETH`, `{"method":"ping"}` every 20 s; `users` is [buyer, seller], side `B` = the buyer was aggressive | detectors |
| bybitRest | `https://api.bybit.com/v5/market/open-interest?category=linear&symbol=BTCUSDT&intervalTime=5min&limit=200&endTime=…` | newest first | detector Pozisyon |
| okxRest | `https://www.okx.com/api/v5/market/candles?instId=…&bar=5m&limit=300&after=…`, then `/market/history-candles` for older pages | newest first; `after` returns rows OLDER than that ms; page by the number of rows actually returned | history, critical |
| okxIndexRest | `https://www.okx.com/api/v5/market/history-index-candles?instId=BTC-USDT&bar=1m&limit=100&after=…` | newest first, 100 rows, any age | late settlement |
| mexcRest | `https://contract.mexc.com/api/v1/contract/kline/index_price/BTC_USDT?interval=Min1&start=…&end=…` | seconds, at most 2,000 rows | only checked by `test.html` |
| events | `data/events.json` | same origin | calendar |

Known traps:
- **Binance** futures streams are split by path. `aggTrade`, `markPrice`, `kline` and `forceOrder` live under `/market`; `depth` and `bookTicker` under `/public`. On a wrong path nothing arrives and no error is raised, so judge a feed by data age, never by socket state.
- **Binance** `forceOrder` reports only the largest liquidation per symbol per second. `S:"SELL"` means a long was liquidated. **Bybit** `S:"Buy"` means a long was liquidated. **OKX** `side:"buy"` means a short was liquidated.
- **OKX** swap sizes are contracts: 1 BTC contract = 0.01 BTC, 1 ETH contract = 0.1 ETH.
- **CORS** blocks MEXC history in the browser (seen on the user's phone). OKX answers our site. WebSockets are not affected by CORS.

### 5.2 Clock

Never trust the phone clock. Offset = the largest `(message ts - Date.now())` among the last 50 messages of mexcIndex and okxPublic. `now()` = `Date.now() + offset`. All logic is in UTC milliseconds; all display is in `Asia/Ashgabat`, 24-hour, through `Intl`.

### 5.3 Candle history

1. On start, load at least 1,800 closed candles per coin from okxRest, merge with the live channel, drop duplicates, and check that steps are exactly 300,000 ms.
2. A live candle counts as closed when `confirm` is "1". If the close time has passed by 3 s without it, ask okxRest for the last 3 candles. If there is still no confirmed candle 10 s after the close, there is no signal for that candle; show "Mum kapanışı doğrulanamadı".
3. After every reconnect, reload the last 100 candles and repair gaps before evaluating anything.
4. If okxRest is blocked in the browser, fall back to same-origin `data/history.json` (phase 5 produces it) plus live candles; until the series is complete the state is LOADING.
5. Never replace OKX candles with another exchange's candles. The rule was measured on OKX. If OKX is unreachable, show BEKLE and say so.

### 5.4 Freshness

| Feed | Slow after | Stale after |
|---|---|---|
| mexcIndex | 4 s | 10 s |
| okxCandle, okxPublic | 4 s | 10 s |
| others | 10 s | 30 s |

Data is fresh when okxCandle is not stale and the history is complete. If mexcIndex is stale but OKX `index-tickers` is alive, signals continue, the OKX index is recorded instead with `src:"okx"`, and the screen says "MEXC endeksi yok, OKX endeksi kullanılıyor". These limits are starting values and not part of the frozen rule: MEXC pushes only when the index changes, so set them from the longest silence in the user's test report and tell him what you chose. Feed labels: Bağlı, Yavaş, Eski, Engelli (never connected in 3 attempts), Yedek.

Reconnect with waits of 1, 2, 4, 8, 15 s, then every 15 s. One bad feed must never stop the others: wrap every message handler in try/catch and count errors.

### 5.5 iPhone behaviour

- Safari suspends the page in the background. On return (`visibilitychange`, `pageshow`, or a timer that jumped more than 5 s): close all sockets, reopen, repair candles, restore locked signals from IndexedDB.
- There is a known WebKit bug where a new WebSocket stays in CONNECTING forever after a return from the background. If any critical socket is not open 6 s after a resume, call `location.reload()`, at most once per 60 s (guard in sessionStorage).
- Request a screen wake lock after the first tap; silently ignore a refusal.
- Aggregate trades into 1-second buckets in ring buffers (30 minutes). Never keep raw trades. Refresh numbers at most 4 times per second and the chart at most twice per second.

---

## 6. Signals and states (`js/signals.js`)

### 6.1 Locking

When a confirmed candle gives a VALID break, create one immutable record. Key: `<ruleVersion>|BTC|<closeTimeMs>`; a second attempt with the same key is ignored (two tabs, reloads). Nothing later may edit side, entry index or inputs. The live view may change; the signal may not.

`closeTime = openTime + 300000`. The entry window has parts (section 4): 10 min closes after 2 minutes, 30 and 60 min after 5. The percentage falls with each part. A record created later than 5 minutes after the close (page was closed or asleep) is stored with `late:true` and never shown as something to enter. Signals of candles that closed in the last 24 hours while the page was away are written down in the same way, so opening the page once a day keeps the record complete.

**Calendar gate.** A valid break that closes within 30 minutes before or after an event of `data/events.json` for that coin is stored with `gated`, is shown as BEKLE with the reason for 5 minutes, and is counted apart. After a start the site waits at most 5 s for the calendar before it opens a signal.

### 6.2 State per coin

| State | When | Big word | Colour |
|---|---|---|---|
| LOADING | history or critical feed not ready | BEKLE | muted |
| STALE | data not fresh | BEKLE | muted |
| WAIT | nothing else applies | BEKLE | muted |
| EVENT | a valid break stopped by the calendar gate, for 5 minutes | BEKLE with the reason | muted + amber |
| ARMED | 90 s or less to the candle close, `evaluateProvisional` is VALID, no calendar event near, and the payout gate is open | BEKLE, with an amber "Hazırlan" line | muted + amber |
| SIGNAL | from closeTime until the entry window of the chosen horizon ends | LONG / SHORT | green / red |
| LATE | after that until the chosen horizon ends | LONG / SHORT, dimmed to 45% | same |
| RESULT | from the horizon's end for 5 minutes, or until a newer signal | LONG / SHORT + won / lost / tie | same |

**Precedence:** an open record (SIGNAL, LATE, RESULT) wins over EVENT, and both win over LOADING, STALE, WAIT and ARMED. If data goes stale while a record is open, the card keeps the locked direction dimmed, adds the STALE text and hides the entry countdown: nobody should enter on a dead feed.

ARMED must never look like a signal: the user must not enter before the close. If several records are open, the card shows the newest one; the others appear under it in one line ("2 açık tahmin daha"). BTC and ETH are independent. 30 minutes is the main horizon and is chosen on the first visit.

**Stop light**, above everything on the page: until 100 live signals are settled for 30 minutes, "Deneme dönemi". After that, whenever the hit rate of the last 100 is below break-even, "İşlem açma". Otherwise nothing.

### 6.3 Settlement

Index price at time X = the last mexcIndex push with `ts <= X`, valid only if the feed was not stale at X.
- Keep the last 15 minutes of index pushes in memory, because the closed candle is confirmed a moment after closeTime and `p0` must be the price at closeTime itself.
- `p0` = index at closeTime. For horizon h the exit is the index at `closeTime + h minutes`.
- Won if the move is in the signal's favour, lost if against, tie if equal.
- Entry and exit always come from the same source. If MEXC is missing at one end, both ends are taken from the OKX index, `resolvedBy:"okx-live"`.
- **Entry ladder:** also store the index at closeTime + 15, 30, 60, 120, 180 and 300 s and the result of each at its own exit. This shows what a delay costs.
- If the page was closed at either end, both ends come from the 1-minute OKX index candles, `resolvedBy:"okx-1m"`. A result stays open until OKX answers; only when OKX has no such candle is it `unresolved`. Unresolved records are listed but never counted.

### 6.4 Three separate records, never mixed

1. **Research:** entry at closeTime.
2. **Executable:** entry at closeTime + 60 s, only signals the phone showed in time.
3. **Actual:** the button "Bu işlemi açtım" (visible in SIGNAL and LATE) stores the time, the index at that moment and the chosen horizon. It can be taken back while the signal is open. The site works out the result; the user can correct it with "Kazandı", "Kaybetti", "İade" when MEXC paid differently.

Inside Research the live numbers are listed apart for all, Güçlü, Normal, Ahtapot and signals stopped by the calendar.

### 6.5 IndexedDB

Database `nexus`, stores `signals` (valid breaks), `breaks` (all other breaks, for the detectors), `settings`. Record: `id, ruleVersion, coin, side, strong, openTime, closeTime, lockedAt, late, gated, payout, breakEven, inputs{close, level, atrPrev, ext, volRatio, votes{…}, net, run, strength}, src, p0, entry, ladder{15,30,60,120,180,300}, h{10,30,60:{prob, zones, shown, exitTime, entry, exit, result, resolvedBy}}, trades[], det{…}`. Settings has "Kayıtları dışa aktar" (the share sheet on the phone, otherwise a file) and "İçe aktar" (every record is checked, merged by id, a settled result is never overwritten).

---

## 7. Screen

`design/nexus.html` is the approved design: same layout, order, colours, sizes, wording, bottom tabs on the phone and top links on wide screens. Take its CSS and markup as your starting point and split them into the files of section 2.

**Remove from it:** the preview strip with the state buttons; the `price()` simulation; the embedded sample data; the words "örnek" and "temsilî"; the Google Fonts link. **No sample number may survive into the site.** Unknown values show "–", never 0 and never a guess.

**Fonts and files:** load nothing from any third-party host. The user's network may block it, and a blocked font stylesheet delays the whole page. Self-host Geist (for example from the npm package `@fontsource-variable/geist`) with `font-display: swap`.

| Part of the design | Live source |
|---|---|
| Market cards | OKX swap last price; 24 h change = last price against the close 288 candles ago; volume = sum of v·c over the last 288 candles; sparkline = every 9th close of those |
| Three horizon buttons | chosen horizon, remembered on the device |
| Prediction cards | sections 4 and 6 |
| Rail "LONG bölgesi / SHORT bölgesi" | the two 48-candle levels and the live price |
| Chart | OKX candles; the last one moves with the live price; 5 min and 15 min (15 = three 5-minute candles aligned to UTC quarters); dashed 4-hour levels; a marker on each valid signal |
| Signal analysis, "Karar verenler" | last evaluation in SIGNAL, LATE, RESULT; provisional evaluation of the nearer level in WAIT, ARMED. Bars: ext×100 with mark at 30; number of agreeing voters×20 with mark at 20; run/3 with mark at 2/3; VR/2.4 with mark at 1.8/2.4; label score/8 with mark at 6/8 |
| "Dinleyenler" | Ahtapot: its score if the candle closed now and its settled live signals |
| "Kim itiyor?" | a card of its own under the analysis: the switch, sources and megabytes heard, one line per detector for the last five minutes, how many candidates have ended |
| Decision list | the five conditions, each true or false |
| Events | `data/events.json`, future events only, nearest first, at most 6; the news card stays in its "Kaynak bekliyor" state |
| Karne, "Geçmiş test" | `data/performance.json` only |
| Karne, "Canlı" | IndexedDB. Tabs inside: Araştırma, 1 dk sonra, İşlemlerim. Show the hit rate only from 30 settled records on; before that "Henüz az kayıt" and n/30. Show the progress n/370 and the number of independent 10-minute slots, because BTC and ETH often signal together |
| Connections panel | section 5.4 |
| Settings | payout; "Sesli uyarı" (off by default, unlocked by the tap that enables it: one short tone for ARMED, two for SIGNAL); export and import; help for the MEXC button |
| "MEXC’i aç", beside an open signal on an iPhone only | runs the user's own iOS shortcut named MEXC, which opens the app and nothing else. The first tap explains how to make it |
| Footer | the risk sentence, `RULE_VERSION` and the site version |

### 7.1 Turkish texts. Use them exactly.

| Situation | Text |
|---|---|
| LOADING | Geçmiş mumlar yükleniyor, {n}/1800 |
| STALE | Bağlantı koptu, tahmin durduruldu. Veri tazelenene kadar yön gösterilmez. |
| WAIT, upper level nearer | 5 dakikalık mum {level} üstünde kapanırsa ve şartlar tutarsa SHORT. {h} dakika içinde kırılma ihtimali {a}, geçerli sinyal ihtimali {b}. |
| WAIT, lower level nearer | 5 dakikalık mum {level} altında kapanırsa ve şartlar tutarsa LONG. {h} dakika içinde kırılma ihtimali {a}, geçerli sinyal ihtimali {b}. |
| WAIT, price beyond a level | Fiyat seviyenin ötesinde. Mum böyle kapanırsa: {provisional result, for example "SHORT, 5/5 şart, Güçlü" or "BEKLE, oynaklık yüksek"}. |
| ARMED | Hazırlan. Mum {s} saniye sonra böyle kapanırsa {side}, etiketi {Güçlü or Normal}. Kapanmadan girme. |
| Tendency | Eğilim {side}, %{p} ({words}) |
| Calendar event near | Haber saati: {title}, {HH:MM}. Yarım saat öncesinde ve sonrasında sinyal açılmaz. |
| EVENT | Haber saati: {title}, {HH:MM}. Sinyal vardı ama açılmaz. |
| SIGNAL, before the sentence | En iyi an. / Hâlâ açık. / Son dakikalar. + Olasılık %{p}. |
| Break but not valid, shown for 5 minutes after the close | Kırılım oldu ama şart tutmadı: {reason}. |
| SIGNAL, up break | Fiyat 4 saatlik tepenin üstünde kapandı ve şartların hepsi tuttu. Geri dönüş bekleniyor. |
| SIGNAL, down break | Fiyat 4 saatlik dibin altında kapandı ve şartların hepsi tuttu. Geri dönüş bekleniyor. |
| Lock line | Sinyal {HH:MM:SS}’te kilitlendi. Giriş endeksi {p0}, bitiş {HH:MM} |
| LATE | Giriş süresi doldu, yeni işlem açma. / {h} dakika için geç, {other} dakika hâlâ açık. |
| Trial | Deneme dönemi {n}/100. Dolana kadar parasız izle. |
| Stop light | Son 100 canlı sinyalde isabet %{x}, başabaşın altında. İşlem açma. |
| Payout gate | Kırılım var ama %{payout} kazanç oranında başabaş %{be}. Olasılık bunu geçmiyor. |
| RESULT | Tahmin doğru çıktı. / Tahmin yanlış çıktı. / Berabere, para iade. + Endeks {p0} iken {exit} oldu. |
| Reasons | mum seviyeyi az geçti / oynaklık yüksek / oylar aynı yönde değil / önceden itme yok / veri eski |

Numbers use `tr-TR` formatting, percent sign first (%64), BTC with 1 decimal and ETH with 2.

---

## 8. Silent detectors, "Kim itiyor?" (`js/detectors.js`, phase 4)

They run at the close of every break of 3.4 and every candidate of 3.9, signal or not, and store `TRAP`, `REAL` or `NONE` plus their raw numbers. **They never change a decision.** They listen only while the switch on the card is on (about 400 MB an hour; OKX alone was 260 and 331 MB an hour in two measured minutes), on sockets of their own (`js/listen.js`). A source counts from the moment since which it has been heard without a break. The notes are records of their own (`det-2.0.0|coin|closeTime`), settled like the others and never counted as signals. Their constants are guesses frozen before any data exists, `DET_VERSION = "det-2.0.0"`. Window = the candle [T-300 s, T] unless stated. "Push side" = taker buys for an up push, taker sells for a down push. Missing data gives NONE.

| Detector | TRAP | REAL |
|---|---|---|
| Yorgunluk (OKX swap trades). impact(w) = push × price change in w ÷ push-side notional in w | last 60 s notional >= 0.5 × (previous 240 s notional ÷ 4) and impact(last 60) <= 0.5 × impact(previous 240), the latter > 0 | impact(last 60) >= impact(previous 240) |
| Likidasyon (Bybit + OKX + Binance), notional of positions liquidated BY the push (shorts for an up break), against the mean 5-minute sum of the previous 60 min (needs 60 min of data) | sum >= 3 × mean and last 60 s <= 20% of the sum | sum >= 3 × mean and last 60 s >= 50% |
| Pozisyon (Bybit open interest in coin; the history of OKX does not answer a browser). d = ln(OI now ÷ OI 60 min ago) ÷ (standard deviation of its 5-minute log changes over the last 24 h × √12); needs 8 h of data | d <= -0.5, "Pozisyonlar kapanıyor" | d >= 0.5, "Yeni para giriyor" |
| Cüzdan (Hyperliquid trades). Push-side taker notional per wallet | largest wallet >= 40% of it, "Tek elden itme" | largest five wallets < 40%, "Kalabalık" |
| Spot (OKX spot against OKX swap), net = push × (taker buy - taker sell) ÷ total | swap net >= 0.10 and spot net <= 0 | spot net >= 0.10 |
| Emir defteri (OKX `books`): largest level within 0.30% ahead of the price, at least 5 × the median level there, alive for 10 s or more | shrinks by 80% while less than 20% of it traded | 60% or more of it traded |
| Tek borsa: 5-minute return of OKX against the median of Binance, Bybit, Coinbase | push × median <= 0.5 × push × OKX return | push × median >= 0.9 × push × OKX return |

Wallet addresses stay on the device, are shown shortened, and are never linked to a person. OKX has retired the book checksum: `prevSeqId` must equal the last `seqId`, otherwise the socket is opened again. In the UI group them: Likidite = Likidasyon + Tek borsa; Emir defteri; Türevler = Yorgunluk + Pozisyon + Spot; Cüzdan.

Pozisyon was tried on two years of Binance open interest (22 December 2026, 9,390 signals of the core rule): 10 minutes later TRAP was right 55.8%, REAL 55.1%, 30 minutes later 56.4% and 56.7%. No use was found.

A detector may be proposed to the user only when all are true: at least 30 days, at least 600 settled candidates, TRAP beats REAL by 6 points or more, and the sign is the same in both halves of the time and in both coins. Do not switch it on: a new rule version needs the user's consent and its own 30 silent days first.

---

## 9. `test.html`, the connection test

One big button "Testi başlat". It checks, for 60 seconds and in parallel: every WebSocket of 5.1 (time to open, time to first valid message, messages per second, longest silence, parse errors), every REST address (status, CORS result, rows, newest candle age), the clock offset, IndexedDB write and read, wake lock, and audio after a tap. It shows the MEXC index beside the OKX index and their average difference in percent.

Each row ends as Bağlı, Yavaş, Veri yok or Engelli, with a plain-language line at the top: "Site bu bağlantıda çalışır" when okxCandle, okxRest and one index source work; otherwise what is missing. The button "Raporu kopyala" copies a compact text report (no personal data; browser version, times and results only) that the user pastes back to you.

---

## 10. Security

- No key, token, password or personal data in the repository, the page or the logs. Ask for none.
- Content-Security-Policy meta tag: `default-src 'self'`; `script-src 'self'`; `style-src 'self' 'unsafe-inline'` (the bars need inline widths); `img-src 'self' data:`; `connect-src 'self'` plus exactly the hosts of 5.1. No inline scripts and no inline event handlers.
- Everything received from outside is text: use `textContent`, parse numbers with `Number`, reject what is not finite.
- The site never places an order and never links to an order form.

---

## 11. Phases. Finish one, prove it, open a pull request, stop, and wait for the user.

**Phase 1: engine and connection test.** Layout, `engine.js`, `config.js`, tests, `backtest.mjs`, `performance.json`, `test.html`, README in Turkish with the GitHub Pages steps for an iPhone.
Accepted when: `node --test` passes, both totals of 3.7 match exactly, with every exchange host blocked `test.html` throws no uncaught exception (the browser's own "connection failed" lines are normal) and shows each failure clearly.

**Phase 2: live site.** Feeds, states, locking, live settlement for the RESULT state, prediction cards, chart, analysis, events, and `store.js` with the `signals` and `settings` stores so that a reload keeps an open signal. Karne "Canlı" stays empty until phase 3. Start only after the user has pasted the `test.html` report; adapt to what it says. If the report shows okxRest as blocked, first build the `history.json` part of phase 5, otherwise the site would stay in LOADING.
Accepted when: a replay of the last 24 hours of the CSV through the real pipeline (mock sockets, accelerated clock) locks exactly the valid signals of that period in `expected-signals.csv`, once each; every state of 6.2 is reached in a test; screenshots at 360, 390, 768 and 1280 px show no sideways scroll and no overlap; no uncaught exception and no console output of our own; losing any single feed never blanks the page.
A visible replay is allowed only at `?replay=1`, under a permanent banner "Tekrar oynatma, canlı değil", and it must not write to the live stores.

**Phase 3: record and honest numbers.** The numbers of the unseen days, label, entry zones, tendency, calendar gate, stop light, silent Ahtapot, ladder, "Bu işlemi açtım", Karne "Canlı", export and import, sound, late settlement, MEXC button.
Accepted when: a reload in the middle of a signal keeps its countdown; the same candle never creates two records; a tie, an unresolved case and a resolved-later case are tested; imported duplicates change nothing.

**Phase 4: silent detectors** of section 8.
Accepted when: each has unit tests for TRAP, REAL and NONE on hand-made data, and a test proves that forcing any detector output leaves every decision unchanged.

**Phase 5: round-the-clock record on GitHub Actions.** Twice an hour: fetch OKX candles, run the same `engine.js`, settle on MEXC Min1 index candles, commit `data/live-record.json` and `data/history.json`. The site shows it as "7/24 kayıt", separate from the phone's record. If an exchange refuses GitHub's servers, print the status code, say so plainly and stop; do not look for a way around it. In the same phase, run once: all signals of `expected-signals.csv` settled on MEXC index candles instead of OKX closes, and report the difference to the user.

Telegram and a tablet recorder come later and are not part of this work.

---

## 12. Definition of done for every phase

1. All tests pass, and you ran them after your last edit. Put the real output in the pull request, never a claim.
2. You opened the pages in headless Chrome at 390 px and looked at the screenshots yourself.
3. No sample data, no "TODO", no dead code, no console output in the site.
4. The site version in `config.js` is raised, so the user can see on the phone that the update arrived.
5. A short Turkish message to the user: what works, what does not, what to tap next.
