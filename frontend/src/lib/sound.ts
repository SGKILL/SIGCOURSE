const SOUND_KEY = "sigcourse.sound";
const VOLUME_KEY = "sigcourse.sound.volume";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function read(key: string): boolean {
  try {
    return localStorage.getItem(key) !== "0";
  } catch {
    return true;
  }
}

function write(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // persistencia best-effort
  }
}

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    ctx ??= new AudioContext();
    if (!master) {
      master = ctx.createGain();
      master.gain.value = storedSoundVolume();
      master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

export function soundEnabled(): boolean {
  return read(SOUND_KEY);
}

export function setSoundEnabled(value: boolean): void {
  write(SOUND_KEY, value);
}

/** Volumen de los efectos de la UI (0 a 1). */
export function storedSoundVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_KEY);
    const n = Number(raw);
    if (raw !== null && Number.isFinite(n) && n >= 0 && n <= 1) return n;
  } catch {
    // sin localStorage
  }
  return 1;
}

export function setSoundVolume(value: number): void {
  const v = Math.min(1, Math.max(0, value));
  try {
    localStorage.setItem(VOLUME_KEY, String(v));
  } catch {
    // persistencia best-effort
  }
  if (master) master.gain.value = v;
}

function beep(freq: number, duration: number, volume: number, type: OscillatorType = "square"): void {
  const ac = audio();
  if (!ac) return;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(Math.max(0.0001, volume), ac.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + duration);
  osc.connect(gain).connect(master ?? ac.destination);
  osc.start();
  osc.stop(ac.currentTime + duration);
}

/** Click corto de terminal. */
export function playClick(): void {
  if (!soundEnabled()) return;
  beep(340, 0.04, 0.05, "square");
}

/** Tecla: un tick más agudo y suave. */
export function playKey(): void {
  if (!soundEnabled()) return;
  beep(900 + Math.random() * 260, 0.02, 0.025, "triangle");
}
