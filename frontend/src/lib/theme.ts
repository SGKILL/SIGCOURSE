export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface ColorChoice {
  primary: string;
  bg: string;
  /** Overrides manuales; si faltan se derivan del acento y el fondo. */
  text?: string;
  dim?: string;
  panel?: string;
  /** Color del nombre del usuario (por defecto, el acento). */
  name?: string;
}

export interface ThemePreset {
  id: string;
  label: string;
  primary: string;
  bg?: string;
  text?: string;
  dim?: string;
  panel?: string;
  tier?: "free" | "pro";
}

export interface DerivedTheme {
  primary: string;
  bg: string;
  dim: string;
  text: string;
  panel: string;
  name: string;
  /** true si el acento elegido se ajustó para tener contraste suficiente. */
  adjusted: boolean;
}

export const DEFAULT_PRIMARY = "#00ff41";
export const DEFAULT_BG = "#050805";

export const THEMES: ThemePreset[] = [
  { id: "verde", label: "verde fosforo", primary: DEFAULT_PRIMARY },
  { id: "ambar", label: "ambar", primary: "#ffb000" },
  { id: "cian", label: "cian", primary: "#00e5ff" },
  { id: "magenta", label: "magenta", primary: "#ff4dd2" },
  { id: "blanco", label: "blanco", primary: "#e6f0e6" },
  { id: "matrix", label: "matrix", primary: "#00ff41", bg: "#000800" },
  { id: "retrowave", label: "retrowave", primary: "#ff4dd2", bg: "#140021", text: "#ffd6f5" },
  { id: "hielo", label: "hielo", primary: "#7ae7ff", bg: "#001018" },
  { id: "sangre", label: "sangre", primary: "#ff4d4d", bg: "#140000" },
  { id: "vaporwave", label: "vaporwave", primary: "#ff8ad8", bg: "#1a0033", text: "#e0d0ff", tier: "pro" },
  { id: "toxico", label: "toxico", primary: "#a3ff12", bg: "#0a1400", tier: "pro" },
  { id: "oro", label: "oro", primary: "#ffd166", bg: "#140f00", tier: "pro" },
  { id: "monocromo", label: "monocromo", primary: "#f0f0f0", bg: "#0b0b0b", tier: "pro" },
];

/** Colores completos de un preset (incluye fondo y overrides si los tiene). */
export function presetColors(preset: ThemePreset): ColorChoice {
  return {
    primary: preset.primary,
    bg: preset.bg ?? DEFAULT_BG,
    ...(preset.text ? { text: preset.text } : {}),
    ...(preset.dim ? { dim: preset.dim } : {}),
    ...(preset.panel ? { panel: preset.panel } : {}),
  };
}

/** Indica si un par acento/fondo corresponde a un tema disponible sin plan pago. */
export function isFreeTheme(primary: string, bg: string): boolean {
  const p = primary.trim().toLowerCase();
  const b = (bg || DEFAULT_BG).trim().toLowerCase();
  return THEMES.some((theme) =>
    (theme.tier ?? "free") === "free" &&
    theme.primary.toLowerCase() === p &&
    (theme.bg ?? DEFAULT_BG).toLowerCase() === b
  );
}

const STORAGE_KEY = "sigcourse.theme";

export function parseHex(hex: string): RGB | null {
  const v = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(v)) {
    const r = v[0] ?? "0";
    const g = v[1] ?? "0";
    const b = v[2] ?? "0";
    return { r: parseInt(r + r, 16), g: parseInt(g + g, 16), b: parseInt(b + b, 16) };
  }
  if (/^[0-9a-fA-F]{6}$/.test(v)) {
    return {
      r: parseInt(v.slice(0, 2), 16),
      g: parseInt(v.slice(2, 4), 16),
      b: parseInt(v.slice(4, 6), 16),
    };
  }
  return null;
}

function hexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
}

export function toHex(c: RGB): string {
  return `#${hexByte(c.r)}${hexByte(c.g)}${hexByte(c.b)}`;
}

export function mix(a: RGB, b: RGB, t: number): RGB {
  const k = Math.max(0, Math.min(1, t));
  return {
    r: a.r + (b.r - a.r) * k,
    g: a.g + (b.g - a.g) * k,
    b: a.b + (b.b - a.b) * k,
  };
}

function triple(c: RGB): string {
  return `${String(Math.round(c.r))} ${String(Math.round(c.g))} ${String(Math.round(c.b))}`;
}

function channel(v: number): number {
  const s = Math.max(0, Math.min(255, v)) / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(c: RGB): number {
  return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
}

/** Contraste WCAG entre dos colores (1 a 21). */
export function contrastRatio(a: RGB, b: RGB): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** Aclara u oscurece fg hasta que se lea sobre bg (mínimo `min`). */
export function readable(fg: RGB, bg: RGB, min = 4.5): RGB {
  if (contrastRatio(fg, bg) >= min) return fg;
  const target: RGB = relativeLuminance(bg) > 0.4 ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };
  let candidate = fg;
  for (let i = 1; i <= 20; i++) {
    candidate = mix(fg, target, i / 20);
    if (contrastRatio(candidate, bg) >= min) return candidate;
  }
  return candidate;
}

function parseHexOr(hex: string, fallback: string): RGB {
  return parseHex(hex) ?? parseHex(fallback) ?? { r: 0, g: 0, b: 0 };
}

function normalizeHex(hex: string, fallback: string): string {
  return toHex(parseHexOr(hex, fallback));
}

/** Deriva los colores de la UI desde el acento y el fondo elegidos. */
export function deriveTheme(primaryHex: string, bgHex: string, overrides: Pick<ColorChoice, "text" | "dim" | "panel" | "name"> = {}): DerivedTheme {
  const raw = parseHexOr(primaryHex, DEFAULT_PRIMARY);
  const bg = parseHexOr(bgHex, DEFAULT_BG);
  const primary = readable(raw, bg, 4.5);
  const lightBg = relativeLuminance(bg) > 0.4;
  const textTarget: RGB = lightBg ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };
  const manual = (hex: string | undefined, fallback: string): string => {
    const parsed = hex ? parseHex(hex) : null;
    return parsed ? triple(parsed) : fallback;
  };
  return {
    primary: triple(primary),
    bg: triple(bg),
    dim: manual(overrides.dim, triple(readable(mix(primary, bg, 0.5), bg, 3))),
    text: manual(overrides.text, triple(mix(primary, textTarget, lightBg ? 0.7 : 0.78))),
    panel: manual(overrides.panel, triple(mix(bg, primary, 0.08))),
    name: manual(overrides.name, triple(primary)),
    adjusted: toHex(primary) !== toHex(raw),
  };
}

export function hexFromTriple(value: string): string {
  const [r = 0, g = 0, b = 0] = value.split(" ").map(Number);
  return toHex({ r, g, b });
}

function optionalHex(hex: string | undefined): string | undefined {
  if (!hex || !parseHex(hex)) return undefined;
  return toHex(parseHexOr(hex, DEFAULT_PRIMARY));
}

export function storedColors(): ColorChoice {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      if (saved.trim().startsWith("{")) {
        const parsed = JSON.parse(saved) as Partial<ColorChoice>;
        return {
          primary: normalizeHex(parsed.primary ?? "", DEFAULT_PRIMARY),
          bg: normalizeHex(parsed.bg ?? "", DEFAULT_BG),
          ...(optionalHex(parsed.text) ? { text: optionalHex(parsed.text) } : {}),
          ...(optionalHex(parsed.dim) ? { dim: optionalHex(parsed.dim) } : {}),
          ...(optionalHex(parsed.panel) ? { panel: optionalHex(parsed.panel) } : {}),
          ...(optionalHex(parsed.name) ? { name: optionalHex(parsed.name) } : {}),
        };
      }
      const preset = THEMES.find((t) => t.id === saved);
      if (preset) return { primary: preset.primary, bg: DEFAULT_BG };
    }
  } catch {
    // localStorage no disponible: usar default
  }
  return { primary: DEFAULT_PRIMARY, bg: DEFAULT_BG };
}

/** Aplica los colores a las variables CSS y los persiste. Devuelve los valores normalizados. */
export function applyColors(choice: ColorChoice): ColorChoice {
  const colors: ColorChoice = {
    primary: normalizeHex(choice.primary, DEFAULT_PRIMARY),
    bg: normalizeHex(choice.bg, DEFAULT_BG),
    ...(optionalHex(choice.text) ? { text: optionalHex(choice.text) } : {}),
    ...(optionalHex(choice.dim) ? { dim: optionalHex(choice.dim) } : {}),
    ...(optionalHex(choice.panel) ? { panel: optionalHex(choice.panel) } : {}),
    ...(optionalHex(choice.name) ? { name: optionalHex(choice.name) } : {}),
  };
  const theme = deriveTheme(colors.primary, colors.bg, colors);
  const root = document.documentElement;
  root.style.setProperty("--primary", theme.primary);
  root.style.setProperty("--bg", theme.bg);
  root.style.setProperty("--dim", theme.dim);
  root.style.setProperty("--text", theme.text);
  root.style.setProperty("--panel", theme.panel);
  root.style.setProperty("--name", theme.name);
  const preset = THEMES.find((t) => t.primary.toLowerCase() === colors.primary.toLowerCase());
  root.dataset.theme = preset?.id ?? "custom";
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(colors));
  } catch {
    // persistencia best-effort
  }
  return colors;
}
