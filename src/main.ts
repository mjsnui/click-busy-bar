import { applySpeakerVolume, loadSetup } from "@shared/settings";
import { createDisplay } from "./display";
import {
  clamp, FIELDS, MAX_BEATS, MAX_BPM, MAX_DIVISIONS, MIN_BPM, patternForSignature,
  type Preferences, type View,
} from "./metronome";
import manifest from "./appmeta/manifest.json";

const STORAGE_KEY = "metronome.v1";
const AUDIO_URL = `http://${__BUSY_ADDR__}/api/audio/play`;
const SAVE_DELAY_MS = 2000;
const SPEAKER_PREROLL_MS = 160;
const TAP_TIMEOUT_MS = 2100;
const MINUTE_MS = 60000;
const SOUND_BODIES = {
  accent: soundBody("accent"),
  beat: soundBody("beat"),
  division: soundBody("division"),
  silence: soundBody("silence"),
};

type Timer = ReturnType<typeof setTimeout>;

const defaults: Preferences = { bpm: 120, beats: 4, divisions: 1, sound: true };

function soundBody(sound: string): string {
  return JSON.stringify({ application_name: manifest.id, path: `sounds/${sound}.snd` });
}

function restore(): Preferences {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return { ...defaults };
    const data = JSON.parse(stored) as {
      bpm?: unknown; beats?: unknown; signature?: unknown; divisions?: unknown;
      rhythm?: unknown; sound?: unknown;
    } | null;
    const integer = (value: unknown, fallback: number, min: number, max: number) =>
      typeof value === "number" && Number.isInteger(value) ? clamp(value, min, max) : fallback;
    // Version 0.3 stored numbered patterns. Preserve their closest core rhythm.
    const previousRhythm = integer(data?.rhythm, 0, 0, 7);
    const previousDivisions = previousRhythm >= 5 ? 2 : Math.min(previousRhythm + 1, 3);
    // Version 0.6 stored a signature and kept a separate rhythm for simple meters.
    const previousPattern = patternForSignature(data?.signature);
    return {
      bpm: integer(data?.bpm, defaults.bpm, MIN_BPM, MAX_BPM),
      beats: previousPattern?.beats ?? integer(data?.beats, defaults.beats, 1, MAX_BEATS),
      divisions: previousPattern?.divisions === 3 ? 3 : integer(data?.divisions, previousDivisions, 1, MAX_DIVISIONS),
      sound: typeof data?.sound === "boolean" ? data.sound : defaults.sound,
    };
  } catch (error) {
    console.error(`${manifest.id}: restore: ${String(error)}`);
    return { ...defaults };
  }
}

function main(): void {
  const view: View = {
    ...restore(), scheme: "neutral", field: "tempo", running: false, tapping: false,
    taps: 0, beat: -1, swing: false,
  };
  const display = createDisplay(view);
  const tapTimes: number[] = [];

  let exiting = false;
  let ready = false;
  let beatDeadline = 0;
  let nextPulse = 0;
  let pulseTimer: Timer | undefined;
  let saveTimer: Timer | undefined;
  let tapTimeout: Timer | undefined;
  let okDown: number | undefined;

  let audioBusy = false;
  let audioUsed = false;
  let stopQueued = false;
  let warmQueued = false;
  let audioRetryAt = 0;
  let audioReadyAt = 0;

  function save(): void {
    saveTimer = undefined;
    const { bpm, beats, divisions, sound } = view;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ bpm, beats, divisions, sound }));
    } catch (error) {
      console.error(`${manifest.id}: save: ${String(error)}`);
    }
  }

  function saveSoon(): void {
    if (saveTimer !== undefined) clearTimeout(saveTimer);
    saveTimer = setTimeout(save, SAVE_DELAY_MS);
  }

  function audioSettled(): void {
    audioBusy = false;
    if (stopQueued) {
      stopAudioRequest();
    } else if (warmQueued) {
      warmQueued = false;
      playSound("silence");
    }
  }

  function stopAudioRequest(): void {
    stopQueued = false;
    if (!audioUsed) {
      audioSettled();
      return;
    }
    audioUsed = false;
    audioBusy = true;
    void fetch(AUDIO_URL, { method: "DELETE" }).then((response) => {
      if (!response.ok && response.status !== 410) throw new Error(`HTTP ${response.status}`);
    }).catch((error: unknown) => {
      console.error(`${manifest.id}: stop sound: ${String(error)}`);
    }).then(audioSettled);
  }

  function stopAudio(): void {
    warmQueued = false;
    if (audioBusy) stopQueued = true;
    else stopAudioRequest();
  }

  function playSound(sound: keyof typeof SOUND_BODIES): void {
    if (exiting || audioBusy || Date.now() < audioRetryAt) return;
    audioUsed = true;
    audioBusy = true;
    // Reuse the request body and check only the status on each pulse.
    void fetch(AUDIO_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: SOUND_BODIES[sound],
    }).then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    }).then(() => {
      audioRetryAt = 0;
      audioSettled();
    }, (error: unknown) => {
      if (!audioRetryAt) console.error(`${manifest.id}: audio: ${String(error)}`);
      audioRetryAt = Date.now() + 1000;
      audioSettled();
    });
  }

  function warmSpeaker(): void {
    audioReadyAt = Date.now() + SPEAKER_PREROLL_MS;
    if (audioBusy) warmQueued = true;
    else playSound("silence");
  }

  function scheduleBeat(): void {
    pulseTimer = setTimeout(tick, Math.max(1, Math.ceil(beatDeadline - Date.now())));
  }

  function tick(): void {
    pulseTimer = undefined;
    if (!view.running) return;

    const { beats, divisions } = view;
    const interval = MINUTE_MS / view.bpm / divisions;
    const delay = Date.now() - beatDeadline;
    if (delay < 0) {
      if (delay < -2 * interval) beatDeadline = Date.now();
      scheduleBeat();
      return;
    }

    // Absolute deadlines prevent drift. Skip missed pulses instead of bunching clicks.
    const missed = Math.floor(delay / interval);
    const pulse = nextPulse + missed;
    const slot = pulse % divisions;
    const beatNumber = Math.floor(pulse / divisions);
    const beat = beatNumber % beats;
    nextPulse = pulse + 1;
    beatDeadline += (missed + 1) * interval;
    const now = Date.now();
    if (view.sound && now >= audioReadyAt && beatDeadline - now >= Math.min(50, interval / 2)) {
      playSound(slot ? "division" : beat === 0 ? "accent" : "beat");
    }

    if (slot === 0 || missed > 0) {
      view.beat = beat;
      view.swing = beatNumber % 2 !== 0;
      display.update();
    }
    scheduleBeat();
  }

  function stopMetronome(): void {
    if (!view.running) return;
    view.running = false;
    view.beat = -1;
    view.swing = false;
    if (pulseTimer !== undefined) clearTimeout(pulseTimer);
    pulseTimer = undefined;
    if (view.sound) stopAudio();
  }

  function toggleMetronome(): void {
    if (view.running) {
      stopMetronome();
      return;
    }
    view.running = true;
    nextPulse = 0;
    if (view.sound) {
      warmSpeaker();
      beatDeadline = audioReadyAt;
      scheduleBeat();
    } else {
      beatDeadline = Date.now();
      tick();
    }
  }

  function toggleSound(): void {
    view.sound = !view.sound;
    if (view.running) {
      if (view.sound) warmSpeaker();
      else stopAudio();
    }
    saveSoon();
  }

  function setTempo(bpm: number): void {
    const value = clamp(bpm, MIN_BPM, MAX_BPM);
    if (value === view.bpm) return;

    const previousBpm = view.bpm;
    view.bpm = value;
    if (pulseTimer !== undefined) {
      const now = Date.now();
      beatDeadline = now + Math.max(0, beatDeadline - now) * previousBpm / value;
      clearTimeout(pulseTimer);
      scheduleBeat();
    }
    saveSoon();
  }

  function setDivisions(divisions: number): void {
    const previous = view.divisions;
    if (divisions === previous) return;
    view.divisions = divisions;
    if (pulseTimer !== undefined) {
      const nextBeat = Math.ceil(nextPulse / previous);
      beatDeadline += (nextBeat * previous - nextPulse) * MINUTE_MS / view.bpm / previous;
      nextPulse = nextBeat * divisions;
      clearTimeout(pulseTimer);
      scheduleBeat();
    }
    saveSoon();
  }

  function setBeats(beats: number): void {
    if (beats === view.beats) return;
    view.beats = beats;
    if (view.beat >= 0) view.beat = Math.floor((nextPulse - 1) / view.divisions) % beats;
    saveSoon();
  }

  function adjust(delta: number): void {
    switch (view.field) {
      case "tempo":
        setTempo(view.bpm + delta);
        break;
      case "beats":
        setBeats(clamp(view.beats + delta, 1, MAX_BEATS));
        break;
      case "rhythm":
        setDivisions(clamp(view.divisions + delta, 1, MAX_DIVISIONS));
        break;
    }
    display.update();
  }

  function resetTaps(): void {
    if (tapTimeout !== undefined) clearTimeout(tapTimeout);
    tapTimeout = undefined;
    tapTimes.length = 0;
    view.taps = 0;
    okDown = undefined;
  }

  function tap(time: number): void {
    const previous = tapTimes[tapTimes.length - 1];
    if (previous !== undefined && time - previous < 200) return;
    if (previous !== undefined && time - previous > TAP_TIMEOUT_MS) tapTimes.length = 0;
    tapTimes.push(time);
    if (tapTimes.length > 5) tapTimes.shift();
    view.taps = Math.min(4, tapTimes.length);
    if (tapTimes.length > 1) {
      setTempo(Math.round(MINUTE_MS * (tapTimes.length - 1) / (time - tapTimes[0])));
    }
    if (tapTimeout !== undefined) clearTimeout(tapTimeout);
    tapTimeout = setTimeout(() => {
      resetTaps();
      display.update();
    }, TAP_TIMEOUT_MS);
  }

  function toggleTap(): void {
    resetTaps();
    view.tapping = !view.tapping;
    view.field = "tempo";
  }

  function exit(): void {
    exiting = true;
    display.stop();
    resetTaps();
    stopMetronome();
    if (!stopQueued) stopAudio();
    if (saveTimer !== undefined) {
      clearTimeout(saveTimer);
      save();
    }
    setTimeout(unbind, 0);
  }

  const unbind = listen("input", (event) => {
    if (exiting) return;
    if (!ready) {
      if (event.key === "back" && event.action === "short") exit();
      return;
    }
    if (event.key === "encoder") {
      adjust(event.delta);
      return;
    }
    if (event.action === "long") {
      if (event.key === "ok") toggleTap();
      else if (event.key === "start") toggleSound();
      else return;
      display.update();
      return;
    }
    if (event.key === "ok" && event.action === "press" && view.tapping) {
      // Measure key-down time only after the device confirms a tap on release.
      okDown = Date.now();
    }
    if (event.action !== "short") return;

    switch (event.key) {
      case "start":
        toggleMetronome();
        break;
      case "ok":
        if (view.tapping) {
          tap(okDown ?? Date.now());
          okDown = undefined;
        } else {
          view.field = FIELDS[(FIELDS.indexOf(view.field) + 1) % FIELDS.length];
        }
        break;
      case "back":
        if (!view.tapping) {
          exit();
          return;
        }
        toggleTap();
        // Firmware can clear the canvas on Back even while the JS app is active.
        display.redraw();
        return;
    }
    display.update();
  });

  async function start(): Promise<void> {
    const setup = await loadSetup().catch((error: unknown) => {
      console.error(`${manifest.id}: settings: ${String(error)}`);
      return undefined;
    });
    if (exiting) return;
    view.bpm = setup?.bpm ?? view.bpm;
    if (setup?.pattern) {
      view.beats = setup.pattern.beats;
      view.divisions = setup.pattern.divisions;
    }
    view.scheme = setup?.scheme ?? view.scheme;
    if (setup?.volume !== undefined) {
      await applySpeakerVolume(setup.volume, () => !exiting).catch((error: unknown) => {
        console.error(`${manifest.id}: volume: ${String(error)}`);
      });
    }
    if (exiting) return;
    ready = true;
    display.update();
  }

  void start().catch((error: unknown) => {
    console.error(`${manifest.id}: start: ${String(error)}`);
  });
}

main();
