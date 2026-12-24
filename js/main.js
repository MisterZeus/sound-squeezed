// What each section starts with and which controls it shows. To add a section:
// write its prose in index.html and add an entry here.

import { initAbbrTips } from "./abbr-tips.js";
import { keepPlace, openedAfresh, watchPlayground } from "./address.js";
import { EDGES } from "./codec.js";
import { number, percent } from "./demo.js";
import { initHero } from "./hero.js";
import { PacketDemo, PACKET_HTML, PACKET_READOUT } from "./packet-demo.js";
import { LEAST, MOST, Playground, SIZES } from "./playground.js";
import { RangeDemo } from "./range-demo.js";
import { LostSection, SmearSection } from "./repair-sections.js";
import { BlindTest, LEVELS, RESULTS } from "./blind-test.js";
import { StereoSection } from "./stereo-section.js";
import { GuessNextSection, PathSection, RepeatSection } from "./speech-sections.js";
import { BandSection, HoleSection, PitchSection, PulseSection, RawSection, ShareSection, SliceSection } from "./sections.js";

// Small steps at low bitrates, where the ear can tell, and bigger ones higher up.
/** A slider that stops at these bitrates only. */
const bitrates = values => ({
  kind: "range", key: "bitrate", label: "Bitrate", min: 0, max: values.length - 1,
  toSlider: v => values.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(values[best] - v) ? i : best), 0),
  fromSlider: i => values[i],
  format: v => `${v} <abbr title="Kilobits a second: thousands of bits for each second of sound">kb/s</abbr>`,
});
/** `by` is the gap between bitrates. Without it, gaps grow with the bitrate. */
const bitrate = (min, max, by) => {
  const values = [];
  for (let v = min; v <= max; v += by ? by : v < 32 ? 1 : v < 64 ? 2 : v < 128 ? 4 : 8) values.push(v);
  return bitrates(values);
};
const start = { sound: "music", at: 0.3013, volume: 0.5 };
const dB = `<abbr title="Decibels, a scale for loudness. 10 fewer sounds about half as loud. Here 0 is about the loudest a single pitch can be">dB</abbr>`;
const HEIGHT = "Height of the wave (1 is the limit)";
const COMPARE = { original: "Original", opus: "Opus" };

const SECTIONS = {
  raw: {
    type: RawSection,
    versions: COMPARE,
    charts: [{ name: "wave", side: HEIGHT, label: "A close-up of the sound wave, with the original behind it", caption: "The wave, very close up. Grey is the original." }],
    after: `<div class="sizes" aria-hidden="true"><span>Original</span><div><i class="size-raw"></i></div><span>Opus</span><div><i class="size-opus"></i></div></div>`,
    controls: [bitrate(8, 128)],
    readout: [["raw", "Original, each second"], ["opus", "Opus, each second"], ["times", "Result"], ["file", "This whole sound"]],
    own: true,
    state: { ...start, at: 0.279, method: "opus", bitrate: 64 },
  },
  slices: {
    type: SliceSection,
    versions: COMPARE,
    charts: [{ name: "slices", side: HEIGHT, label: "A tenth of a second of sound, divided into slices", caption: "Each slice is squeezed on its own. The shaded one is at the moment chosen." }],
    controls: [
      { kind: "select", key: "slice", label: "Slice length", options: SIZES.slice(0, 4) },
      bitrate(16, 96),
    ],
    readout: [["count", "Slices a second"], ["samples", "Samples in each"], ["bits", "Bits for each"], ["delay", "Shortest possible delay"]],
    state: { ...start, method: "opus", slice: "960", bitrate: 32 },
  },
  pitches: {
    type: PitchSection,
    versions: { original: "Original", pitches: "Keep pitches", samples: "Keep samples" },
    charts: [
      { name: "wave", side: HEIGHT, label: "One slice of the wave, with its neighbours", caption: "One slice as a wave. The sloping edges overlap its neighbours." },
      { name: "pitch", side: `Loudness of each pitch, in ${dB}`, label: "How strong each pitch in the slice is", caption: "The same slice as pitches. Grey ones are thrown away." },
    ],
    controls: [{ kind: "range", key: "kept", label: "Numbers kept", min: 0, max: 100, step: 1,
      toSlider: v => Math.round(50 * Math.log10(v * 100)), fromSlider: v => 10 ** (v / 50) / 100, format: v => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%` }],
    readout: [["kept", "Numbers kept"], ["pitches", "Sound power kept, as pitches"], ["samples", "Sound power kept, as samples"]],
    state: { ...start, method: "pitches", kept: 0.05 },
  },
  bands: {
    type: BandSection,
    versions: { original: "Original", bands: "Loudness only" },
    charts: [{ name: "bands", side: `Loudness, in ${dB}. Same scale as section 3`, label: "The pitches in one slice, with a level drawn across each band", caption: "Bars are pitches. Each blue line is one band's loudness, rounded to the nearest grey line." }],
    controls: [{ kind: "select", key: "step", label: "Rounded to", options: [["1.5", "1.5 dB: fine"], ["3", "3 dB"], ["6", "6 dB: what Opus sends first"], ["12", "12 dB: very coarse"]] }],
    readout: [["numbers", "Numbers for each slice"], ["second", "Numbers a second"]],
    state: { ...start, method: "bands", step: "3" },
  },
  sharing: {
    type: ShareSection,
    versions: COMPARE,
    charts: [{ name: "share", side: "Bits spent on each band", label: "How many bits each band gets", caption: `<span class="key accent"></span>Shape of the band <span class="key second"></span>Finer loudness` }],
    controls: [bitrate(12, 128)],
    readout: [["bits", "Bits in this slice"], ["loud", "For loudness"], ["plan", "For the sharing plan"], ["shape", "For shapes"], ["empty", "Bands with no shape sent"]],
    state: { ...start, method: "opus", bitrate: 32 },
  },
  pulses: {
    type: PulseSection,
    versions: { original: "Original", pulses: "Pulses" },
    charts: [{ name: "pulses", side: "Strength (1 is the whole band in one pitch)", label: "The pitches of one band, and the pulses that stand in for them", caption: "Grey is the real shape, blue is the pulses. An arrow means a pulse is too tall to fit." }],
    controls: [
      { kind: "range", key: "pulses", label: "Pulses", min: 1, max: 24, format: v => `${v}` },
      { kind: "range", key: "band", label: "Band to show", min: 2, max: 20, format: v => `${number(EDGES[v] * 200)} Hz` },
    ],
    readout: [["size", "This band has"], ["one", "Height of one pulse"], ["match", "Match with the real shape"], ["ways", "Ways to place the pulses"], ["bits", "Bits to say which"], ["rate", "Shapes, all bands"]],
    state: { ...start, method: "pulses", pulses: 4, band: 9 },
  },
  holes: {
    type: HoleSection,
    versions: { original: "Original", empty: "Holes left", filled: "Holes filled" },
    charts: [{ name: "holes", side: `Loudness, in ${dB}. Same scale as section 3`, label: "The pitches Opus rebuilt, with the filled ones in a second colour", caption: `<span class="key accent"></span>Sent <span class="key second"></span>Copied <span class="key third"></span>Noise after a hit` }],
    controls: [bitrate(12, 64)],
    readout: [["pieces", "This slice is in"], ["bits", "Bits in this slice"], ["empty", "Bands with no shape sent"], ["holes", "Filled by copying"], ["gaps", "Filled with noise"], ["cost", "Bits spent on filling"]],
    state: { ...start, method: "filled", bitrate: 12 },
  },
  range: { type: RangeDemo, state: { same: 0.8 } },
  packet: {
    type: PacketDemo,
    versions: null,
    charts: [],
    after: PACKET_HTML,
    controls: [bitrate(12, 96)],
    readout: PACKET_READOUT,
    state: { ...start, method: "opus", bitrate: 32 },
  },
  lost: {
    type: LostSection,
    versions: { arrived: "All arrive", silent: "Gaps silent", covered: "Gaps covered" },
    charts: [{ name: "gaps", side: HEIGHT, label: "A fifth of a second of sound, with the lost slices shaded", caption: `<span class="key accent"></span>Arrived <span class="key second"></span>Made up <span class="key grey"></span>The real thing` }],
    controls: [
      { kind: "range", key: "share", label: "Packets lost", min: 0, max: 40, step: 1, toSlider: v => Math.round(v * 100), fromSlider: v => v / 100, format: percent },
      { kind: "range", key: "run", label: "Lost in a row", min: 1, max: 10, format: v => `${v}` },
    ],
    readout: [["this", "This packet"], ["lost", "Packets lost"], ["gap", "Each gap lasts"]],
    state: { ...start, at: 0.4504, method: "covered", bitrate: 48, share: 0.1, run: 1, turn: 0 },
  },
  smear: {
    type: SmearSection,
    versions: { original: "Original", whole: "Never cut", cut: "Cut at hits" },
    charts: [{ name: "smear", side: `Loudness over time, in <abbr title="Decibels, a scale for loudness. 10 fewer sounds about half as loud. Here 0 is as loud as a sound file can hold">dB</abbr>`, label: "Loudness over 60 thousandths of a second, with the edges of the slices marked", caption: "The shaded part is one slice. The line marks the original." }],
    controls: [bitrate(16, 96), { kind: "toggle", key: "slow", label: "Slow motion" }],
    readout: [["pieces", "This slice is in"], ["length", "Each lasts"], ["bits", "Bits in this slice"]],
    state: { ...start, sound: "taps", at: 0.2005, method: "whole", bitrate: 24, slow: false },
  },
  paths: {
    type: PathSection,
    versions: { original: "Original", speech: "Speech", both: "Both", music: "Music" },
    charts: [{ name: "paths", side: `Loudness, in ${dB}. Same scale as section 3`, label: "How loud each band is, coloured by the path that made it", caption: `<span class="key accent"></span>Speech path <span class="key second"></span>Music path <span class="key grey"></span>Original` }],
    controls: [bitrate(8, 32, 4)],
    readout: [["choice", "Opus would choose"], ["top", "Highest pitch kept"], ["rate", "Real bitrate"]],
    own: true,
    state: { ...start, sound: "voice", at: 0.3, method: "speech", bitrate: 16 },
  },
  guess: {
    type: GuessNextSection,
    versions: { voice: "Voice", guesses: "Guesses", mistakes: "Mistakes" },
    charts: [{ name: "guess", side: HEIGHT, label: "A few thousandths of a second, sample by sample, with the guess for each", caption: `<span class="key accent"></span>Real <span class="key ink"></span>Guess <span class="key second"></span>Mistake` }],
    controls: [
      { kind: "range", key: "look", label: "Looks back at", min: 0, max: 32, format: v => `${v}` },
      { kind: "toggle", key: "loud", label: "Turn up mistakes" },
    ],
    readout: [["look", "Each guess uses"], ["left", "Power left in the mistakes"], ["saved", "Bits saved on each sample"]],
    own: true,
    state: { ...start, sound: "voice", at: 0.1679, method: "mistakes", look: 16, loud: true },
  },
  repeat: {
    type: RepeatSection,
    versions: { voice: "Voice", first: "Mistakes, 1\u00a0guess", second: "Mistakes, 2\u00a0guesses" },
    charts: [{ name: "repeat", side: HEIGHT, label: "A twenty-fifth of a second of what's playing, with the voice's cycles striped", caption: `<span class="key accent"></span>Voice <span class="key grey"></span>1 guess <span class="key second"></span>2 guesses` }],
    controls: [bitrate(8, 32, 4), { kind: "toggle", key: "loud", label: "Turn up mistakes" }],
    readout: [["kind", "This slice is"], ["pitch", "Cycles a second"], ["one", "Power left, 1 guess"], ["two", "Power left, 2 guesses"]],
    own: true,
    state: { ...start, sound: "voice", at: 0.1454, method: "voice", bitrate: 20, loud: true },
  },
  stereo: {
    type: StereoSection,
    sounds: ["wide"],
    versions: { original: "Original", opus: "Opus", shared: "Shared", difference: "Difference" },
    charts: [{ name: "stereo", side: `Loudness, in ${dB}. Same scale as section 3`, label: "How loud the shared part and the difference are in each band, with the bands where no difference is sent shaded", caption: `<span class="key accent"></span>Shared <span class="key second"></span>Difference <span class="key second hollow"></span>Recreated` }],
    controls: [bitrates([12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128, 160])],
    readout: [["sent", "Slice sent as"], ["alone", "Shaded bands"], ["rate", "Real bitrate"]],
    own: true,
    state: { ...start, sound: "wide", at: 0.301, method: "opus", bitrate: 32 },
  },
  blind: {
    type: BlindTest,
    sounds: ["wide", "taps", "voice"],
    versions: {},  // it makes its own buttons
    charts: [{ name: "blind", side: `Loudness, in ${dB}. Same scale as section 3`, label: "How loud each band is in the original and in Opus, once a level is finished", caption: `<span class="key grey"></span>Original <span class="key accent"></span>Opus` }],
    controls: [bitrates(LEVELS)],
    readout: RESULTS,
    own: true,
    state: { ...start, sound: "wide", at: 0, bitrate: LEVELS[0] },
  },
  playground: {
    type: Playground,
    versions: { original: "Original", opus: "Opus", lost: "What was lost" },
    charts: [{ name: "spectrum", side: `Loudness, in ${dB}. Same scale as section 3`, label: "How loud each band is now, with the original's level marked", caption: `<span class="key grey"></span>Original <span class="key accent"></span>Opus <span class="key second"></span>Lost` }],
    controls: [
      bitrate(LEAST, MOST),
      { kind: "select", key: "mode", label: "Path", options: [["auto", "Let Opus choose"], ["speech", "Speech (SILK)"], ["music", "Music (CELT)"], ["both", "Both (hybrid)"]] },
      { kind: "select", key: "slice", label: "Slice length", options: SIZES },
      { kind: "toggle", key: "constant", label: "Same size packets" },
    ],
    readout: [["path", "Path used here"], ["top", "Highest pitch kept"], ["rate", "Real bitrate"], ["size", "All its packets"], ["times", "Result"], ["delay", "Shortest possible delay"]],
    own: true,
    state: { ...start, at: 0, method: "opus", bitrate: 24, mode: "auto", slice: "960", constant: false },
  },
};

initHero(document.querySelector(".hero"));
let playground;
for (const root of document.querySelectorAll(".demo")) {
  const config = SECTIONS[root.dataset.section];
  const demo = new config.type(root, config);
  if (root.id === "playground") playground = demo;
}
const section = document.getElementById("playground");
if (playground.loadFromAddress() && openedAfresh()) section.scrollIntoView();
addEventListener("hashchange", () => { if (playground.loadFromAddress()) section.scrollIntoView(); });
watchPlayground(section);
keepPlace();
initAbbrTips({ focusable: ".text abbr" });
