// Drawing helpers for the charts. Every chart asks `prepare` for a cleared
// canvas at the screen's own resolution, measured in CSS pixels. x = 0 is the
// left of the plot: the numbers up the side go in the gutter, at x < 0.

import { BANDS, EDGES } from "./codec.js";

export function colours(element) {
  const style = getComputedStyle(element);
  const get = name => style.getPropertyValue(`--${name}`).trim();
  return { fg: get("fg"), bg: get("bg"), muted: get("muted"), line: get("line"), faint: get("faint"), grid: get("grid"),
    accent: get("accent"), second: get("second"), third: get("third"), font: style.fontFamily };
}

const GUTTER = 36;

export function prepare(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const cw = Math.max(1, Math.round(w * dpr)), ch = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.lineJoin = "round";
  ctx.translate(GUTTER, 0);
  return [ctx, w - GUTTER, h];
}

const minus = v => String(v).replace("-", "\u2212");

/** Numbers up the side, as [y, value] pairs, each with a faint line across. */
export function sideAxis(ctx, c, w, marks, lines = true) {
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const [y, value] of marks) {
    text(ctx, c, minus(value), -6, y + 4, "right");
    if (!lines) continue;
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(w, Math.round(y) + 0.5);
  }
  ctx.stroke();
}

/** The biggest round number (1, 2 or 5, with noughts) that isn't above v. */
export function roundBelow(v) {
  const size = 10 ** Math.floor(Math.log10(v) + 1e-9), lead = v / size + 1e-9;
  return +((lead >= 5 ? 5 : lead >= 2 ? 2 : 1) * size).toPrecision(1);
}

/** The side numbers for a wave, where 1 is as high as a sample can go. */
export function waveAxis(ctx, c, w, middle, scale, peak) {
  const v = roundBelow(peak);
  sideAxis(ctx, c, w, [[middle - v * scale, v], [middle, 0], [middle + v * scale, -v]]);
}

export function text(ctx, c, words, x, y, align = "center", colour = c.muted) {
  ctx.font = `12px ${c.font}`;
  ctx.textAlign = align;
  ctx.fillStyle = colour;
  ctx.fillText(words, x, y);
}

/**
 * A stretch of a wave. at(i) gives a sample; `from` and `n` say which ones.
 * Long stretches show the tallest and lowest point in each half pixel.
 */
export function wave(ctx, at, from, n, [left, width], middle, scale, colour, thick) {
  if (n > width * 3) {
    // A thin bar for each half pixel. Stroking a line this jagged is many times slower.
    ctx.fillStyle = colour;
    for (let px = 0; px < width; px += 0.5) {
      let low = 1, high = -1;
      const a = from + Math.max(0, Math.floor((px * n) / width) - 1), b = from + Math.floor(((px + 0.5) * n) / width);
      for (let i = a; i < b; i++) { const v = at(i); if (v < low) low = v; if (v > high) high = v; }
      ctx.fillRect(left + px, middle - high * scale - thick / 2, Math.min(0.5, width - px), (high - low) * scale + thick);
    }
    return;
  }
  ctx.strokeStyle = colour;
  ctx.lineWidth = thick;
  ctx.beginPath();
  for (let i = 0; i < n; i++) ctx.lineTo(left + (i / (n - 1)) * width, middle - at(from + i) * scale);
  ctx.stroke();
}

// --- pitch charts laid out by band ---------------------------------------------
// Each of Opus's 21 bands gets the same width, which is close to how ears
// spread pitches out. Low bands hold a few pitches, high ones many.

const HERTZ = [[0, "0 Hz"], [8, "1,600"], [12, "3,200"], [16, "6,800"], [21, "20,000"]];
export const FOOT = 20;

export const bandX = (b, w) => (b / BANDS) * w;

export function bandAxis(ctx, c, w, h) {
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let b = 1; b < BANDS; b++) {
    const x = Math.round(bandX(b, w)) + 0.5;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h - FOOT);
  }
  ctx.moveTo(0, h - FOOT + 0.5);
  ctx.lineTo(w, h - FOOT + 0.5);
  ctx.stroke();
  for (const [b, label] of HERTZ) {
    text(ctx, c, label, b === 0 ? 2 : b === BANDS ? w - 2 : bandX(b, w), h - 5, b === 0 ? "left" : b === BANDS ? "right" : "center");
  }
}

/** Calls draw(x, width, index, band) for each pitch of a slice of n pitches. */
export function eachPitch(n, w, draw) {
  const m = n / 120;
  for (let b = 0; b < BANDS; b++) {
    const from = EDGES[b] * m, count = (EDGES[b + 1] - EDGES[b]) * m;
    const x = bandX(b, w), step = bandX(1, w) / count;
    for (let i = 0; i < count; i++) draw(x + i * step, step, from + i, b);
  }
}

// Every loudness chart runs from TOP down to BOTTOM, so they can be compared.
// 0 dB is about the loudest a single pitch can be: a full-height pure tone.
export const TOP = 0, BOTTOM = -100;
/** Height of a level in decibels above the foot of a loudness chart. */
export const heightOf = (dB, h) =>
  Math.max(0, Math.min(1, (dB - BOTTOM) / (TOP - BOTTOM))) * (h - FOOT - 8);

/** The side numbers for loudness. Multiples of 24, so section 4's steps all land on them. */
export const loudnessAxis = (ctx, c, w, h, lines) =>
  sideAxis(ctx, c, w, [0, -24, -48, -72, -96].map(dB => [h - FOOT - heightOf(dB, h), dB]), lines);

export const decibels = v => 20 * Math.log10(Math.max(1e-9, Math.abs(v)));

/**
 * Bars for the bands, each in front of a wider grey one for the original at the same
 * moment. (Lines looked like the peak markers on a level meter.) `colourOf(b)` picks the front colour.
 */
export function bandBars(ctx, c, w, h, original, shown, colourOf) {
  const bar = (b, height, inset) => ctx.fillRect(bandX(b, w) + inset, h - FOOT - height, bandX(b + 1, w) - bandX(b, w) - 2 * inset, height);
  original.forEach((height, b) => {
    ctx.fillStyle = c.muted;
    bar(b, height, 1);
    if (!shown) return;
    ctx.fillStyle = c.bg;  // a thin gap, so that the two can be told apart
    bar(b, shown[b] && shown[b] + 1, 2.5);
    ctx.fillStyle = colourOf(b);
    bar(b, shown[b], 3.5);
  });
}
