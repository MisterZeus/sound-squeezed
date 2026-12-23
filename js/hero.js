// The header: a long wave is squeezed into a small packet under the title. It
// plays once, in about four seconds; Replay runs it again. Readers who ask for
// reduced motion get the finished picture.

import { random } from "./sounds.js";

const SECONDS = 4, BARS = 120, BLOCKS = 10;

export function initHero(hero) {
  if (!hero) return;
  const canvas = document.createElement("canvas");
  canvas.className = "hero-wave";
  canvas.setAttribute("aria-hidden", "true");
  hero.prepend(canvas);
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "hero-pause";
  button.textContent = "Replay";
  button.setAttribute("aria-label", "Replay the title animation");
  hero.append(button);

  const next = random(4);
  const tall = Array.from({ length: BARS }, (_, i) =>
    0.12 + 0.88 * Math.abs(Math.sin(i * 0.21) * Math.sin(i * 0.057 + 0.6)) * (0.55 + 0.45 * next()));
  let start = performance.now(), frame = 0, visible = true;

  function draw(p) {
    const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    const e = p * p * (3 - 2 * p), style = getComputedStyle(hero);
    ctx.fillStyle = style.getPropertyValue("--ink").trim();
    const size = Math.min(26, w / 16), packed = BLOCKS * (size + 4), full = w * 1.04;
    const wide = full + (packed - full) * e, step = wide / BARS, middle = h / 2;
    for (let i = 0; i < BARS; i++) {
      const block = Math.floor((i / BARS) * BLOCKS);
      const loose = (w - wide) / 2 + i * step;
      const home = (w - packed) / 2 + block * (size + 4) + 2 + ((i % (BARS / BLOCKS)) / (BARS / BLOCKS)) * size;
      const settle = Math.max(0, (e - 0.75) * 4);
      const x = loose + (home - loose) * settle;
      const high = tall[i] * h * 0.9 * (1 - settle) + size * settle;
      const thick = Math.max(1, step * 0.55 * (1 - settle) + (size / (BARS / BLOCKS) + 0.6) * settle);
      ctx.fillRect(x, middle - high / 2, thick, high);
    }
  }
  function tick(now) {
    const p = still.matches || !visible ? 1 : Math.min(1, Math.max(0, (now - start) / 1000 - 0.5) / SECONDS);
    draw(p);
    frame = p < 1 ? requestAnimationFrame(tick) : 0;
  }
  function run() {
    cancelAnimationFrame(frame);
    button.hidden = still.matches;
    tick(performance.now());
  }
  button.addEventListener("click", () => { start = performance.now(); run(); });
  new ResizeObserver(run).observe(hero);
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(hero);
  still.addEventListener("change", run);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", run);
}
