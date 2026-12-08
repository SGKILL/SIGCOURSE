export interface FontOption {
  id: string;
  label: string;
  stack: string;
}

export const FONTS: FontOption[] = [
  { id: "jetbrains", label: "jetbrains mono", stack: '"JetBrains Mono", ui-monospace, monospace' },
  { id: "vt323", label: "vt323 (pixel terminal)", stack: '"VT323", ui-monospace, monospace' },
  { id: "silkscreen", label: "silkscreen (pixel chica)", stack: '"Silkscreen", ui-monospace, monospace' },
  { id: "pressstart", label: "press start 2p (8-bit)", stack: '"Press Start 2P", ui-monospace, monospace' },
  { id: "pixelify", label: "pixelify sans", stack: '"Pixelify Sans", ui-monospace, monospace' },
  { id: "fira", label: "fira code", stack: '"Fira Code", ui-monospace, monospace' },
  { id: "plex", label: "ibm plex mono", stack: '"IBM Plex Mono", ui-monospace, monospace' },
  { id: "orbitron", label: "orbitron (display)", stack: '"Orbitron", ui-monospace, monospace' },
  { id: "sharetech", label: "share tech mono", stack: '"Share Tech Mono", ui-monospace, monospace' },
];

const KEY = "sigcourse.font";

export function storedFont(): string {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && FONTS.some((f) => f.id === saved)) return saved;
  } catch {
    // sin localStorage
  }
  return "jetbrains";
}

export function applyFont(id: string): string {
  const font = FONTS.find((f) => f.id === id) ?? FONTS[0];
  const chosen = font?.id ?? "jetbrains";
  document.documentElement.style.setProperty("--font-mono", font?.stack ?? "monospace");
  document.documentElement.dataset.font = chosen;
  try {
    localStorage.setItem(KEY, chosen);
  } catch {
    // persistencia best-effort
  }
  return chosen;
}
