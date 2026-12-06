import settings from "./appmeta/settings.json";

export const MIN_BPM = 30;
export const MAX_BPM = 252;
export const MAX_BEATS = 10;
export const MAX_DIVISIONS = 3;
export const FIELDS = ["tempo", "beats", "rhythm"] as const;
export type ColourScheme = "neutral" | "lcd" | "earthy";

export function patternForSignature(signature: unknown): Pick<Preferences, "beats" | "divisions"> | undefined {
  const preset = settings.fields.default_signature.options.find(({ value }) => value === signature);
  if (!preset) return undefined;
  const [numerator, denominator] = preset.value.split("/").map(Number);
  if (denominator === 8 && (numerator === 6 || numerator === 9 || numerator === 12)) {
    return { beats: numerator / 3, divisions: 3 };
  }
  return { beats: numerator, divisions: 1 };
}

export type Preferences = {
  bpm: number;
  beats: number;
  divisions: number;
  sound: boolean;
};

export type View = Preferences & {
  scheme: ColourScheme;
  field: typeof FIELDS[number];
  running: boolean;
  tapping: boolean;
  taps: number;
  beat: number;
  swing: boolean;
};

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
