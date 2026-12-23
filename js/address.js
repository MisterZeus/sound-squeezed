// Keeps the playground's settings in the address bar, so the page's own address
// can be shared, but only while the playground is on screen. Anywhere else a
// refresh should bring the reader back to where they were, which this also does.
// The same file is used by Colour Dots, Helpful Noise and Sound, Squeezed.

const PREFIX = "#playground?";
let current = "";      // the playground's settings, whether the bar shows them or not
let onScreen = false;
let timer;

const show = hash => history.replaceState(null, "", hash || location.pathname + location.search);

/** Start watching the playground's section. */
export function watchPlayground(section) {
  new IntersectionObserver(entries => {
    onScreen = entries.at(-1).isIntersecting;
    clearTimeout(timer);
    if (onScreen && current) show(current);
    else if (!onScreen && location.hash.startsWith(PREFIX)) show("");
  }).observe(section);
}

/** The settings as the address shows them: PREFIX, then the query. */
export const addressFor = query => PREFIX + query;

/** The settings have changed. Waits for a pause, as browsers limit how often this can happen. */
export function setAddress(query) {
  current = addressFor(query);
  clearTimeout(timer);
  if (onScreen) timer = setTimeout(() => show(current), 250);
}

/** The query of a playground link in the address, or null if there's none. */
export function readAddress() {
  if (!location.hash.startsWith(PREFIX)) return null;
  current = location.hash;
  return location.hash.slice(PREFIX.length);
}

/** Whether the page was opened afresh. A refresh, or Back, keeps the reader's place instead. */
export const openedAfresh = () =>
  !["reload", "back_forward"].includes(performance.getEntriesByType("navigation")[0]?.type);

// --- keeping the reader's place ---------------------------------------------------
// Browsers put a refreshed page back where it was, but these pages build their
// demos as they load, so the browser measures too soon and can land sections away.
// Remembering the section, and how far into it, survives that.

const PLACE = "place:" + location.pathname;
const sections = () => [...document.querySelectorAll(".demo")];

function savePlace() {
  const all = sections(), at = all.findLastIndex(s => s.getBoundingClientRect().top <= 1);
  const place = at < 0 ? { at, by: scrollY } : { at, by: -all[at].getBoundingClientRect().top };
  try { sessionStorage.setItem(PLACE, JSON.stringify(place)); } catch { /* storage is off: the browser does its best */ }
}

function returnToPlace() {
  let place;
  try { place = JSON.parse(sessionStorage.getItem(PLACE)); } catch { return; }
  if (!place || !Number.isFinite(place.by)) return;
  const section = sections()[place.at];
  const go = () => scrollTo({ top: (section ? section.getBoundingClientRect().top + scrollY : 0) + place.by, behavior: "instant" });
  // Demos can still change height as they first draw, so hold on for a moment,
  // unless the reader moves first.
  history.scrollRestoration = "manual";
  const moves = ["wheel", "touchstart", "pointerdown", "keydown"];
  const holding = setInterval(go, 50);
  const stop = () => {
    clearInterval(holding);
    history.scrollRestoration = "auto";
    moves.forEach(e => removeEventListener(e, stop));
  };
  moves.forEach(e => addEventListener(e, stop, { passive: true }));
  setTimeout(stop, 1500);
  go();
}

/** Bring the reader back after a refresh. Call it once every section is built. */
export function keepPlace() {
  if (!openedAfresh()) returnToPlace();
  addEventListener("pagehide", savePlace);
  document.addEventListener("visibilitychange", () => { if (document.hidden) savePlace(); });
}
