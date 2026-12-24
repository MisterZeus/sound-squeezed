# CLAUDE.md

Sound, Squeezed is a scrollable, interactive page that explains the Opus codec. Read
[PLAN.md](PLAN.md) for the sections, decisions and milestones, and record new
decisions there. [README.md](README.md) has the code map.

- No build step for the page. Serve the folder (`python3 -m http.server`); ES modules don't load from `file://`.
- Style, controls and conventions follow MisterZeus/helpful-noise and MisterZeus/colour-dots. Keep `abbr-tips.js`, `address.js`, `csp-report.js` and `controls.js` in step with them.
- Show the real codec's own numbers wherever possible. Where a demo uses a simplified copy (`js/model.js`), the text must say so.
- `trace.h` and `readTrace()` and `readSpeech()` in `js/codec.js` must list the same fields in the same order. After changing anything in `tools/opus/`, run `build.sh`, which makes both `opus.wasm` and `js/opus-plain.js`. They must give identical results.
- Check facts about Opus against RFC 6716, and link the section in "The technical bit".
- Main text in plain English; real terms, numbers and links go in the fold-outs. British spelling, short sentences. Explain terms with `<abbr title>`.
- The page has a strict Content-Security-Policy: no inline styles or scripts in HTML. `wasm-unsafe-eval` is there for Opus.
- Every chart says what its height means (`side` in `js/main.js`). Loudness charts share one scale: use `heightOf` and `loudnessAxis`.
- Everything is 48,000 Hz, and one channel except in section 15.
- Slow work goes to the worker (`js/away.js`) or into a `piece()`. Call `opus()` and `piece()` only in `compute()`.
- Anything that moves needs a way to stop it and stays still under `prefers-reduced-motion`. Nothing plays until tapped.
- Readers' sounds stay on their device and aren't kept.
- A new module needs a `modulepreload` line in `index.html`. Load anything slow in `arrive()`, never while the page loads.
- Run `python3 tests/check.py` before pushing. Add a check with each new feature.
