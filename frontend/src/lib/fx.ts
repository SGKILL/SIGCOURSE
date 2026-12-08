export type FXEffect = "off" | "matrix" | "grid" | "stars" | "pulse" | "crt" | "aurora" | "circuit" | "embers";

export const FX_EFFECTS: { id: FXEffect; label: string; label_en: string }[] = [
  { id: "off", label: "apagado", label_en: "off" },
  { id: "matrix", label: "matrix", label_en: "matrix" },
  { id: "grid", label: "grilla 3d", label_en: "3d grid" },
  { id: "stars", label: "estrellas", label_en: "stars" },
  { id: "pulse", label: "pulso", label_en: "pulse" },
  { id: "crt", label: "scanlines crt", label_en: "crt scanlines" },
  { id: "aurora", label: "aurora", label_en: "aurora" },
  { id: "circuit", label: "circuito", label_en: "circuit" },
  { id: "embers", label: "brasas", label_en: "embers" },
];

const KEY = "sigcourse.fx.effect";

export function storedFX(): FXEffect {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && FX_EFFECTS.some((e) => e.id === saved)) return saved as FXEffect;
  } catch {
    // sin localStorage
  }
  return "off";
}

export function setFX(effect: FXEffect): void {
  try {
    localStorage.setItem(KEY, effect);
  } catch {
    // persistencia best-effort
  }
}
