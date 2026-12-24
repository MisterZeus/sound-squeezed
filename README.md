# Sound, Squeezed

A scrollable, interactive web page that follows a sound through the
[Opus](https://opus-codec.org/) codec, one step at a time, in plain English. It
runs the real Opus encoder and decoder in the browser. Sibling to
[Colour Dots](https://github.com/MisterZeus/colour-dots) and
[Helpful Noise](https://github.com/MisterZeus/helpful-noise).

The music path (sections 1 to 9), what goes wrong and how it's fixed (10 and 11), the speech path (12 to 14), stereo (15), a blind test (16), and the playground are built. See
[PLAN.md](PLAN.md) for the rest. It's at <https://greeky.org/sound-squeezed/>.

No build step for the page. ES modules need HTTP, so to run it locally:

```sh
python3 -m http.server
# then open http://localhost:8000
```

## Code layout

| File | Role |
|---|---|
| `js/main.js` | What each section starts with |
| `js/codec.js` | Loads `opus.wasm`; squeezes sounds, and reads what the codec noted |
| `js/away.js`, `js/away-worker.js` | Runs the codec, and makes the music, on another thread, so that sliders stay free |
| `js/model.js` | Single stages of Opus on their own: biggest pitches, loudness only, pulses |
| `js/demo.js`, `js/sound-demo.js` | Shared by all sections: controls, versions, playing, the reader's own sound |
| `js/sections.js` | Sections 1 to 7 |
| `js/range-demo.js` | Section 8: the toy range coder |
| `js/packet-demo.js` | Section 9: the packet, byte by byte |
| `js/repair-sections.js` | Sections 10 and 11: lost packets, and smeared hits |
| `js/speech-sections.js`, `js/speech-model.js` | Sections 12 to 14: the speech path, and a small copy of its first guess |
| `js/stereo-section.js` | Section 15: stereo |
| `js/blind-test.js` | Section 16: a blind listening test |
| `js/playground.js`, `js/ogg.js` | The playground, its links, and `.opus` files |
| `js/address.js` | The address bar, and staying put after a refresh |
| `js/charts.js` | Drawing helpers |
| `js/sounds.js`, `js/player.js` | The sounds; playing and recording |
| `js/hero.js` | The wave in the header |
| `js/controls.js`, `js/abbr-tips.js`, `js/csp-report.js` | Shared with Colour Dots and Helpful Noise |
| `opus.wasm` | Opus, built by `tools/opus/build.sh` |
| `js/opus-plain.js` | The same, as plain JavaScript, for browsers with WebAssembly off. Built, not edited |

## Rebuilding Opus

`opus.wasm` is libopus 1.6.1 with a small patch, `tools/opus/trace.patch`, that
notes what the codec does with each slice (`tools/opus/trace.h`). The patch
doesn't change what Opus writes. It only needs rebuilding if you change something in `tools/opus/`:

```sh
sudo apt install clang lld binaryen   # once
sh tools/opus/build.sh
```

## Checks

`tests/check.py` tests the codec and every section in Chrome, at four widths.

```sh
pip install playwright        # once; it uses the Chrome you already have
python3 tests/check.py        # all of them
python3 tests/check.py holes  # only checks with "holes" in their name
```

It can't judge how anything sounds, and it only tries Chrome. Test on a real
phone too.

## Licence

[Mozilla Public License 2.0](LICENSE), apart from `opus.wasm` and `js/opus-plain.js`, which are
built from Opus and keep its [own licence](tools/opus/COPYING) (BSD). The voice in `sounds/` is
in the public domain; its source is in [PLAN.md](PLAN.md).
