# NEXUS AI

Personal BTC/ETH direction site for 10, 30 and 60 minutes. Static files on GitHub Pages. Read `SPEC.md` in full before any work; it is the contract.

## The user

- Writes Turkish. Always answer in short, simple Turkish. Explain in terms of what he will see on the screen.
- Works only from an iPhone: no computer, no terminal. Never ask him to run a command. Tell him which button to tap, one step at a time.
- Do not ask technical questions you can answer from `SPEC.md`. Decide, and say what you decided.
- Zero budget: free and public sources only. Never ask for an API key, a password or a payment.

## Rules that are never broken

1. The rule in `SPEC.md` section 3 is frozen (`core-1.0.0`). No new filter, no changed constant, no "improvement". If you have an idea, describe it and wait.
2. `data/candles-5m.csv` and `data/expected-signals.csv` are never edited. If a test disagrees with them, the code is wrong.
3. Never weaken, skip or delete a test to make it pass.
4. No invented data. No sample number may reach the site. Unknown is "–".
5. Past accuracy and live accuracy are never mixed. No sentence promises profit.
6. A locked signal is never changed or deleted.
7. Silent detectors never influence a decision.
8. The site loads nothing from third-party hosts except the exchange data in `SPEC.md` 5.1.
9. No secret of any kind in this public repository.

## How to work

- One phase of `SPEC.md` section 11 at a time. At its end: run everything, look at the screenshots, open the pull request, write the Turkish summary, stop.
- Say honestly what you could not verify. Exchange hosts are usually unreachable from your environment; the user's `test.html` report is the only proof of access.
- Commands: `node --test`, `node tools/backtest.mjs`, `node tools/shots.mjs` (screenshots with `/usr/bin/google-chrome`).
- Plain ES modules, small files, comments only where the reason is not obvious. Code and comments in English, interface in Turkish.
