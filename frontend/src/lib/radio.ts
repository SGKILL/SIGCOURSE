export interface RadioStation {
  id: string;
  genre: string;
  url: string;
}

/** Radios online por género (el nombre del servicio no se muestra en la UI). */
export const RADIO_STATIONS: RadioStation[] = [
  {
    id: "hard-techno",
    genre: "hard techno",
    url: "https://sunsl.streamabc.net/sunsl_w4pk5n9ou_0dfk-mp3-192-4232604",
  },
  {
    id: "trance",
    genre: "trance",
    url: "https://stream.zeno.fm/1zvh46ekrv8uv",
  },
  {
    id: "deep-house",
    genre: "deep house",
    url: "https://stream.zeno.fm/cltpbd1wwacvv",
  },
  {
    id: "salsa",
    genre: "salsa",
    url: "https://stream.zeno.fm/nv2zf1kc4p8uv",
  },
];

export const AMBIENT_VOLUME = 0.05;

const GENRE_KEY = "sigcourse.radio.genre";
const ON_KEY = "sigcourse.radio.on";
const VOL_KEY = "sigcourse.radio.volume";

let audio: HTMLAudioElement | null = null;
let currentGenre: string | null = null;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // persistencia best-effort
  }
}

export function storedGenre(): string {
  const saved = read(GENRE_KEY);
  if (saved && RADIO_STATIONS.some((r) => r.genre === saved)) return saved;
  return "hard techno";
}

export function storedVolume(): number {
  const saved = read(VOL_KEY);
  const raw = Number(saved);
  return saved !== null && Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : AMBIENT_VOLUME;
}

export function radioEnabled(): boolean {
  return read(ON_KEY) === "1";
}

export function stationFor(genre: string): RadioStation {
  return RADIO_STATIONS.find((r) => r.genre === genre) ?? RADIO_STATIONS[0] ?? { id: "", genre: "", url: "" };
}

function element(): HTMLAudioElement | null {
  if (typeof Audio === "undefined") return null;
  if (!audio) {
    audio = new Audio();
    audio.preload = "none";
    audio.volume = storedVolume();
  }
  return audio;
}

export function startRadio(): void {
  const el = element();
  if (!el) return;
  const station = stationFor(storedGenre());
  el.volume = storedVolume();
  if (currentGenre !== station.genre || el.src !== station.url) {
    el.src = station.url;
    currentGenre = station.genre;
  }
  try {
    const result = el.play() as Promise<void> | undefined;
    if (result) void result.catch(() => undefined);
  } catch {
    // autoplay bloqueado: se reintenta con el próximo gesto
  }
  write(ON_KEY, "1");
}

let fadeTimer: number | null = null;
let ambientTarget: number | null = null;

/** Baja o sube el volumen del stream de forma gradual. */
export function fadeTo(target: number, ms = 12000): void {
  const el = audio;
  if (!el) return;
  if (fadeTimer !== null) window.clearInterval(fadeTimer);
  const from = el.volume;
  const to = Math.min(1, Math.max(0, target));
  const steps = Math.max(1, Math.round(ms / 250));
  let i = 0;
  fadeTimer = window.setInterval(() => {
    i++;
    el.volume = Math.min(1, Math.max(0, from + ((to - from) * i) / steps));
    if (i >= steps) {
      if (fadeTimer !== null) window.clearInterval(fadeTimer);
      fadeTimer = null;
    }
  }, 250);
}

/**
 * Ambiente del curso: prende la radio (si no la apagaste a mano) desde volumen 0
 * y lo sube lento hasta el volumen ambiente guardado.
 */
export function startAmbient(fadeMs = 12000, force = false): void {
  if (!force && read(ON_KEY) === "0") return;
  const el = element();
  if (!el) return;
  ambientTarget = storedVolume();
  startRadio();
  el.volume = 0;
  fadeTo(ambientTarget, fadeMs);
}

export function stopRadio(): void {
  ambientTarget = null;
  if (fadeTimer !== null) {
    window.clearInterval(fadeTimer);
    fadeTimer = null;
  }
  audio?.pause();
  write(ON_KEY, "0");
}

export function toggleRadio(): boolean {
  if (radioEnabled()) {
    stopRadio();
    return false;
  }
  startRadio();
  return true;
}

export function setRadioGenre(genre: string): void {
  const station = stationFor(genre);
  write(GENRE_KEY, station.genre);
  if (radioEnabled()) startRadio();
}

export function setRadioVolume(volume: number): void {
  const v = Math.min(1, Math.max(0, volume));
  write(VOL_KEY, String(v));
  if (audio) audio.volume = v;
}

/** Reintenta la reproducción tras un gesto del usuario (política de autoplay). */
export function ensureRadio(): void {
  const el = audio;
  if (el && ambientTarget !== null && el.paused) {
    try {
      const result = el.play() as Promise<void> | undefined;
      if (result) void result.catch(() => undefined);
    } catch {
      return;
    }
    el.volume = 0;
    fadeTo(ambientTarget, 4000);
    return;
  }
  if (radioEnabled() && !radioPlaying()) startRadio();
}

export function radioPlaying(): boolean {
  return audio !== null && !audio.paused;
}
