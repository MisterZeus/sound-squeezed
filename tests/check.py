#!/usr/bin/env python3
"""Checks the page in a real browser. See README.md for how to run it.

    python3 tests/check.py             every check
    python3 tests/check.py links holes only checks with these words in their name

Any error in the console fails the check that caused it. Other sites are
blocked, so running this never adds to the visitor count.
"""

import functools
import http.server
import math
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import traceback
import wave
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SECTIONS = ("raw", "slices", "pitches", "bands", "sharing", "pulses", "holes", "range", "packet", "lost", "smear", "paths", "guess", "repeat", "stereo", "blind",
            "playground")
CHECKS = []


def check(f):
    CHECKS.append(f)
    return f


class Browser:
    def __init__(self, chrome, base):
        self.chrome, self.base, self.errors, self.contexts = chrome, base, [], []

    def open(self, where="", width=390, height=800, **options):
        context = self.chrome.new_context(viewport={"width": width, "height": height}, device_scale_factor=2, **options)
        context.route(lambda url: not url.startswith((self.base, "data:", "blob:")), lambda route: route.abort())
        self.contexts.append(context)
        page = context.new_page()
        page.on("pageerror", lambda e: self.errors.append(str(e)))
        page.on("console", self.heard)
        page.goto(self.base + where, wait_until="domcontentloaded")
        page.wait_for_timeout(600)
        return page

    def heard(self, message):
        address = message.location.get("url", "")
        ours = not address.startswith("http") or address.startswith(self.base)
        if message.type in ("error", "warning") and ours:
            self.errors.append(message.text)


# --- helpers -------------------------------------------------------------------

def visit(page, section):
    page.eval_on_selector(f"#{section} .stage", "e => e.scrollIntoView()")
    page.wait_for_function("""s => { const d = [...document.querySelectorAll(`#${s} dd`)];
      const note = document.querySelector(`#${s} .note`);
      return d.length && d.every(e => e.textContent) && !note?.textContent.startsWith('Getting'); }""", arg=section, timeout=20000)
    page.wait_for_timeout(150)


def set_range(page, section, key, value):
    page.eval_on_selector(f"#{section} input[id^=ctl-{key}-]",
                          "(e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }", str(value))
    page.wait_for_timeout(300)  # the slider rests first, then a worker does the squeezing
    page.wait_for_function("s => !document.querySelector(`#${s} .stage.busy`)", arg=section, timeout=30000)
    page.wait_for_timeout(300)


def out(page, section, name):
    return page.text_content(f"#{section} [data-out={name}]")


def first_number(text):
    return float("".join(c for c in text.split()[0] if c.isdigit() or c == "."))


def drawn(page, selector):
    return page.eval_on_selector(selector, "c => c.toDataURL()")


def codec(page, script):
    """Run a script with the page's own codec, `c`, and its music, `music`."""
    return page.evaluate("""async script => {
      const c = await import('./js/codec.js'), s = await import('./js/sounds.js'), m = await import('./js/model.js');
      await c.load();
      const music = await s.getSound('music');
      const snr = (a, b) => { let x = 0, y = 0; for (let i = 0; i < a.length; i++) { x += a[i] ** 2; y += (a[i] - b[i]) ** 2; } return 10 * Math.log10(x / y); };
      return new (async () => {}).constructor('c', 's', 'm', 'music', 'snr', script)(c, s, m, music, snr);
    }""", script)


# --- the codec -------------------------------------------------------------------

@check
def codec_bitrate_and_quality(b):
    page = b.open(bypass_csp=True)
    found = codec(page, """return [16, 32, 64, 128].map(k => {
      const r = c.squeeze(music, { bitrate: k * 1000 });
      return [k, r.packets.reduce((a, p) => a + p.length, 0) * 8 / 8000, snr(music, r.samples)]; });""")
    for wanted, got, _ in found:
        assert abs(got / wanted - 1) < 0.08, f"asked for {wanted} kb/s, got {got:.1f}"
    quality = [q for *_, q in found]
    assert quality == sorted(quality) and quality[-1] > 15, f"quality by bitrate: {quality}"


@check
def transform_there_and_back(b):
    page = b.open(bypass_csp=True)
    got = codec(page, "return snr(music, c.toSound(c.toPitches(music), music.length));")
    assert got > 90, f"only {got:.0f} dB"


@check
def holes_change_sound_not_packets(b):
    page = b.open(bypass_csp=True)
    same, differ = codec(page, """const o = { bitrate: 16000, trace: true };
      const a = c.squeeze(music, o), e = c.squeeze(music, { ...o, empty: true });
      return [a.packets.every((p, i) => p.join() === e.packets[i].join()), snr(a.samples, e.samples)];""")
    assert same, "the packets should be identical"
    assert differ < 40, "the sounds should differ"


@check
def shaker_can_be_heard(b):
    page = b.open(bypass_csp=True)
    # Levels in dB, weighted like hearing, over the 60 ms from each strong shake.
    whole, shaker, empty, filled = codec(page, """const o = { bitrate: 12000 };
      const weight = f => { const g = f * f; return (12194 ** 2 * g * g / ((g + 424.4) * Math.sqrt((g + 11599) * (g + 544496)) * (g + 12194 ** 2))) ** 2; };
      const level = (sound, low, high) => {
        const slices = c.toPitches(sound);
        let sum = 0;
        for (let hit = 0; hit < 16; hit++) for (let k = 0; k < 3; k++) {
          const s = slices[Math.floor((hit * 0.5 + 0.375) * 50 + 0.3) + k] ?? [];
          s.forEach((v, i) => { const f = (i + 0.5) * 25; if (f >= low && f < high) sum += v * v * weight(f); });
        }
        return 10 * Math.log10(sum);
      };
      return [level(music, 20, 20000), level(music, 5000, 12000), level(c.squeeze(music, { ...o, empty: true }).samples, 5000, 12000),
        level(c.squeeze(music, o).samples, 5000, 12000)];""")
    assert whole - shaker < 10, f"the shaker is {whole - shaker:.0f} dB below the music"
    assert filled - empty > 6, f"filling the holes only adds {filled - empty:.1f} dB"


@check
def holes_are_told_apart(b):
    page = b.open(bypass_csp=True)
    found = codec(page, """const o = { bitrate: 12000, trace: true }, full = c.squeeze(music, o), bare = c.squeeze(music, { ...o, empty: true });
      const r = { plainGaps: 0, hitGaps: 0, beyond: 0 };
      full.traces.forEach((t, k) => {
        for (let b = 0; b < c.BANDS; b++) for (let i = m.bandFrom(b); i < m.bandFrom(b) + m.bandSize(b); i++) {
          if (b >= t.bands && t.made[i]) r.beyond++;
          if (!bare.traces[k].made[i] && t.made[i] && !t.filled[b]) r[t.short ? 'hitGaps' : 'plainGaps']++;
        }
      });
      return r;""")
    assert found["beyond"] == 0, "pitches shown above the highest band sent"
    assert found["plainGaps"] == 0 and found["hitGaps"] > 0, found


@check
def covering_keeps_the_loudness(b):
    page = b.open(bypass_csp=True)
    first, third, arrived = codec(page, """const { losses } = await import('./js/repair-sections.js');
      const o = { bitrate: 48000 }, all = c.squeeze(music, o), n = all.packets.length, change = [[], [], []];
      const level = (s, k) => { let e = 1e-9; for (let i = k * 960 - 312; i < (k + 1) * 960 - 312; i++) e += (s[i] ?? 0) ** 2; return 10 * Math.log10(e); };
      const lost = losses(n, 0.2, 3, 0), r = c.squeeze(music, { ...o, lost });
      lost.forEach((k, i) => change[i % 3].push(level(r.samples, k) - level(all.samples, k)));
      const middle = a => a.sort((x, y) => x - y)[a.length >> 1];
      return [middle(change[0]), middle(change[2]), all.samples.length === music.length && r.samples.every(Number.isFinite)];""")
    assert arrived
    assert -5 < first < 2, f"the first lost slice is {first:.1f} dB off"
    assert third < first - 3, "a longer gap should fade"


@check
def losses_are_as_asked(b):
    page = b.open(bypass_csp=True)
    worst = codec(page, """const { losses } = await import('./js/repair-sections.js');
      let worst = 0;
      for (const share of [0.05, 0.1, 0.4]) for (const run of [1, 3, 10]) {
        let n = 0;
        for (let t = 0; t < 100; t++) n += losses(401, share, run, t).length;
        worst = Math.max(worst, Math.abs(n / 100 / 401 / share - 1));
      }
      return losses(401, 0, 1, 0).length ? 9 : worst;""")
    assert worst < 0.15, f"off by {worst:.0%}"


@check
def cutting_stops_the_smear(b):
    page = b.open(bypass_csp=True)
    whole, cut, sizes, weakest = codec(page, """const taps = await s.getSound('taps'), hits = [], o = { bitrate: 24000, trace: true };
      for (let i = 500, quiet = 500; i < taps.length; i++) if (Math.abs(taps[i]) > 1e-4) { if (quiet > 2000) hits.push(i); quiet = 0; } else quiet++;
      // From 10 to 5 ms before each tap, where the original is silent.
      const before = x => hits.map(h => { let e = 1e-12; for (let i = h - 480; i < h - 240; i++) e += x[i] ** 2 / 240; return 10 * Math.log10(e); }).sort((a, b) => a - b)[hits.length >> 1];
      const w = c.squeeze(taps, { ...o, whole: true }), k = c.squeeze(taps, o), size = r => r.packets.reduce((a, p) => a + p.length, 0);
      if (w.traces.some(t => t.short) || !hits.every(h => k.traces[c.sliceAt(h, k)].short)) return [0, 0, 0, 0];
      // The weakest puff, against its tap, by plain loudness from 15 ms before.
      const power = (x, a, b) => { let e = 1e-12; for (let i = a; i < b; i++) e += x[i] ** 2; return 10 * Math.log10(e); };
      const weakest = Math.min(...hits.map(h => power(w.samples, h - 720, h - 24) - power(taps, h, h + 1500)));
      return [before(w.samples), before(k.samples), size(w) / size(k), weakest];""")
    assert whole > -45 and cut < -75, f"before the taps: {whole:.0f} dB never cut, {cut:.0f} dB cut"
    assert weakest > -16, f"the weakest puff is {-weakest:.0f} dB below its tap, so it can't be heard"
    assert abs(sizes - 1) < 0.05, "both should cost about the same"


@check
def speech_path_stays_the_speech_path(b):
    page = b.open(bypass_csp=True)
    bad = codec(page, """const voice = await s.getSound('voice'), bad = [], want = { speech: 'SILK', both: 'Hybrid', music: 'CELT' };
      for (const [mode, name] of Object.entries(want)) for (const bitrate of [10000, 16000, 48000])
        for (const p of c.squeeze(voice, { bitrate, mode }).packets) {
          const got = c.readFirstByte(p[0]).mode;
          if (p.length > 2 && got !== name) { bad.push(`${mode} at ${bitrate} used ${got}`); break; }
        }
      return bad;""")
    assert not bad, bad


@check
def paths_differ_as_the_text_says(b):
    """Section 12: on the voice, speech is closer at 12 kb/s, then levels off while the music path doesn't."""
    page = b.open(bypass_csp=True)
    got = codec(page, """const voice = await s.getSound('voice');
      const at = (bitrate, mode) => snr(voice, c.squeeze(voice, { bitrate, mode }).samples);
      return Object.fromEntries(['speech', 'music'].map(m => [m, [12000, 20000, 32000, 48000].map(r => at(r, m))]));""")
    speech, music = got["speech"], got["music"]
    assert speech[0] > music[0] + 0.5 and speech[1] < music[1], got
    assert speech[3] - speech[1] < 1 and music[3] - music[1] > 5, got


@check
def guesses_leave_little(b):
    """Sections 13 and 14: looking back further leaves less, and the real codec's shares are as written."""
    page = b.open(bypass_csp=True)
    model, first, second, fit = codec(page, """const g = await import('./js/speech-model.js'), voice = await s.getSound('voice'), low = g.toLow(voice);
      const model = [0, 1, 2, 4, 16, 32].map(n => g.power(g.guessWith(low, n)) / g.power(low));
      const r = c.squeeze(voice, { bitrate: 20000, mode: 'speech', trace: 'speech' });
      const sum = f => r.traces.reduce((a, t) => a + (t ? g.power(t[f]) : 0), 0), said = g.joined(r, 'said', voice.length);
      return [model, sum('first') / sum('said'), sum('second') / sum('said'), snr(r.samples, said)];""")
    assert model == sorted(model, reverse=True) and model[0] == 1 and model[4] < 0.02, f"left over: {model}"
    assert abs(first - 0.027) < 0.002 and abs(second - 0.006) < 0.0007, f"{first:.2%} then {second:.2%}"
    assert fit > 15, f"the speech signal doesn't line up with what's played: {fit:.0f} dB"


@check
def stereo_as_the_text_says(b):
    """Section 15: one channel at 16 kb/s, fewer shared-only bands as bits grow, and the shaker stays right."""
    page = b.open(bypass_csp=True)
    got = codec(page, """const wide = (await s.getSound('wide')).sides;
      const high = x => c.toPitches(x).reduce((a, p) => a + p.slice(192).reduce((q, v) => q + v * v, 0), 0);
      return [16, 20, 32, 64, 160].map(r => { const o = c.squeeze(wide, { bitrate: r * 1000, trace: true }), t = o.traces[200];
        return [t.channels, t.sharedFrom, 10 * Math.log10(high(o.samples[1]) / high(o.samples[0])), Math.max(...wide.map((x, i) => -snr(x, o.samples[i])))]; });""")
    assert got[0][0] == 1 and all(g[0] == 2 for g in got[1:]), got
    starts = [g[1] for g in got[1:]]
    assert starts == sorted(starts) and starts[0] < 12 and starts[-1] >= 20, starts
    assert all(g[2] > 10 for g in got[1:]), f"the shaker's side, in dB: {got}"
    assert all(g[3] < -5 for g in got), f"left or right doesn't match: {got}"


@check
def one_channel_music_is_unchanged_by_stereo(b):
    page = b.open(bypass_csp=True)
    assert codec(page, "const w = await s.getSound('wide'); return w.length === music.length && !music.sides && w.sides.length === 2;")


@check
def header_leaves_room(b):
    """The title once filled the window on desktops, and hid Replay below the fold."""
    for w, h in ((1280, 650), (1366, 650), (1920, 950), (2560, 1300), (390, 700)):
        page = b.open(width=w, height=h)
        page.wait_for_timeout(300)
        bottom = page.evaluate("document.querySelector('.hero-pause').getBoundingClientRect().bottom")
        assert bottom < h * 0.75, f"{w}x{h}: Replay ends at {bottom:.0f}"


@check
def switching_is_seamless(b):
    """Swap a pure tone for itself, slowly and fast. Any click, dip or slip in time shows up as something that isn't the tone."""
    page = b.open(bypass_csp=True)
    page.mouse.click(5, 5)
    worst, loud = page.evaluate("""async () => {
      let ear; const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (to, ...rest) {
        if (to === this.context.destination && !ear) {  // the sound comes first, then the hum
          ear = this.context.createAnalyser(); ear.fftSize = 32768; connect.call(this, ear);
        }
        return connect.call(this, to, ...rest);
      };
      const { Player } = await import('./js/player.js'); const RATE = (await import('./js/codec.js')).RATE;
      const wait = ms => new Promise(r => setTimeout(r, ms)), n = RATE * 2, w = 2 * Math.PI * 440 / RATE;
      const tone = Float32Array.from({ length: n }, (_, i) => 0.5 * Math.sin(w * i));
      const player = new Player(() => {});
      player.setVolume(1);
      player.play(tone, 0, true);
      await wait(1500);
      for (const ms of [100, 60, 35, 20, 12, 5, 0, 0, 25, 90]) { player.play(tone, 0.3); await wait(ms); }
      const x = new Float32Array(32768); ear.getFloatTimeDomainData(x);
      player.silence();
      let worst = 0, loud = 0;  // a pure tone obeys x[i] = 2 cos(w) x[i-1] - x[i-2]
      for (let i = 2; i < x.length; i++) {
        worst = Math.max(worst, Math.abs(x[i] - 2 * Math.cos(w) * x[i - 1] + x[i - 2]));
        loud = Math.max(loud, Math.abs(x[i]));
      }
      return [worst / loud, loud];
    }""")
    assert loud > 0.2, f"nothing was heard: {loud}"
    assert worst < 2e-5, f"a switch can be heard: {worst:.1e} of the tone"


@check
def blind_test(b):
    """X must be what it's said to have been, the levels must follow the rules, and nothing may give X away."""
    page = b.open()
    page.add_init_script("""(() => { window.played = []; const copy = AudioBuffer.prototype.copyToChannel;
      AudioBuffer.prototype.copyToChannel = function (d, n) { if (n === 0) played.push(d); return copy.call(this, d, n); };
      const random = Math.random; window.force = null; Math.random = () => window.force ?? random(); })()""")
    page.reload()
    page.wait_for_timeout(2000)  # the page holds the reader's place just after a refresh
    visit(page, "blind")
    ready = lambda: (page.wait_for_timeout(250), page.wait_for_function("() => !document.querySelector('#blind .stage.busy')"), page.wait_for_timeout(80))
    ready()
    hear = lambda n: page.click(f"#blind [data-hear={n}]")
    answer = lambda n: page.click(f"#blind [data-answer={n}]")
    verdict = lambda: page.inner_text("#blind .verdict")
    level = lambda: page.inner_text("#blind .control:has(input[id*=bitrate]) output").split()[0]
    picture = lambda: page.evaluate("document.querySelector('#blind canvas').toDataURL()")

    answer("a")
    assert verdict() == "Listen to X first.", verdict()
    seen = set()
    for _ in range(16):
        for name in "abx":
            hear(name)
            page.evaluate("n => { window['was_' + n] = played.at(-1); }", name)
        truth = page.evaluate("was_x === was_a ? 'A' : was_x === was_b ? 'B' : '?'")
        answer("a")
        assert f"X was {truth}." in verdict(), f"X was really {truth}: {verdict()}"
        seen.add(truth)
        page.click("#blind button:has-text('Restart level')")
    assert seen == {"A", "B"}, seen
    chosen = lambda: page.get_attribute("#blind [data-hear][aria-pressed=true]", "data-hear")
    for name in "ba":  # answering leaves the reader where they were
        hear("x")
        hear(name)
        answer("a")
        page.wait_for_timeout(100)
        assert chosen() == name, f"moved from {name} to {chosen()}"
    page.click("#blind button:has-text('Restart level')")
    hear("x")
    count = page.evaluate("played.length")
    page.dblclick("#blind [data-answer=a]")
    page.wait_for_timeout(500)
    given = lambda: page.locator("#blind .score li.right, #blind .score li.wrong").count()
    assert chosen() == "x" and given() == 1, f"on {chosen()}, {given()} answers from a double-tap"
    assert page.evaluate("played.length") == count + 1, "the new X should always be swapped in"
    carried = page.evaluate("played.at(-1) === was_a ? 'A' : 'B'")
    answer("a")
    assert f"X was {carried}." in verdict(), f"X carried on as {carried}: {verdict()}"
    loud = page.evaluate("[was_a, was_b].map(s => Math.sqrt(s.reduce((q, v) => q + v * v, 0) / s.length))")
    assert 0.8 < loud[0] / loud[1] < 1.25, f"not equally loud: {loud}"

    page.evaluate("force = 0.1")  # X is now always A
    page.click("#blind button:has-text('Restart level')")
    page.click("#blind button:has-text('Stop')")
    empty, heights = picture(), set()
    for kbs in ("12", "16", "24", "32", "48", "64", "96", "128"):
        assert level() == kbs, f"{level()} should be {kbs}"
        for go in range(8):
            hear("x")
            answer("b" if go == 3 else "a")  # one mistake is allowed
            heights.add(page.evaluate("document.querySelector('#blind .stage').offsetHeight"))
            if kbs == "12" and go == 5:
                page.click("#blind button:has-text('Stop')")
                page.click("#blind [data-hear=a]")
        assert f"7 out of 8, so you can very likely tell at {kbs} kb/s." in verdict(), verdict()
        ready()
        assert out(page, "blind", "wide") == f"{kbs} kb/s", out(page, "blind", "wide")
    assert "last level" in verdict() and picture() != empty, verdict()
    assert len(heights) == 1, f"the page jumps: {heights}"
    page.select_option("#blind select", "voice")  # the lowest level leads to the next
    set_range(page, "blind", "bitrate", 0)
    assert level() == "6", level()
    for _ in range(8):
        hear("x")
        answer("a")
    ready()
    assert level() == "8" and out(page, "blind", "voice") == "6 kb/s", f"{level()}, {verdict()}"
    page.select_option("#blind select", "taps")
    set_range(page, "blind", "bitrate", 9)
    ready()
    for _ in range(2):
        hear("x")
        answer("b")
    assert "2 wrong at 128 kb/s" in verdict() and out(page, "blind", "taps") == "–", verdict()
    hear("x")
    answer("a")
    assert "finished" in verdict(), verdict()


@check
def stages_add_up(b):
    page = b.open(bypass_csp=True)
    bad = codec(page, """const r = c.squeeze(music, { bitrate: 32000, trace: true }), bad = [];
      r.traces.forEach((t, k) => {
        for (let i = 1; i < c.STAGES; i++) if (t.total[i] < t.total[i - 1]) bad.push(`slice ${k} goes backwards at stage ${i}`);
        if (t.total[c.STAGES - 1] > (r.packets[k].length - 1) * 64) bad.push(`slice ${k} reads past its end`);
        const shape = t.bits.reduce((a, v) => a + v, 0);
        if (Math.abs(shape - (t.total[9] - t.total[8])) > 0) bad.push(`slice ${k}: shapes ${shape}`);
      });
      return bad;""")
    assert not bad, bad[:3]


@check
def pulse_counting(b):
    page = b.open(bypass_csp=True)
    got = codec(page, """const n = [m.waysToPlace(2, 1), m.waysToPlace(3, 2), m.waysToPlace(8, 3)];
      const p = m.pulsesFor(Float32Array.of(0.9, -0.1, 0.4, 0.05, -0.6), 7);
      return [n, p.reduce((a, v) => a + Math.abs(v), 0)];""")
    assert got == [[4, 18, 688], 7], got


@check
def loudness_lands_on_the_grid(b):
    page = b.open(bypass_csp=True)
    worst = codec(page, """let worst = 0;
      for (const step of [1.5, 3, 6, 12]) for (const slice of c.toPitches(music).slice(100, 140)) {
        m.roundLoudness(m.bandLengths(slice), step).forEach((v, b) => {
          if (!v) return;
          const steps = 20 * Math.log10(v / Math.sqrt(m.bandSize(b))) / step;
          worst = Math.max(worst, Math.abs(steps - Math.round(steps)));
        });
      }
      return worst;""")
    assert worst < 0.001, f"{worst} of a step off a grid line"


@check
def loudness_charts_share_a_scale(b):
    page = b.open(bypass_csp=True)
    worst = codec(page, """const { codecExtra } = await import('./js/sections.js');
      const next = s.random(1), noise = Float32Array.from({ length: 96000 }, () => (next() - 0.5) * 0.3);
      const own = c.toPitches(noise).slice(5, 95);
      const inside = c.squeeze(noise, { bitrate: 128000, trace: true }).traces.slice(5, 95).filter(t => !t.short);
      let worst = 0;
      for (let b = 0; b < c.BANDS; b++) {
        let x = 0, y = 0;
        for (let i = m.bandFrom(b); i < m.bandFrom(b) + m.bandSize(b); i++) {
          for (const p of own) x += p[i] ** 2 / own.length;
          for (const t of inside) y += (t.shape[i] * 2 ** t.loud[b]) ** 2 * 10 ** (-codecExtra(i, 960) / 10) / inside.length;
        }
        worst = Math.max(worst, Math.abs(10 * Math.log10(y / x)));
      }
      return worst;""")
    assert worst < 0.5, f"section 7 is {worst:.2f} dB off section 3"


# --- the page --------------------------------------------------------------------

@check
def page_fits_every_width(b):
    for width in (320, 390, 768, 1200):
        for scheme in ("light", "dark"):
            page = b.open(width=width, color_scheme=scheme)
            for s in SECTIONS:
                visit(page, s)
            page.eval_on_selector_all("details", "l => l.forEach(d => d.open = true)")
            got = page.evaluate("document.documentElement.scrollWidth")
            assert got == width, f"{got} px wide at {width}, {scheme}"
            page.close()


@check
def page_structure(b):
    page = b.open()
    for s in SECTIONS:
        visit(page, s)
    found = page.evaluate("""() => {
      const ids = [...document.querySelectorAll('[id]')].map(e => e.id);
      return {
        'repeated ids': ids.filter((x, i) => ids.indexOf(x) !== i),
        'links to nowhere': [...document.querySelectorAll('a[href^="#"]')].map(a => a.getAttribute('href')).filter(h => !document.getElementById(h.slice(1))),
        'controls with no name': [...document.querySelectorAll('button, input:not([type=file]), select, a')]
          .filter(e => e.offsetParent && !(e.textContent.trim() || e.ariaLabel || e.labels?.length)).map(e => e.outerHTML),
        'odd values': [...document.querySelectorAll('dd, output')].map(e => e.textContent).filter(t => /NaN|undefined|Infinity/.test(t)),
      };
    }""")
    bare = page.eval_on_selector_all("figure:has(canvas)", "l => l.filter(f => !f.querySelector('.side')).map(f => f.closest('section').id)")
    assert bare == ["range"], f"charts with no label for their height: {bare}"
    for what, items in found.items():
        assert not items, f"{what}: {items}"
    preloads = page.eval_on_selector_all("link[rel=modulepreload]", "l => l.map(e => e.getAttribute('href')).sort()")
    assert preloads == sorted(f"js/{p.name}" for p in (ROOT / "js").glob("*.js") if p.name not in ("csp-report.js", "opus-plain.js", "away-worker.js")), preloads


@check
def every_version_draws_and_plays(b):
    page = b.open()
    for s in SECTIONS:
        visit(page, s)
        if s in ("range", "packet", "blind"):  # blind_test covers the last
            continue
        pictures = set()
        for button in page.locator(f"#{s} .versions button").all():
            button.click()
            page.wait_for_timeout(250)
            pictures.add(drawn(page, f"#{s} canvas >> nth=-1") + drawn(page, f"#{s} canvas >> nth=0"))
        assert len(pictures) >= 2 or s in ("slices", "sharing"), f"{s}: its versions look the same"
        page.locator(f"#{s} button:has-text('Play Sound')").click()
        page.wait_for_timeout(700)
        moment = page.input_value(f"#{s} input[id^=ctl-at-]")
        page.wait_for_timeout(500)
        assert moment != page.input_value(f"#{s} input[id^=ctl-at-]"), f"{s}: not playing"
        page.locator(f"#{s} button:has-text('Stop')").click()


@check
def voice_loads_everywhere(b):
    page = b.open()
    for s in SECTIONS:
        if s in ("range", "stereo"):  # these don't offer it
            continue
        visit(page, s)
        page.select_option(f"#{s} select[id^=ctl-sound-]", "voice")
        page.wait_for_timeout(1200)
        assert "wrong" not in (page.text_content(f"#{s} .note") or ""), f"{s}: {page.text_content(f'#{s} .note')}"


@check
def play_tapped_too_early(b):
    page = b.open()
    page.context.route("**/opus.wasm", lambda route: (page.wait_for_timeout(1500), route.continue_()))
    page.reload(wait_until="domcontentloaded")
    page.eval_on_selector("#raw .stage", "e => e.scrollIntoView()")
    page.locator("#raw .canvas-actions button").first.click()
    page.wait_for_selector("#raw button:has-text('Stop')", timeout=15000)


@check
def works_without_webassembly(b):
    script = """const r = c.squeeze(music, { bitrate: 32000, trace: true }), v = c.squeeze(music, { bitrate: 16000, mode: 'speech' });
      return [c.plain, [...r.packets, ...v.packets].map(p => p.join()).join(), c.toPitches(music).slice(0, 9).map(p => p.join()).join()];"""
    real = codec(b.open(bypass_csp=True), script)
    page = b.open(bypass_csp=True)
    page.add_init_script("delete globalThis.WebAssembly")
    page.reload(wait_until="domcontentloaded")
    plain = codec(page, script)
    assert (real[0], plain[0]) == (False, True)
    assert real[1] == plain[1], "the packets should be identical"
    assert real[2] == plain[2], "the pitches should be identical"

    page = b.open()  # and with the page's own security policy
    page.add_init_script("delete globalThis.WebAssembly")
    page.reload(wait_until="domcontentloaded")
    for s in SECTIONS:
        visit(page, s)
    assert "slower copy" in page.text_content("#playground .note")
    page.locator("#playground button:has-text('Play Sound')").click()
    page.wait_for_selector("#playground button:has-text('Stop')", timeout=15000)


@check
def bitrate_slider_is_finer_low_down(b):
    page = b.open()
    visit(page, "raw")
    slider = "#raw input[id^=ctl-bitrate-]"
    read = lambda: int(page.text_content("#raw .control:has(input[id^=ctl-bitrate-]) output").split()[0])
    top = int(page.get_attribute(slider, "max"))
    seen = []
    for i in range(top + 1):
        page.eval_on_selector(slider, "(e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }", str(i))
        seen.append(read())
    assert seen[0] == 8 and seen[-1] == 128 and seen[:20] == list(range(8, 28)), seen


@check
def sliders_say_what_they_show(b):
    """Screen readers should hear the value on show, not the slider's own position."""
    page = b.open()
    visit(page, "raw")
    wrong = """() => [...document.querySelectorAll('input[type=range]')].filter(i =>
      i.getAttribute('aria-valuetext') !== i.parentElement.querySelector('output').textContent).map(i => i.id)"""
    assert page.locator("input[type=range]").count() > 20 and not page.evaluate(wrong), page.evaluate(wrong)
    page.evaluate("""() => document.querySelectorAll('input[type=range]').forEach(i => {
      i.value = (+i.min + +i.max) / 2; i.dispatchEvent(new Event('input')); })""")
    page.wait_for_timeout(1500)
    assert not page.evaluate(wrong), page.evaluate(wrong)


@check
def sliders_stay_free(b):
    """The page shouldn't freeze while a new bitrate is worked out, even on something four times slower."""
    page = b.open()
    for section in ("paths", "repeat", "stereo", "raw"):
        visit(page, section)
        cdp = page.context.new_cdp_session(page)
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
        page.evaluate("""() => { let last = performance.now(); window.longest = 0; window.watching = true;
          const step = () => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; if (watching) setTimeout(step, 5); }; step(); }""")
        for v in (0, 5, 2, 6):
            set_range(page, section, "bitrate", v)
        longest = page.evaluate("() => { watching = false; return longest; }")
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})
        print(f"      {section}: longest freeze {longest:.0f} ms at a quarter speed")
        assert longest < 400, f"{section} froze for {longest:.0f} ms"


@check
def nothing_shifts_while_loading(b):
    page = b.open()
    page.add_init_script("""window.shift = 0; new PerformanceObserver(l => l.getEntries().forEach(e => { shift += e.value; }))
      .observe({ type: 'layout-shift', buffered: true });""")
    page.reload()
    page.wait_for_timeout(1500)
    assert page.evaluate("shift") < 0.01, page.evaluate("shift")


@check
def playing_is_light(b):
    """While playing, the page wakes and lays itself out about ten times a second, not sixty."""
    page = b.open()
    visit(page, "lost")
    page.click("#lost button:has-text('Play Sound')")
    page.wait_for_timeout(1000)
    cdp = page.context.new_cdp_session(page)
    cdp.send("Performance.enable")
    count = lambda: {m["name"]: m["value"] for m in cdp.send("Performance.getMetrics")["metrics"]}["LayoutCount"]
    before = count()
    frames = page.evaluate("""async () => { let n = 0; const real = requestAnimationFrame;
      window.requestAnimationFrame = f => { n++; return real(f); }; await new Promise(r => setTimeout(r, 2000));
      window.requestAnimationFrame = real; return n / 2; }""")
    layouts = (count() - before) / 2
    assert 5 < frames < 14 and layouts < 20, f"{frames} frames and {layouts} layouts a second"


@check
def works_without_workers(b):
    page = b.open()
    page.add_init_script("delete globalThis.Worker")
    page.reload(wait_until="domcontentloaded")
    visit(page, "paths")
    set_range(page, "paths", "bitrate", 6)
    assert out(page, "paths", "rate") != "–"


@check
def failures_are_explained(b):
    page = b.open()  # one bad download, then a second try
    page.context.route("**/opus.wasm", lambda route: route.fulfill(status=503))
    page.reload(wait_until="domcontentloaded")
    page.eval_on_selector("#raw .stage", "e => e.scrollIntoView()")
    page.wait_for_function("document.querySelector('#raw .note').textContent.includes('503')")
    page.context.unroute("**/opus.wasm")
    page.locator("#raw .canvas-actions button").first.click()
    page.wait_for_selector("#raw button:has-text('Stop')", timeout=15000)
    b.errors.clear()


@check
def fewer_bits_mean_more_holes(b):
    page = b.open()
    visit(page, "holes")
    set_range(page, "holes", "bitrate", 0)  # its lowest
    few = first_number(out(page, "holes", "holes"))
    set_range(page, "holes", "bitrate", 999)  # its highest
    assert first_number(out(page, "holes", "holes")) < few


@check
def pulses_chart_zooms_to_the_band(b):
    page = b.open()
    visit(page, "pulses")
    set_range(page, "pulses", "band", 20)
    # A pulse can cover the tallest real bar, so less of the shape shows through then.
    for version, pulses, least in (("original", 4, 0.6), ("pulses", 1, 0.4), ("pulses", 4, 0.3), ("pulses", 24, 0.3)):
        page.click(f"#pulses [data-version={version}]")
        set_range(page, "pulses", "pulses", pulses)
        # The grey bars, which are see-through, should reach well up the chart.
        reach = page.eval_on_selector("#pulses canvas", """e => {
          const copy = document.createElement('canvas');
          copy.width = e.width; copy.height = e.height;
          const x = copy.getContext('2d', { willReadFrequently: true });
          x.drawImage(e, 0, 0);
          const d = x.getImageData(0, 0, e.width, e.height).data, half = e.height / 2;
          let most = 0;
          for (let i = 0; i < d.length; i += 4) {
            if (d[i + 3] < 95 || d[i + 3] > 135) continue;
            const p = i / 4, px = p % e.width, py = Math.floor(p / e.width);
            if (px > 80) most = Math.max(most, Math.abs(py - half) / half);
          }
          return most;
        }""")
        assert reach > least, f"{version}, {pulses} pulses: the real shape fills only {reach:.0%} of the height"


@check
def pulses_chart_always_has_numbers(b):
    page = b.open()
    page.add_init_script("""window.side = [];
      const real = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (t, x, y) {
        if (x < 0 && this.canvas.dataset.chart === 'pulses') side.push(t);
        real.call(this, t, x, y);
      };""")
    page.reload(wait_until="domcontentloaded")
    page.wait_for_timeout(1800)  # a refreshed page holds its place at first, unless touched
    visit(page, "pulses")
    bad = page.evaluate("""async () => {
      const set = (key, v) => { const e = document.querySelector(`#pulses input[id^=ctl-${key}-]`);
        e.value = v; e.dispatchEvent(new Event('input')); };
      const bad = [];
      for (let band = 2; band <= 20; band++) for (let at = 0.01; at < 1; at += 0.045) {
        side.length = 0;
        set('band', band); set('at', at);
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const one = document.querySelector('#pulses [data-out=one]').textContent;
        if (one === 'silent' ? side.length : new Set(side).size < 3 || !(one > 0)) bad.push([band, at.toFixed(3), [...side], one]);
      }
      return bad;
    }""")
    assert not bad, f"{len(bad)} views, such as {bad[:3]}"


@check
def range_coder_numbers(b):
    page = b.open()
    visit(page, "range")
    for _ in range(3):
        page.locator("#range button:has-text('Undo')").click()
    for name in ("Same", "Louder"):
        page.locator(f"#range .versions button:has-text('{name}')").click()
    page.wait_for_timeout(200)
    want = -math.log2(0.8) - math.log2(0.1)
    assert out(page, "range", "bits") == f"{want:.1f} bits", out(page, "range", "bits")
    digits = out(page, "range", "number")[2:]
    value = int(digits, 2) / 2 ** len(digits)
    assert 0.64 <= value < 0.72, f"{value} is outside the last part"


@check
def packet_parts_add_up(b):
    page = b.open()
    visit(page, "packet")
    size = first_number(out(page, "packet", "whole"))
    assert page.locator("#packet .bytes i").count() == size
    parts = sum(first_number(out(page, "packet", p)) for p in ("label", "switches", "loud", "plan", "shape"))
    assert size * 8 - 12 <= parts <= size * 8 + 3, f"{parts} of {size * 8} bits"


@check
def nothing_moves_while_playing(b):
    for width in (320, 390, 1200):
        page = b.open(width=width)
        for s in SECTIONS:
            if s == "range":
                continue
            visit(page, s)
            if s == "packet":
                set_range(page, s, "bitrate", 999)  # the longest packets
            heights = page.evaluate("""async s => {
              const stage = document.querySelector(`#${s} .stage`), at = stage.querySelector('input[id^=ctl-at-]'), seen = new Set();
              for (let v = 0.005; v < 1; v += 0.0131) {
                at.value = v;
                at.dispatchEvent(new Event('input'));
                await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
                seen.add(Math.round(stage.getBoundingClientRect().height));
              }
              return [...seen];
            }""", s)
            assert len(heights) == 1, f"{s} changes height at {width} px: {sorted(heights)}"
        page.close()


@check
def slow_motion_and_next_gap(b):
    page = b.open()
    visit(page, "smear")
    page.locator("#smear button:has-text('Play Sound')").click()
    page.wait_for_timeout(400)
    at = lambda: float(page.input_value("#smear input[id^=ctl-at-]")) * 8
    speeds = []
    for slow in (False, True):
        page.set_checked("#smear input[type=checkbox]", slow)
        page.wait_for_timeout(300)
        a = at()
        page.wait_for_timeout(1500)
        speeds.append(at() - a)
    assert 2.5 < speeds[0] / speeds[1] < 6, f"moved {speeds} seconds"
    page.locator("#smear button:has-text('Stop')").click()

    visit(page, "lost")
    assert out(page, "lost", "this") == "lost", "it should open on a gap"
    seen = set()
    for _ in range(3):
        page.locator("#lost button:has-text('Next gap')").click()
        page.wait_for_timeout(150)
        assert out(page, "lost", "this") == "lost"
        seen.add(page.input_value("#lost input[id^=ctl-at-]"))
    assert len(seen) == 3, seen


@check
def silence_is_never_empty(b):
    """A faint, low hum keeps headphone adapters awake while something plays, and stops afterwards."""
    page = b.open(bypass_csp=True)
    page.mouse.click(5, 5)
    found = page.evaluate("""async () => {
      const ears = [], connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (to, ...rest) {
        if (to === this.context.destination) {
          const ear = this.context.createAnalyser(); ear.fftSize = 32768; connect.call(this, ear); ears.push(ear);
        }
        return connect.call(this, to, ...rest);
      };
      const { Player } = await import('./js/player.js'), wait = ms => new Promise(r => setTimeout(r, ms));
      const read = () => { const x = new Float32Array(32768); ears.at(-1).getFloatTimeDomainData(x); return x; };
      const player = new Player(() => {}), nothing = new Float32Array(96000);
      player.play(nothing, 0, true);
      await wait(1300);
      player.play(nothing, 0);  // a switch must not start a second one
      const x = read(), rms = 20 * Math.log10(Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length));
      let gap = 0, run = 0;  // the longest stretch of zeros in 16 bits, with a phone turned down by 40 dB
      for (const v of x) { run = Math.round(v * 327.67) ? 0 : run + 1; gap = Math.max(gap, run); }
      let rough = 0; for (let i = 1; i < x.length; i++) rough = Math.max(rough, Math.abs(x[i] - x[i - 1]));
      player.silence();
      await wait(2300);
      return { count: ears.length, rms, gap: gap / 48000, rough, after: Math.max(...read().map(Math.abs)) };
    }""")
    assert found["count"] == 2, found
    assert -64 < found["rms"] < -56 and found["gap"] < 0.25, found
    assert found["rough"] < 1e-4, f"it hisses, so it might be heard: {found}"
    assert found["after"] == 0, f"it should stop: {found}"


@check
def first_tap_is_heard(b):
    """It opens on a tap. The fade in must be over by then, and the chart must allow for slow headphones."""
    page = b.open(bypass_csp=True)
    visit(page, "smear")
    page.evaluate("""() => {
      const connect = AudioNode.prototype.connect;
      window.loudest = 0;
      AudioNode.prototype.connect = function (to, ...rest) {
        if (to === this.context.destination && !window.ear) {
          window.sound = this.context;
          window.ear = this.context.createScriptProcessor(1024, 1, 1);
          ear.onaudioprocess = e => { for (const v of e.inputBuffer.getChannelData(0)) loudest = Math.max(loudest, Math.abs(v)); };
          connect.call(this, ear);
          connect.call(ear, to);
        }
        return connect.call(this, to, ...rest);
      };
    }""")
    page.locator("#smear button:has-text('Original')").click()
    for slow in (False, True):
        page.set_checked("#smear input[type=checkbox]", slow)
        page.evaluate("loudest = 0")
        page.locator("#smear button:has-text('Play Sound')").click()
        page.wait_for_timeout(1100)
        page.locator("#smear button:has-text('Stop')").click()
        got = page.evaluate("loudest")
        assert got > 0.07, f"the first tap only reached {got:.3f}, slow motion {slow}"
        set_range(page, "smear", "at", 0.2005)
    page.evaluate("Object.defineProperty(sound, 'outputLatency', { value: 1 })")
    page.locator("#smear button:has-text('Play Sound')").click()
    page.wait_for_timeout(1000)
    at = float(page.input_value("#smear input[id^=ctl-at-]")) * 8
    assert at < 1.5, f"with a second's delay the chart should have barely moved, but it's at {at:.2f} s"
    page.locator("#smear button:has-text('Stop')").click()
    b.errors[:] = [e for e in b.errors if "ScriptProcessorNode" not in e]  # only this check uses one


@check
def playground_links(b):
    page = b.open("#playground?s=voice&v=lost&b=10&f=1920&m=speech&c=1")
    visit(page, "playground")
    page.wait_for_timeout(1500)
    assert out(page, "playground", "path") == "speech (SILK)", out(page, "playground", "path")
    page.evaluate("location.hash = '#playground?s=__proto__&v=constructor&b=1e9&f=7&m=toString&c=zz'")
    page.wait_for_timeout(1500)
    assert page.input_value("#playground select[id^=ctl-sound-]") == "music"
    assert out(page, "playground", "path") != "–"


@check
def refresh_keeps_the_place(b):
    page = b.open()
    top = lambda: page.evaluate("Math.round(document.querySelectorAll('.demo')[1].getBoundingClientRect().top)")
    page.evaluate("document.getElementById('playground').scrollIntoView()")
    page.wait_for_timeout(1500)
    page.eval_on_selector("#playground input[type=range]", "e => { e.value = +e.value + 1; e.dispatchEvent(new Event('input')); }")
    page.wait_for_timeout(1200)
    assert page.evaluate("location.hash").startswith("#playground?"), "the address should follow the playground"
    page.evaluate("document.querySelectorAll('.demo')[1].scrollIntoView()")
    page.wait_for_timeout(1200)
    assert page.evaluate("location.hash") == "", "and let go of it elsewhere"
    before = top()
    for _ in range(3):
        page.reload(wait_until="domcontentloaded")
        page.wait_for_timeout(2000)
        assert abs(top() - before) <= 2, f"moved by {top() - before} px"


@check
def own_sound_and_download(b):
    page = b.open()
    visit(page, "playground")
    folder = Path(tempfile.mkdtemp())
    with wave.open(str(folder / "tone.wav"), "w") as w:
        w.setparams((1, 2, 44100, 0, "NONE", ""))
        w.writeframes(b"".join(struct.pack("<h", int(9000 * math.sin(i * 0.06))) for i in range(88200)))
    page.set_input_files("#playground input[type=file]", str(folder / "tone.wav"))
    page.wait_for_timeout(1500)
    assert page.input_value("#playground select[id^=ctl-sound-]") == "own"
    with page.expect_download() as d:
        page.locator("#playground button:has-text('Download')").click()
    d.value.save_as(folder / "out.opus")
    if shutil.which("ffmpeg"):
        done = subprocess.run(["ffmpeg", "-v", "warning", "-xerror", "-i", str(folder / "out.opus"), "-f", "s16le", "-"], capture_output=True)
        assert not done.returncode and not done.stderr, done.stderr.decode()
        seconds = len(done.stdout) / 2 / 48000
        assert abs(seconds - 2) < 0.01, f"{seconds} seconds long"


def main():
    words = sys.argv[1:]
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    handler.log_message = lambda *a: None
    http.server.SimpleHTTPRequestHandler.log_message = lambda *a: None
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base, failed = f"http://127.0.0.1:{server.server_port}/", 0
    with sync_playwright() as p:
        chrome = p.chromium.launch(channel="chrome", args=["--autoplay-policy=no-user-gesture-required"])
        for f in CHECKS:
            if words and not any(w in f.__name__ for w in words):
                continue
            b = Browser(chrome, base)
            try:
                f(b)
                assert not b.errors, f"errors in the console: {b.errors[:3]}"
                print(f"ok    {f.__name__}")
            except Exception as e:
                failed += 1
                print(f"FAIL  {f.__name__}: {e if isinstance(e, AssertionError) else traceback.format_exc()}")
            for c in b.contexts:
                c.close()
        chrome.close()
    print(f"{failed} failed" if failed else "All passed")
    sys.exit(bool(failed))


if __name__ == "__main__":
    main()
