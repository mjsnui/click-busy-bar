import type { DeviceFont, DisplayDrawParams } from "@busy-app/busy-lib";
import { device } from "@shared/device";
import manifest from "./appmeta/manifest.json";
import type { ColourScheme, View } from "./metronome";

type Element = NonNullable<DisplayDrawParams["elements"]>[number];
type Screen = "front" | "back";

const REAR_INK = "#111111FF";
const LIGHT = "#DDDDDDFF";
const BLACK = "#000000FF";
const RAIL_COLUMNS = 5;
const REAR_RAIL_Y = 50;
const REAR_MARK_DIM = "#777777";
const REAR_MARK_LIT = "#121212";
const SELECTOR_X = { rhythm: 5, tempo: 25, beats: 66 };
const COLOURS: Record<ColourScheme, { bpm: string; rhythm: string }> = {
  neutral: { bpm: "#F5F2D9FF", rhythm: "#FFDC84FF" },
  lcd: { bpm: "#221206FF", rhythm: "#221206FF" },
  earthy: { bpm: "#CDD0C3FF", rhythm: "#CD975BFF" },
};
const RHYTHMS = [
  { label: "SINGLE", width: 34 },
  { label: "DOUBLE", width: 35 },
  { label: "TRIPLET", width: 34 },
];

function image(
  id: string, display: Screen, name: string, x: number, y: number, z_index = 1,
): Extract<Element, { type: "image" }> {
  return { id, type: "image", display, x, y, z_index, align: "top_left", path: `images/${name}.png` };
}

function text(
  id: string, display: Screen, label: string, x: number, y: number,
  font: DeviceFont, color: string,
): Element {
  return { id, type: "text", display, text: label, x, y, font, color, align: "top_left", z_index: 2 };
}

function bitmap(id: string, x: number, y: number, rows: string[], colors: string[]): Element {
  return {
    id, type: "xpmbitmap", display: "back", x, y, z_index: 2, align: "top_left",
    data: [
      "! XPM2", `${rows[0].length} ${rows.length} ${colors.length + 1} 1`,
      ". c None", ...colors.map((color, i) => `${i} c ${color}`), ...rows,
    ].join("\n"),
  };
}

function frontSettings(view: View): Element[] {
  const colours = COLOURS[view.scheme];
  return [
    text("front-value", "front", String(view.bpm), 14, 1, "extra_large", colours.bpm),
    image("front-detail", "front", `front_${view.scheme}_count_${view.beats}`, 64, 3, 2),
    text("front-rhythm", "front", `${view.divisions}x`, 3, 2, "tiny", colours.rhythm),
  ];
}

function frontPulse(view: View): Element[] {
  const needle = view.beat < 0 ? "center" : view.swing ? "left" : "right";
  const prefix = `front_${view.scheme}`;
  const beat = Math.max(0, view.beat);
  const x = 39 + (beat % RAIL_COLUMNS) * 5;
  const y = view.beats <= RAIL_COLUMNS ? 6 : 2 + Math.floor(beat / RAIL_COLUMNS) * 7;
  return [
    image("front-needle", "front", `${prefix}_needle_${needle}`, 3, 12),
    image("front-beat-highlight", "front", `${prefix}_beat_highlight`, x, y, 2),
  ];
}

function rearSettings(view: View): Element[] {
  const digits = String(view.bpm).padStart(3, " ");
  const rhythm = RHYTHMS[view.divisions - 1];
  const twoDigits = view.beats === 10;
  const focus = {
    tempo: { x: 49, width: 21 },
    beats: { x: 114, width: 29 },
    rhythm: { x: 5, width: rhythm.width },
  }[view.field];
  const ink = (label: View["field"]) => view.field === label ? LIGHT : REAR_INK;
  return [
    ...Array.from(digits, (digit, i) =>
      image(`rear-digit-${i}`, "back", `rear_${digit === " " ? 10 : digit}`, 52 + i * 19, 17)),
    image("rear-beat-value", "back", twoDigits ? "rear_ten_beats" : `rear_${view.beats}`, twoDigits ? 115 : 117, 16),
    {
      id: "selected-field", type: "rectangle", display: "back", align: "top_left", z_index: 1,
      ...focus, y: 6, height: 9, fill: "solid", fill_colors: ["#222222FF"], border_width: 0,
    },
    text("bpm-label", "back", "BPM", 52, 6, "small", ink("tempo")),
    text("beat-label", "back", "BEATS", 117, 6, "small", ink("beats")),
    text("pattern", "back", rhythm.label, 8, 6, "small", ink("rhythm")),
    image("sound", "back", view.sound ? "rear_sound_on" : "rear_sound_off", 33, 37),
  ];
}

function controls(view: View): Element[] {
  return [
    image("rear-controls", "back", view.tapping ? "rear_tap_hints" : "rear_play_hints", 0, 59),
    text("start-button", "back", view.tapping ? " " : "START", 6, 60, "tiny", BLACK),
    text("control-top", "back",
      view.tapping ? "Press in time to set tempo" : `Press: play/stop  Hold: ${view.sound ? "mute" : "unmute"}`,
      view.tapping ? 23 : 38, view.tapping ? 61 : 59, "small", LIGHT),
    text("control-bottom", "back", view.tapping ? "(press Back when finished)" : "Press: cycle items  Hold: tap tempo",
      23, 69, "small", LIGHT),
  ];
}

function rearRailGeometry(count: number) {
  const cell = Math.floor(128 / count);
  const mark = Math.min(cell - 1, 12);
  const width = (count - 1) * cell + mark;
  return { cell, mark, width, x: Math.floor((146 - width) / 2) };
}

function rearBeatRail(count: number): Element {
  const { cell, mark, width, x } = rearRailGeometry(count);
  const top = "0".repeat(mark) + ".".repeat(width - mark);
  const bottom = ("0".repeat(mark) + ".".repeat(cell - mark)).repeat(count).slice(0, width);
  return bitmap("back-rail", x, REAR_RAIL_Y, [top, top, bottom, bottom, bottom], [REAR_MARK_DIM]);
}

function rearPulse(view: View): Element[] {
  const active = view.tapping ? view.taps - 1 : view.beat;
  const { cell, mark, x: railX } = rearRailGeometry(view.tapping ? 4 : view.beats);
  let needle = "center";
  let x = 18;
  let y = 33;
  if (view.beat >= 0) {
    needle = view.swing ? "left" : "right";
    x = view.swing ? 11 : 18;
    y = 34;
  }
  return [
    {
      id: "back-beat-highlight", type: "rectangle", display: "back", align: "top_left", z_index: 3,
      x: railX + Math.max(0, active) * cell, y: REAR_RAIL_Y, width: mark, height: 5,
      fill: "solid", fill_colors: [active < 0 ? REAR_MARK_DIM + "FF" : REAR_MARK_LIT + "FF"], border_width: 0,
    },
    image("needle", "back", `needle_${needle}`, x, y),
  ];
}

export function createDisplay(view: View) {
  let shown: string[] = [];
  const sent = new Map<string, string>();
  let drawing = false;
  let stopped = false;
  let invalidated = false;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;

  function update(): void {
    if (stopped || drawing || retry !== undefined) return;
    const values = `${view.bpm}/${view.beats}/${view.divisions}`;
    const pulse = `${view.beats}/${view.beat}/${view.swing}`;
    const count = view.tapping ? 4 : view.beats;
    const keys = [
      view.scheme, `${values}/${view.scheme}`, `${view.field}/${view.scheme}`,
      `${values}/${view.field}/${view.sound}`,
      `${view.sound}/${view.tapping}`,
      `${view.scheme}/${view.beats}`, String(count),
      `${pulse}/${view.scheme}`, `${pulse}/${view.tapping}/${view.taps}`,
    ];
    const build = [
      () => [
        image("front-panel", "front", `front_${view.scheme}_panel`, 0, 0, 0),
        image("rear-panel", "back", "rear_panel", 0, 0, 0),
      ],
      () => frontSettings(view),
      () => [image("front-selector", "front", `front_${view.scheme}_selector`, SELECTOR_X[view.field], 0)],
      () => rearSettings(view), () => controls(view),
      () => [image("front-beats", "front", `front_${view.scheme}_beat_rail_${view.beats}`, 39, 2)],
      () => [rearBeatRail(count)],
      () => frontPulse(view), () => rearPulse(view),
    ];
    const full = invalidated;
    const elements: Element[] = [];
    const changes: [string, string][] = [];
    for (let i = 0; i < keys.length; i++) {
      if (!full && keys[i] === shown[i]) continue;
      for (const element of build[i]()) {
        const id = element.id!;
        const signature = JSON.stringify(element);
        if (full || sent.get(id) !== signature) {
          elements.push(element);
          changes.push([id, signature]);
        }
      }
    }
    if (elements.length === 0) {
      shown = keys;
      return;
    }

    drawing = true;
    invalidated = false;
    void device.DisplayDraw({
      application_name: manifest.id, priority: 50, elements,
    }).then(() => {
      drawing = false;
      shown = keys;
      for (const [id, signature] of changes) sent.set(id, signature);
      failures = 0;
      update();
    }, (error: unknown) => {
      drawing = false;
      if (stopped) return;
      if (full) invalidated = true;
      failures++;
      if (failures === 1) console.error(`${manifest.id}: display: ${String(error)}`);
      if (failures < 3) {
        retry = setTimeout(() => {
          retry = undefined;
          update();
        }, 250 * 2 ** failures);
      }
    });
  }

  function redraw(): void {
    invalidated = true;
    update();
  }

  function stop(): void {
    stopped = true;
    if (retry !== undefined) clearTimeout(retry);
  }

  return { update, redraw, stop };
}
