import { useCallback, useEffect, useState } from "react";
import { safeGet, safeSet } from "./storage";

// Small synthesised effects: no audio files. Sound is a bonus, so nothing here may throw or log, and the
// audio context is only made once the browser allows it (after a click, tap or key press).

/**
 * Where the sound is heard. Each remembers its own choice on this device, as the defaults differ: a
 * classroom has one projector but thirty students' devices.
 */
export type SoundPlace = "solo" | "projector" | "student";
const DEFAULT_ON: Record<SoundPlace, boolean> = { solo: true, projector: true, student: false };
const storageKey = (place: SoundPlace) => `gg-sound-${place}`;

export type Effect =
  | { name: "pin" }
  | { name: "lock" }
  /** one of the last seconds; `left` 1 sounds different */
  | { name: "tick"; left: number }
  /** `after` in seconds, for when another effect goes first */
  | { name: "reveal"; score: number; after?: number }
  | { name: "finish" };

type Note = { hz: number; to?: number; at: number; long: number; wave?: OscillatorType; gain?: number };

const C5 = 523, E5 = 659, G5 = 784, C6 = 1047, E6 = 1319;

function notes(e: Effect): Note[] {
  switch (e.name) {
    case "pin":
      return [{ hz: 620, to: 210, at: 0, long: 0.12, wave: "triangle", gain: 2 }];
    case "lock":
      return [{ hz: G5 / 2, at: 0, long: 0.07 }, { hz: G5, at: 0.07, long: 0.1 }];
    case "tick":
      return [{ hz: e.left === 1 ? 1320 : 880, at: 0, long: e.left === 1 ? 0.12 : 0.05, gain: 0.7 }];
    case "reveal": {
      // the closer the guess, the longer and higher the run; a far one just sinks a little
      const run = e.score >= 5000 ? [C5, E5, G5, C6, E6] : e.score >= 3500 ? [C5, E5, G5, C6] : e.score >= 1500 ? [C5, E5, G5] : [330, 262];
      return run.map((hz, i) => ({ hz, at: (e.after ?? 0) + i * 0.09, long: i === run.length - 1 ? 0.28 : 0.1 }));
    }
    case "finish":
      return [
        { hz: C5, at: 0, long: 0.12 }, { hz: C5, at: 0.14, long: 0.08 }, { hz: C5, at: 0.24, long: 0.08 }, { hz: G5, at: 0.36, long: 0.2 },
        { hz: E5, at: 0.58, long: 0.12 }, { hz: G5, at: 0.72, long: 0.12 }, { hz: C6, at: 0.86, long: 0.45 }, { hz: E5, at: 0.86, long: 0.45, gain: 0.6 },
      ];
  }
}

let ctx: AudioContext | null = null;
let gesture = false;

/** The audio context, made on first use, or null when it isn't allowed yet or doesn't exist here. */
function audio(): AudioContext | null {
  try {
    if (!(navigator.userActivation?.hasBeenActive ?? gesture)) return null;
    ctx ??= new AudioContext();
    if (ctx.state !== "running") ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

function play(effect: Effect) {
  const c = audio();
  if (!c) return;
  const ring = () => {
    try {
      for (const n of notes(effect)) {
        const start = c.currentTime + 0.01 + n.at;
        const osc = c.createOscillator(), vol = c.createGain();
        osc.type = n.wave ?? "square";
        osc.frequency.setValueAtTime(n.hz, start);
        if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to, start + n.long);
        vol.gain.setValueAtTime(0.05 * (n.gain ?? 1), start);
        vol.gain.exponentialRampToValueAtTime(0.0001, start + n.long);
        osc.connect(vol).connect(c.destination);
        osc.start(start);
        osc.stop(start + n.long + 0.02);
      }
    } catch { /* no sound */ }
  };
  if (c.state === "running") return ring();
  // Just being woken up. If that takes long the moment has passed, so stay quiet.
  const asked = performance.now();
  c.resume().then(() => { if (performance.now() - asked < 400) ring(); }, () => {});
}

export interface Sound {
  on: boolean;
  toggle: () => void;
  /** silent when muted */
  play: (e: Effect) => void;
}

export function useSound(place: SoundPlace): Sound {
  const [on, setOn] = useState(() => {
    const saved = safeGet(storageKey(place));
    return saved === "on" || saved === "off" ? saved === "on" : DEFAULT_ON[place];
  });
  // iPads only let audio start while a tap or key press is being handled, so wake it up there.
  useEffect(() => {
    if (!on) return;
    const wake = () => { gesture = true; audio(); };
    window.addEventListener("click", wake, true);
    window.addEventListener("keydown", wake, true);
    return () => {
      window.removeEventListener("click", wake, true);
      window.removeEventListener("keydown", wake, true);
    };
  }, [on]);
  const toggle = useCallback(() => {
    setOn(!on);
    safeSet(storageKey(place), on ? "off" : "on");
    if (!on) play({ name: "lock" });
  }, [on, place]);
  const playIfOn = useCallback((e: Effect) => { if (on) play(e); }, [on]);
  return { on, toggle, play: playIfOn };
}

/** Ticks through the last five seconds of a round. */
export function useTick(sound: Sound, seconds: number, running: boolean) {
  useEffect(() => {
    if (running && seconds >= 1 && seconds <= 5) sound.play({ name: "tick", left: seconds });
  }, [seconds, running]);
}
