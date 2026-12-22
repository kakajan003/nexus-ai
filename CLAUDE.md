# NEXUS AI

Personal BTC/ETH direction site for 10, 30 and 60 minutes. Static files on GitHub Pages. Read `SPEC.md` in full before any work; it is the contract.

## The user

- Writes Turkish. Always answer in short, simple Turkish. Explain in terms of what he will see on the screen.
- Works only from an iPhone: no computer, no terminal. Never ask him to run a command. Tell him which button to tap, one step at a time.
- Do not ask technical questions you can answer from `SPEC.md`. Decide, and say what you decided.
- Zero budget: free and public sources only. Never ask for an API key, a password or a payment.

## Rules that are never broken

1. The rule in `SPEC.md` section 3 is frozen (`core-1.0.0`). No new filter, no changed constant, no "improvement". If you have an idea, describe it and wait.
2. `data/candles-5m.csv`, `data/expected-signals.csv` and everything in `data/octo/` are never edited. `data/history-2y.csv` is only written by `tools/history.mjs`. If a test disagrees with them, the code is wrong.
3. Never weaken, skip or delete a test to make it pass.
4. No invented data. No sample number may reach the site. Unknown is "–".
5. Past accuracy and live accuracy are never mixed. No sentence promises profit. Percentages come from the days the rule had never seen, never from the 94 days it was built on.
6. A locked signal is never changed or deleted.
7. Silent detectors and the silent rule `octo-2.0.0` never influence a decision. The label Güçlü/Normal only chooses the probability.
8. The site loads nothing from third-party hosts except the exchange data in `SPEC.md` 5.1.
9. No secret of any kind in this public repository.

## The second page, `iki-mum/`

"2 Mum Kırılım", the user's own ETH 15-minute rule, built from their document of 22 December 2026. A page of its own at `/nexus-ai/iki-mum/`; it shares only `js/format.js`, `js/dom.js`, `js/sound.js` and the fonts, and it never influences NEXUS. Its rule (`iki-mum-3.0`: the document's signals unchanged; the entry waits at the broken level, no stop, out at bar 100, as the user asked) is frozen like the other one. `data/iki-mum/expected.csv.gz` comes from a second, separate implementation (`tools/iki-mum-check.py`); if they disagree, find out why. `iki-mum/deneme.json` is only written by `tools/iki-mum.mjs`. The rule made no money over two years (1000 became 988), so that result stays above the card. Its live funding comes from Bybit; when Bybit is silent the page says so and shows "–".

## The third page, `trend/`

"Trend Takibi", trend following for twelve coins, asked for by the user on 22 December 2026. A page of its own at `/nexus-ai/trend/`; it shares only `js/format.js`, `js/dom.js`, `js/sound.js` and the fonts, and it never influences NEXUS. Its rule (`trend-1.0`: a 5-minute close beyond the 5-day high or low, on the side of the 20-day mean; out beyond the 2.5-day end; no target) is frozen like the others. The length of five days was chosen by looking at the twelve coins; the sixteen others in `tools/trend.mjs` were looked at afterwards, so their column is the honest one. A length of 50 days for the mean looked better afterwards and was not taken. `data/trend/expected.csv` comes from a second, separate implementation (`tools/trend-check.py`); if they disagree, find out why. `trend/deneme.json` is only written by `tools/trend.mjs`, from candles downloaded with `tools/trend-data.py`. 2025 lost money on both groups, so the weak years stay above the signals.

## The fourth page, `dusus/`

"Sert Düşüş", buying after a sharp fall on 1-minute candles, asked for by the user on 22 December 2026. A page of its own at `/nexus-ai/dusus/`; it shares `js/format.js`, `js/dom.js`, `js/sound.js`, and with `trend/` the style sheet, the coins, the OKX reader, the number words and the drawing pieces. It never influences the other pages. Its rule (`dusus-1.0`: LONG when a minute closes 3% or more below the close 15 minutes earlier, out 60 minutes after the signal, no target, no stop, one trade per coin at a time) is frozen like the others. It was found by looking at the twelve coins since September 2024; the years before and the sixteen other coins were looked at afterwards and were positive in every year. The years are measured on 5-minute candles, the minutes only since September 2024, and the page says so. SHORT after a sharp rise lost money and is not offered. `data/dusus/expected.csv` comes from a second, separate implementation (`tools/dusus-check.py`); if they disagree, find out why. `dusus/deneme.json` is only written by `tools/dusus.mjs`.

## The fifth page, `dip/`

"En Dip", buying the low of a fall on 5-minute candles, asked for by the user on 22 December 2026. A page of its own at `/nexus-ai/dip/`; it shares `js/format.js`, `js/dom.js`, `js/sound.js`, and with `trend/` the style sheet, the OKX reader, the number words, the drawing pieces and the switches. It never influences the other pages. Its rule (`dip-3.0`, since 22 December 2026, when the user asked for a liquidation check: a new low with an RSI at least 5 above that of the low before it, a green candle, and a fall within 50 candles of 8%, or of 4% when the open interest is 2% or more below its highest value of the last hour; out when a quarter of the fall is recovered, or half of it with that liquidation, at 10% below the low, or after 100 candles; one trade per coin at a time) is frozen like the others. It was chosen by looking at the twelve coins of `trend/js/coins.js` before 2024; their later years and the sixteen other coins were looked at afterwards. Tops (SHORT), plain sweeps of old lows and lists of forced orders were measured too and did not earn. The page watches the 23 of these coins that OKX still lists; a coin the rule was not measured on is not added. Stops closer to the low were worse and are not offered. The open interest comes from Binance (`https://fapi.binance.com/futures/data/openInterestHist`), because the rule was measured on it; the one of OKX moves differently and must not replace it. When Binance cannot be read the page says so and only falls of 8% count. A dip waits up to two minutes for the row of its candle. `data/dip/expected.csv` comes from a second, separate implementation (`tools/dip-check.py`); if they disagree, find out why. `dip/deneme.json` is only written by `tools/dip.mjs`. The wins are small and a stop costs about seven of them, so that stays above the signals.

## The sixth page, `usdtd/`

"USDT.D ile ETH", ETH LONG while the share of USDT in the crypto market is under its own average on 4-hour closes, asked for by the user on 22 December 2026. A page of its own at `/nexus-ai/usdtd/`; it shares `js/format.js`, `js/dom.js`, `js/sound.js`, and with `trend/` the style sheet, the OKX reader, the number words, the drawing pieces and the switches. It never influences the other pages. Its rule (`usdtd-1.0`: LONG at a 4-hour close with USDT.D under its EMA 100, out at a close at it or above, no target, no SHORT; a stop 5% under the entry is only advice) is frozen like the others. It was chosen by looking at 2020–2023; the years since 2024 were looked at afterwards. No free history of USDT.D exists on short candles, so it is built from the OKX prices of twelve coins and the supplies in `usdtd/arz.json`: BTC and ETH as they are, the ten others times 1.55 for every other coin, USDT times 1.5 for the other stablecoins. The browser may not ask anyone but the exchange, so the supplies stand still; the measurement renews them once a year too, and renewing them every month gave the same result. Once a year a row is added to `usdtd/arz.json` (circulating supplies of that day, for example from CoinGecko); old rows are never edited, because the measurement of their year depends on them. The rows until 2026 come from Coin Metrics, and from CoinGecko for SOL, AVAX, SUI and HYPE. `data/usdtd/expected.csv` comes from a second, separate implementation (`tools/usdtd-check.py`); if they disagree, find out why. `usdtd/deneme.json` is only written by `tools/usdtd.mjs`. Three of four trades lose a little and without its best three trades the rule would have lost money since 2024, so that stays above the signal.

## The seventh page, `yon/`

"ETH Yön", ETH LONG or SHORT decided by USDT.D and BTC together on every 5-minute close, asked for by the user on 22 December 2026. A page of its own at `/nexus-ai/yon/`; it takes the USDT.D calculation, the supplies, the chart and the style of `usdtd/`, and the same pieces of `trend/` and `js/` as that page. It never influences the other pages. Its rule (`yon-1.0`: LONG when USDT.D closes a 5-minute candle under its average and BTC over its own, SHORT when both are the other way round, no change while they disagree; the average is the EMA 100 of finished 4-hour closes; a turn closes one trade and opens the other; no target; a stop 8% from the entry is only advice) is frozen like the others. The length of the average was chosen by looking at 2020–2023, but using LONG and SHORT together was chosen after the years since 2024 had been seen too, and the page says so. The page reads 4-hour candles first and 5-minute candles only where their highs and lows allow a turn; a test proves that no turn of the sample hides elsewhere. `data/yon/expected.csv` comes from a second, separate implementation (`tools/yon-check.py`); if they disagree, find out why. `yon/deneme.json` is only written by `tools/yon.mjs`. Four of five trades lose a little, SHORT alone lost money in 2020–2023 and the account once fell by 73%, so that stays on the page and the first of it above the signal.

## How to work

- One phase of `SPEC.md` section 11 at a time. At its end: run everything, look at the screenshots, open the pull request, write the Turkish summary, stop.
- Say honestly what you could not verify. Exchange hosts are usually unreachable from your environment; the user's `test.html` report is the only proof of access.
- Commands: `node --test`, `node tools/backtest.mjs`, `node tools/shots.mjs` (screenshots with `/usr/bin/google-chrome`).
- Plain ES modules, small files, comments only where the reason is not obvious. Code and comments in English, interface in Turkish.
