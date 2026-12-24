# Sound, Squeezed: Project Plan

A scrollable, interactive web page that follows one sound through the Opus codec,
from the raw wave to a packet of bytes, and explains each step in plain English.

> Status: live, 2026-12-23. Sections 1 to 16 and the playground are built, and 1 to 14 have been
> tried in Firefox on a real phone. All the planned sections are done.

Planned address: <https://greeky.org/sound-squeezed/>. Sibling to
[Colour Dots](https://github.com/MisterZeus/colour-dots) and
[Helpful Noise](https://github.com/MisterZeus/helpful-noise), whose style and
conventions it follows.

## 1. Goals

- **Follow one sound.** Each section takes over where the last one stopped.
- **The real thing.** Genuine Opus, with its own numbers on show.
- **Hear every step.** Nearly every section can be played, with and without its step.
- **Plain English first.** A bit more technical than its siblings, but the real terms,
  figures and links to the standard stay in a fold-out, "The technical bit".
- **No build step** for the page, and **works on a phone first.**

## 2. Non-goals

- A guide to writing an Opus decoder. RFC 6716 is that.
- Comparing Opus with MP3, AAC and others.
- Taking whole files apart. [Oggrok](https://greeky.org/Oggrok/) does that.

## 3. Decisions

| Question | Decision |
|---|---|
| Name | Sound, Squeezed |
| Order | Music path first, start to finish. Speech path later |
| Depth | Plain main text, with an optional fold-out in each section |
| Codec | libopus 1.6.1 (the release, not a development snapshot), as WebAssembly |
| Sounds | Music made in code, a public-domain voice, the reader's own file or microphone |
| Channels | One, until the stereo section |
| Accent colour | Blue (Colour Dots is red, Helpful Noise is teal) |
| Header | A long wave is squeezed into a small packet, once, with a Replay button |
| Licence | Mozilla Public License 2.0. Opus keeps its BSD licence |

## 4. Page structure

### Built

1. **A lot of numbers.** What raw sound costs, and what Opus makes of it.
2. **Slices.** Slice length against delay and quality.
3. **Sound into pitches.** Keep 5% of the pitches, or 5% of the samples.
4. **The loudness of each band.** Hear the 21 loudnesses alone, as noise.
5. **Sharing out the bits.** Real bits per band, slice by slice.
6. **A band made of pulses.** Pulses, patterns and the bits to name one.
7. **Filling the holes.** The real decoder, with filling on and off.
8. **Squeezing out the last drops.** A range coder small enough to watch.
9. **The packet.** Every byte of a real packet, coloured by its use.
10. **Lost packets.** Drop some, and hear Opus cover the gaps.
11. **Smeared hits.** Why sudden sounds need short pieces, with slow motion.
12. **Two codecs in one.** The speech path, the music path, and both at once (hybrid).
13. **Guess the next sample.** Send only the mistakes. How far to look back is a slider.
14. **Voices repeat.** Reuse the last cycle of the voice, inside the real decoder.
15. **Two sides.** Stereo: what left and right share, what differs, and when Opus stops sending the difference.
16. **How low can you go?** A blind test, to find the bitrate where the reader stops hearing a difference.
- **Playground.** Every setting, both paths, links, `.opus` downloads.

### To come


## 5. Technical notes

- **The build** (`tools/opus/build.sh`) uses plain clang and wasm-ld, with a tiny
  stand-in for the C library in `shim/`. Sines and logarithms come from the
  browser's `Math`. 373 KB, about 160 KB as sent. No SIMD yet: 8 seconds of
  sound takes about 0.15 seconds to squeeze on a desktop.
- **The patch** (`trace.patch`) only takes notes, from the encoder (the pitches before
  rounding) and the decoder (what it read, and how far it had got). The exception is
  `nofill`, which makes the decoder leave empty bands empty, for section 7. It turns off both
  folding and anti-collapse, which would otherwise fill the holes on sudden hits.
- **Checked against another Opus.** On 2026-12-23, packets made here were decoded with
  libopus 1.4. The output matched ours to within 0.00000015.
- **Section 3 and 4** use Opus's own transform (`to_pitches`), without the encoder's
  other preparation. Sections 4 and 6 use simplified copies of one stage, in `model.js`.
- **Chart heights.** Every chart has a label above it for what its height means, and numbers up
  the side. Loudness charts (sections 3, 4 and 7, and the playground) share one scale, 0 to
  -100 dB, where 0 is about the loudest a single pitch can be. Section 7's numbers come from inside
  the codec, so its scaling and pre-emphasis are undone first (`codecExtra`).
- **Section 6's chart** zooms to the real shape, for each band and moment. Pulses more than
  1.5 times taller than it are cut short, with an arrow. Heights are shares of the band's
  whole strength, which is how Opus codes a shape.
- **Section 7's three colours.** Blue was sent. Orange is folding, in bands or parts of bands with
  no pulses. Green is anti-collapse, in slices cut into short pieces, where it can reach low bands.
  Until 2026-12-23 both kinds were orange, which looked as if Opus filled holes everywhere, and
  leftover memory showed as "sent" above the highest band.
- **Section 10** uses the decoder's own concealment, which the standard leaves open. Measured on the
  music: the first lost slice keeps its loudness within about 1 dB, each later one is some 4 dB
  quieter, and after 100 ms it changes to noise. The wave itself doesn't match the real one.
- **Section 11's switch** (`nocut`) turns off the encoder's short blocks and its per-band
  time-against-pitch trade, for "Never cut". Ten to five milliseconds before a tap, that leaves about
  -30 dB of noise, against about -88 dB with cutting on.
- **"Speech path" means SILK alone.** Asked for speech, the encoder still switches to hybrid unless the
  highest pitch is held to 8,000 Hz. Until 2026-12-23 the playground's Speech setting did that at
  16 kb/s and up.
- **Section 12's comparison** is the plain wave error on the voice, checked by
  `paths_differ_as_the_text_says`. It isn't a listening test, and the text says so.
- **The original on band charts** (section 12, playground) is a grey bar behind the coloured one (`bandBars`).
  It was a line on top until 2026-12-23, which looked like a level meter's peak marker, jumping for no reason.
- **Squeezing happens in a worker** (`away-worker.js`). `opus()` in `sound-demo.js` throws `NotYet` when a
  sound isn't ready; `settle()` has it squeezed and runs `compute()` again. So call `opus()` only in `compute()`.
  Before 2026-12-23 it ran on the page's own thread, and sections with several squeezes made sliders stick.
- **Section 15** is the only one with two channels. A stereo sound is one channel (the mix) with a `sides`
  property, so every other section can still use it. The encoder drops to one channel at about 17 kb/s, and stops
  sending the difference from a band that rises with the bitrate: 9 at 20 kb/s, 10 at 32, 15 at 64, 21 at 160.
- **Section 16, the blind test** (`blind-test.js`), follows Helpful Noise's: eight goes a level, and two wrong ends it,
  so guessing passes 9 times in 256. Bitrates are `LEVELS`, 6 to 128 kb/s, starting at 12. The first two
  are an easy start for the voice, which is already hard at 16. 128 is where Xiph.Org calls stereo music
  "pretty much transparent". The chart stays empty until a level is done, and always shows both sounds, so nothing gives
  X away. Loudness is matched by power over the whole sound, by turning the louder one down. X can only be answered
  once it has played, and nothing plays until both sounds for that level are ready.
  Answering doesn't change which sound is chosen (since 2026-12-24), so X can carry on as the new X. It's swapped
  even when it's the same sound, because not swapping would give it away. A double-tap counts as one answer.
- **Switching sounds** (`player.js`, the same in Helpful Noise). Switches are true crossfades (since 2026-12-24): the old sound's
  fade out mirrors the new one's fade in, both start on the same exact sample, and each
  crossfade finishes before the next starts. Quicker taps replace the one that's waiting. `switching_is_seamless` swaps a tone for itself and listens for anything that isn't the tone.
- **Performance review, 2026-12-24.** Measured in Chrome at a quarter of a desktop's speed, 390 px wide:
  - Loading: 227 KB compressed, of which Opus is 160. First text at 0.8 s with 1.6 Mb/s and 150 ms delay. Nothing runs when idle.
  - The page shifted by 0.18 as the header's wave arrived. Its space is now reserved.
  - Playing woke the page 60 times a second. Now it's about 10, and each drawing lays the page out once.
  - Dense waves are drawn as thin bars (`wave`). As jagged lines they kept section 10 busy 85% of the time; now 36%.
  - The music is made in the worker, and section 3 sorts its samples once instead of at every step of its slider.
  - Left alone: about 110 MB of sounds and results are kept once every section has been visited (`recent` holds 24).
- **Section 13** is a simplified copy (`speech-model.js`): it guesses from the original samples.
- **Section 14** is the real decoder. `Speech` in `trace.h` holds the finished voice and what was left
  after each guess, at 16,000 samples a second or fewer. They're turned up by one shared amount.
  One chart shows only what's playing. Until 2026-12-24 there were two at once, which was hard to follow.
- **The taps** all land 17 to 19 ms into a slice. At first they were spread about, and those near the
  start of a slice had puffs that showed on the chart but couldn't be heard.
- **Section 4** rounds the average level of each band's pitches, so all bands share the
  grey lines across the chart. Opus rounds a band's total, less a fixed amount per band.
- **Section 6** leaves out spreading and band splitting, and says so.
- **Section 9's colours** go by how far the decoder had read after each stage. A range
  coder has no exact borders, so each byte gets the colour of its main use.
- **Without WebAssembly.** NoScript and some security settings take it away, even where
  scripts are allowed. Then `js/opus-plain.js` loads instead: the same build of Opus,
  translated to plain JavaScript by Binaryen's `wasm2js`. Its packets are identical.
  It's 173 KB as sent, and only loads when needed. On a desktop, 8 seconds of
  sound takes about half a second to squeeze, against 0.06 with WebAssembly. With the
  browser's JIT compiler off too, expect 5 seconds or more.
- **Early taps.** Tapping Play before the sound is ready waits, then plays.
- **The address bar and refreshing** (`js/address.js`, the same file in all three
  sibling projects). The address holds the playground's settings only while the playground is on
  screen. A refresh returns to the same section and place; only a link opened afresh jumps to the
  playground. Browsers can't restore the place themselves, as the demos are built while the page loads.
- **Speed.** Sliders wait 90 ms for the reader to pause before squeezing again, and the
  last six results are kept. If a phone stutters, move the codec to a Web Worker.
- **Security policy.** WebAssembly needs `'wasm-unsafe-eval'` in the page's CSP. It
  allows compiling WebAssembly, not running text as JavaScript.

## 6. The voice

`sounds/voice.flac` is LJ001-0005 from the
[LJ Speech Dataset](https://keithito.com/LJ-Speech-Dataset/): Linda Johnson reading for
LibriVox. Text and audio are both marked public domain. It's stored at 22,050
samples a second, so it holds nothing above 11,025 Hz. Taken from the copy in
the coqui-ai/TTS test data on GitHub. The words: "the invention of movable metal letters in the middle of the fifteenth
century may justly be considered as the invention of the art of printing."

## 7. Milestones

| # | Milestone | State |
|---|---|---|
| 1 | Opus in the browser, with notes | Done |
| 2 | Sections 1 to 9 | Done |
| 3 | Playground | Done |
| 4 | Listen to every section on a phone, adjust, **publish** | Sections 1 to 9 done |
| 5 | Speech path and hybrid (sections 12 to 14) | Done |
| 6 | Lost packets and smeared hits | Done |
| 7 | Stereo (section 15) and a performance review | Done |
| 8 | Entry on greeky.org, final copy edit | Done |

## 8. Checked by ear

On 2026-12-24, on a phone with headphones:

- As written: sections 2 (short slices are rougher), 3 (1% of pitches carry the tune), 4 (a whisper
  with some words left) and 13 (words in the mistakes).
- Section 7: filling the holes is only a little crisper, so the text says that.
- Section 10: silent gaps click and covered ones warble. The text now mentions both.
- Section 12: speech is clearer at 12 kb/s, but both paths sound good on the voice at 32.
- Section 11: some taps showed on the chart but couldn't be heard, in every version. The first tap after
  Play was lost in the fade in, so playing now starts early enough for the fade to be over by the
  moment shown. The chart also allows for the delay of wireless headphones, where the browser
  gives it (`first_tap_is_heard`). A USB-C headphone adapter dozing off in the silences may also be to
  blame, so a hum at -60 dB, nearly all below 100 Hz, plays beside every sound (`silence_is_never_empty`).
  It has to be that strong to survive a phone turned well down. Heard again with both changes: every tap
  comes through, on wired headphones through the adapter.
