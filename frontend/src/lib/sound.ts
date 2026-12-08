const SOUND_KEY = "sigcourse.sound";
const CLICK_KEY = "sigcourse.sound.click";
const KEY_KEY = "sigcourse.sound.key";

const DEFAULT_CLICK = 0.5;
const DEFAULT_KEY = 0.32;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let compressor: DynamicsCompressorNode | null = null;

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

function storedLevel(key: string, fallback: number): number {
  try {
    const raw = localStorage.getItem(key);
    const n = Number(raw);
    if (raw !== null && Number.isFinite(n) && n >= 0 && n <= 1) return n;
  } catch {
    // sin localStorage
  }
  return fallback;
}

function writeLevel(key: string, value: number): void {
  const v = Math.min(1, Math.max(0, value));
  try {
    localStorage.setItem(key, String(v));
  } catch {
    // persistencia best-effort
  }
}

/** Volumen del click (0 a 1). */
export function storedClickVolume(): number {
  return storedLevel(CLICK_KEY, DEFAULT_CLICK);
}

export function setClickVolume(value: number): void {
  writeLevel(CLICK_KEY, value);
}

/** Volumen de la tecla (0 a 1). */
export function storedKeyVolume(): number {
  return storedLevel(KEY_KEY, DEFAULT_KEY);
}

export function setKeyVolume(value: number): void {
  writeLevel(KEY_KEY, value);
}

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    ctx ??= new AudioContext();
    if (!master) {
      master = ctx.createGain();
      master.gain.value = 1;
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -20;
      compressor.knee.value = 18;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.15;
      master.connect(compressor).connect(ctx.destination);
    }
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

function emit(ac: AudioContext, freq: number, duration: number, volume: number, type: OscillatorType): void {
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

function beep(freq: number, duration: number, volume: number, type: OscillatorType = "square"): void {
  const ac = audio();
  if (!ac) return;
  // El primer sonido puede llegar con el AudioContext suspendido: se
  // reanuda y se emite después, si no el tono dura menos que el resume.
  if (ac.state === "running") {
    emit(ac, freq, duration, volume, type);
    return;
  }
  void ac.resume()
    .then(() => { emit(ac, freq, duration, volume, type); })
    .catch(() => undefined);
}

/** Click corto de terminal. */
export function playClick(): void {
  if (!soundEnabled()) return;
  beep(320, 0.07, storedClickVolume(), "square");
}

/** Tecla: un tick más agudo y suave. */
export function playKey(): void {
  if (!soundEnabled()) return;
  beep(780 + Math.random() * 220, 0.05, storedKeyVolume(), "triangle");
}

/** Mención: chime de dos tonos para avisar que te nombraron en el chat. */
export function playMention(): void {
  if (!soundEnabled()) return;
  beep(660, 0.09, 0.4, "triangle");
  window.setTimeout(() => { beep(990, 0.14, 0.36, "triangle"); }, 110);
}

/** Aviso global del staff: dos tonos firmes. */
export function playBroadcast(): void {
  if (!soundEnabled()) return;
  beep(440, 0.12, 0.45, "square");
  window.setTimeout(() => { beep(660, 0.14, 0.4, "square"); }, 140);
}
