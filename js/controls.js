// Builds slider / colour / toggle rows from small descriptors.
// Each control reads and writes one key of a section's state object.

let uid = 0;

// Units and terms in control readouts are wrapped in <abbr> so a hover (or a
// screen reader) explains them. Format functions return trusted HTML.
export const PX = `<abbr title="Pixels: CSS pixels, each about 1/96 of an inch at normal zoom">px</abbr>`;

/**
 * Range slider. Optional toSlider/fromSlider map between state values and
 * slider positions (e.g. a log scale for zoom).
 */
export function range(parent, state, d, onInput) {
  const {
    key, label, min, max, step = 1,
    format = v => `${v.toFixed(step < 1 ? 1 : 0)} ${PX}`,
    toSlider = v => v, fromSlider = v => v,
  } = d;
  const id = `ctl-${key}-${++uid}`;
  const row = el("div", "control");
  row.innerHTML = `
    <label for="${id}">${label}</label>
    <input id="${id}" type="range" min="${min}" max="${max}" step="${step}">
    <output for="${id}"></output>`;
  const input = row.querySelector("input");
  const out = row.querySelector("output");
  const show = () => {
    out.innerHTML = format(state[key]);
    input.setAttribute("aria-valuetext", out.textContent);  // the value shown, not the slider's position
  };
  const sync = () => {
    input.value = toSlider(state[key]);
    show();
  };
  input.addEventListener("input", () => {
    state[key] = fromSlider(+input.value);
    show();
    onInput(key);
  });
  sync();
  parent.append(row);
  return {
    input,
    sync,
    setMax(m) { input.max = toSlider(m); },
  };
}

export function colour(parent, state, { key, label }, onInput) {
  const id = `ctl-${key}-${++uid}`;
  const row = el("div", "control");
  row.innerHTML = `<label for="${id}">${label}</label><input id="${id}" type="color"><output></output>`;
  const input = row.querySelector("input");
  input.value = state[key];
  input.addEventListener("input", () => {
    state[key] = input.value;
    onInput(key);
  });
  parent.append(row);
  return { input, sync() { input.value = state[key]; } };
}

export function toggle(parent, state, { key, label }, onInput) {
  const id = `ctl-${key}-${++uid}`;
  const row = el("div", "control toggle");
  row.innerHTML = `<label for="${id}">${label}</label><input id="${id}" type="checkbox"><output></output>`;
  const input = row.querySelector("input");
  input.checked = !!state[key];
  input.addEventListener("change", () => {
    state[key] = input.checked;
    onInput(key);
  });
  parent.append(row);
  return { input, sync() { input.checked = !!state[key]; } };
}

/**
 * Drop-down menu. options: [[value, label, title?], ...]. Options can't hold
 * markup, so a title (tooltip) explains any abbreviations in the label.
 */
export function select(parent, state, { key, label, options }, onInput) {
  const id = `ctl-${key}-${++uid}`;
  const row = el("div", "control wide");
  row.innerHTML = `<label for="${id}">${label}</label><select id="${id}"></select>`;
  const input = row.querySelector("select");
  for (const [value, text, title] of options) {
    const opt = new Option(text, value);
    if (title) opt.title = title;
    input.add(opt);
  }
  const showTitle = () => {
    const t = input.selectedOptions[0]?.title;
    if (t) input.title = t;
    else input.removeAttribute("title");
  };
  showTitle();
  input.addEventListener("change", showTitle);
  input.value = state[key];
  input.addEventListener("change", () => {
    state[key] = input.value;
    onInput(key);
  });
  parent.append(row);
  return { input, sync() { input.value = state[key]; showTitle(); } };
}

/**
 * One row with a colour picker per layer, to keep sections with many
 * colours short on a phone. Binds to state.layers[i].colour.
 */
export function colours(parent, state, { label }, onInput) {
  const row = el("div", "control colours wide");
  row.innerHTML = `<label>${label}</label><div class="pickers"></div>`;
  const box = row.querySelector(".pickers");
  const inputs = state.layers.map((layer, i) => {
    const input = document.createElement("input");
    input.type = "color";
    input.value = layer.colour;
    input.title = input.ariaLabel = `${layer.name || `Colour ${i + 1}`} colour`;
    input.addEventListener("input", () => {
      layer.colour = input.value;
      onInput("colour");
    });
    box.append(input);
    return input;
  });
  parent.append(row);
  return { sync() { inputs.forEach((inp, i) => (inp.value = state.layers[i].colour)); } };
}

/** A small heading between groups of controls (e.g. one per colour). */
export function heading(parent, state, { label }) {
  const h = el("h3", "control-heading");
  h.textContent = label;
  parent.append(h);
  return { sync() {} };
}

function el(tag, cls) {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
}
