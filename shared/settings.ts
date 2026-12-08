import { device } from "./device";
import manifest from "../src/appmeta/manifest.json";
import { MAX_BPM, MIN_BPM, patternForSignature, type ColourScheme } from "../src/metronome";

const requestOptions = { timeout: 2000 };

function integer(value: unknown, min: number, max: number): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value : undefined;
}

export async function loadSetup() {
  const setup = await device.AppsSettingsGet({ app_id: manifest.id }, requestOptions);
  if (setup.version !== 1) return {};
  const values = setup.values;
  // The previous key could contain an automatically stored 5% default.
  const volume = values.speaker_volume;
  const scheme: ColourScheme = values.colour_scheme === "lcd" || values.colour_scheme === "earthy"
    ? values.colour_scheme : "neutral";
  return {
    bpm: integer(values.default_bpm, MIN_BPM, MAX_BPM),
    pattern: patternForSignature(values.default_signature),
    volume: typeof volume === "string" && /^(?:[1-9]?[05]|100)$/.test(volume)
      ? Number(volume) : undefined,
    scheme,
  };
}

export async function applySpeakerVolume(volume: number, isOpen: () => boolean): Promise<void> {
  const current = await device.AudioVolumeGet(requestOptions);
  if (isOpen() && current.volume !== volume) {
    await device.AudioVolumeSet({ volume, silent: 1 }, requestOptions);
  }
}
