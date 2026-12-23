// Drawing helpers for the charts. Every chart asks `prepare` for a cleared
// canvas at the screen's own resolution, measured in CSS pixels.

import { BANDS, EDGES } from "./codec.js";

export function colours(element) {
  const style = getComputedStyle(element);
  const get = name => style.getPropertyValue(`--${name}`).trim();
  return { fg: get("fg"), bg: get("bg"), muted: get("muted"), line: get("line"), faint: get("faint"), grid: get("grid"),
    accent: get("accent"), second: get("second"), font: style.fontFamily };
}

export function prepare(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const cw = Math.max(1, Math.round(w * dpr)), ch = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.lineJoin = "round";
  return [ctx, w, h];
}

export function text(ctx, c, words, x, y, align = "center", colour = c.muted) {
  ctx.font = `12px ${c.font}`;
  ctx.textAlign = align;
  ctx.fillStyle = colour;
  ctx.fillText(words, x, y);
}

/**
 * A stretch of a wave. at(i) gives a sample; `from` and `n` say which ones.
 * Long stretches are drawn as the tallest and lowest point per pixel.
 */
export function wave(ctx, at, from, n, [left, width], middle, scale, colour, thick) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = thick;
  ctx.beginPath();
  if (n > width * 3) {
    for (let px = 0; px < width; px++) {
      let low = 1, high = -1;
      const a = from + Math.floor((px * n) / width), b = from + Math.floor(((px + 1) * n) / width);
      for (let i = a; i < b; i++) { const v = at(i); if (v < low) low = v; if (v > high) high = v; }
      ctx.lineTo(left + px, middle - high * scale);
      ctx.lineTo(left + px, middle - low * scale);
    }
  } else {
    for (let i = 0; i < n; i++) ctx.lineTo(left + (i / (n - 1)) * width, middle - at(from + i) * scale);
  }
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

/** Height for a level in decibels, on a chart from `top` down to `bottom`. */
export const heightOf = (dB, h, top, bottom) =>
  Math.max(0, Math.min(1, (dB - bottom) / (top - bottom))) * (h - FOOT - 6);

export const decibels = v => 20 * Math.log10(Math.max(1e-9, Math.abs(v)));
