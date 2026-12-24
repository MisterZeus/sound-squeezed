// Section 16: a blind test, to find where Opus stops being told from the original.
// Based on Helpful Noise's blind-test.js.
//
// A is the original, B is Opus, and X is secretly one of them. A level is GOES
// tries at one bitrate. LIMIT wrong ends it, and passing it moves on to the next.
// Nothing on the page may give X away: the chart stays empty until a level is
// done, and then always shows both sounds.

import { toPitches } from "./codec.js";
import { bandAxis, bandBars, decibels, heightOf, loudnessAxis, prepare, text } from "./charts.js";
import { bandLengths, bandSize } from "./model.js";
import { opus, piece, SoundDemo } from "./sound-demo.js";
import { MENU, soundKey, soundNow } from "./sounds.js";
import { power, turnedUp } from "./speech-model.js";

export const LEVELS = [6, 8, 12, 16, 24, 32, 48, 64, 96, 128];
const GOES = 8, LIMIT = 2;
const DOUBLE_TAP = 400;  // ms: a second tap this soon after an answer isn't about the new X
const ROWS = { wide: "Music", taps: "Taps", voice: "Voice", own: "Your sound" };

const mixOf = sides => (sides.length === 1 ? sides[0] : sides[0].map((v, i) => (v + sides[1][i]) / 2));

export class BlindTest extends SoundDemo {
  build(stage) {
    super.build(stage);
    const listen = this.$(".versions");
    listen.ariaLabel = "Which sound to hear";
    this.listen = [["a", "A: original"], ["b", "B: Opus"], ["x", "X: mystery"]].map(([name, label]) => {
      const b = this.button(listen, label, () => this.hear(name));
      b.dataset.hear = name;
      return b;
    });
    const box = document.createElement("div");
    box.className = "answer";
    box.innerHTML = `
      <p>Which one is X?</p>
      <div class="versions" role="group" aria-label="Your answer"></div>
      <ol class="score" aria-label="Your answers at this level"></ol>
      <p class="verdict" role="status"></p>`;
    listen.after(box);
    this.verdict = this.$(".verdict");
    for (const name of ["a", "b"]) {
      this.button(box.querySelector(".versions"), `X is ${name.toUpperCase()}`, () => this.answer(name)).dataset.answer = name;
    }
    this.button(box.querySelector(".versions"), "Restart level", () => {
      this.restart();
      this.tell("Level restarted.");
    });
    this.$(".score").replaceChildren(...Array.from({ length: GOES }, () => document.createElement("li")));
    // Beside the answers, not under all the controls: it's needed all the time.
    listen.after(this.playButton.parentElement);
    const title = document.createElement("p");
    title.className = "best";
    title.textContent = "The highest bitrate where you could tell";
    this.$(".readout").before(title);
    this.best = {};  // the highest level passed, for each sound
    this.hearing = "a";
    this.restart();
  }

  // --- the three sounds ----------------------------------------------------------

  /** Stereo if the sound is, and with Opus left to choose its own path, as it would in real use. */
  compute({ sound, bitrate }) {
    const whole = soundNow(sound), stereo = !!whole.sides, key = soundKey(sound);
    const original = stereo ? whole.sides : [whole];
    const made = opus(sound, { bitrate: bitrate * 1000, mode: "auto", stereo });
    const opened = stereo ? made.samples : [made.samples];
    // People can tell by loudness alone, so the louder one is turned down to match.
    const total = sides => sides.reduce((sum, s) => sum + power(s), 0);
    const ratio = Math.sqrt(total(original) / (total(opened) + 1e-12));
    const turn = (sides, by) => (by < 1 ? sides.map(s => turnedUp(s, by)) : sides);
    return {
      key: `${key} ${bitrate}`,
      versions: { a: turn(original, 1 / ratio), b: turn(opened, ratio) },
      pitches: {
        a: piece(`pitches ${key}`, () => toPitches(whole)),
        b: piece(`blind pitches ${key} ${bitrate}`, () => toPitches(mixOf(opened))),
      },
    };
  }

  /** Whether A and B are the ones for the settings shown. */
  get fresh() { return this.result?.key === `${soundKey(this.state.sound)} ${this.state.bitrate}`; }

  samples() { return this.result.versions[this.hearing === "x" ? this.x : this.hearing]; }

  send(starting = false) {
    this.starting ||= starting;
    if (!this.fresh) return this.tell("Getting the next sound ready…");  // settle() sends it when it is
    if (this.hearing === "x") this.heardX = true;
    super.send(this.starting);
    this.starting = false;
  }

  hear(name) {
    this.hearing = name;
    this.carriedOn = 0;
    if (this.playing) this.send(); else if (!this.waiting) this.play();
    this.schedule();
  }

  stop() {
    this.starting = false;
    super.stop();
  }

  // --- the test ------------------------------------------------------------------

  tell(words) { this.verdict.textContent = words; }

  /** Pick a new X. The reader stays on whichever sound they chose, so X may carry straight on as the new one. */
  next() {
    this.x = Math.random() < 0.5 ? "a" : "b";
    this.heardX = false;
    this.carriedOn = this.hearing === "x" ? performance.now() : 0;
    // Swap even if X is the same as before: not swapping would give it away.
    if (this.playing && this.hearing === "x" && this.fresh) this.send();
    this.schedule();
  }

  restart() {
    this.answers = [];
    this.over = false;
    this.tell("");
    this.next();
  }

  answer(name) {
    if (this.over) return this.tell("This level is finished. Press Restart level, or choose another bitrate.");
    if (performance.now() - this.carriedOn < DOUBLE_TAP) return;
    if (!this.heardX) return this.tell("Listen to X first.");
    const { bitrate, sound } = this.state, key = soundKey(sound), right = name === this.x;
    const was = `${right ? "Right" : "Wrong"}: X was ${this.x.toUpperCase()}.`;
    this.answers.push(right);
    const wrong = this.answers.filter(v => !v).length, passed = this.answers.length >= GOES && wrong < LIMIT;
    if (passed) this.best[key] = Math.max(this.best[key] ?? 0, bitrate);
    if (passed || wrong >= LIMIT) this.last = { key, bitrate, pitches: this.result.pitches };
    if (wrong >= LIMIT) {
      this.over = true;
      this.tell(`${was} That's ${LIMIT} wrong at ${bitrate} kb/s, so you may be guessing. The chart shows what Opus changed.`);
    } else if (passed) {
      const well = `${was} ${GOES - wrong} out of ${GOES}, so you can very likely tell at ${bitrate} kb/s.`;
      const harder = LEVELS.find(v => v > bitrate);
      if (harder) {
        this.state.bitrate = harder;
        this.controlFor.bitrate.sync();
        this.restart();
        this.tell(`${well} Now try ${harder}.`);
        this.settle();
        return;
      }
      this.over = true;
      this.tell(`${well} That's the last level!`);
    } else this.tell(`${was} Now there's a new X.`);
    this.next();
  }

  /** A new sound or bitrate is a new test. Volume and moment aren't. */
  changed(key) {
    if (key === undefined) {  // Reset
      this.best = {};
      this.last = null;
      this.hearing = "a";
    }
    if (key !== "volume" && key !== "at") this.restart();
    super.changed(key);
  }

  offerOwn() {
    if (this.state.sound === "own") this.restart();
    super.offerOwn();
    this.schedule();
  }

  async settle() {
    await super.settle();
    if (this.fresh && this.verdict.textContent.startsWith("Getting")) this.tell("");
  }

  // --- drawing ---------------------------------------------------------------------

  draw() {
    for (const b of this.listen) b.setAttribute("aria-pressed", b.dataset.hear === this.hearing);
    [...this.$(".score").children].forEach((li, i) => {
      const v = this.answers[i], mark = v === undefined ? "" : v ? "✓" : "✗";
      if (li.textContent !== mark) li.textContent = mark;
      li.className = v === undefined ? "" : v ? "right" : "wrong";
      li.ariaLabel = v === undefined ? "Not answered" : v ? "Right" : "Wrong";
    });
    for (const name of Object.keys(ROWS)) {
      const known = soundNow(name) || MENU.includes(name), best = known && this.best[soundKey(name)];
      this.out(name, best ? `${best} kb/s` : "–");
    }
    super.draw();
  }

  show(result, c) {
    const [ctx, w, h] = prepare(this.chart("blind")), { last } = this;
    loudnessAxis(ctx, c, w, h);
    bandAxis(ctx, c, w, h);
    if (last?.key !== soundKey(this.state.sound)) {
      text(ctx, c, "Finish a level to see it here", w / 2, h / 2 - 12);
      return;
    }
    const k = Math.min(last.pitches.a.length - 1, Math.floor((this.moment(soundNow(this.state.sound).length) + 60) / 960));
    const level = which => bandLengths(last.pitches[which][k]).map((v, b) => heightOf(decibels(v / Math.sqrt(bandSize(b))), h));
    bandBars(ctx, c, w, h, level("a"), level("b"), () => c.accent);
    text(ctx, c, `Your last level: ${last.bitrate} kb/s`, w / 2, 16);
  }
}

export const RESULTS = Object.entries(ROWS);
