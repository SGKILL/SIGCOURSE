import { beforeEach, describe, expect, it } from "vitest";
import {
  applyColors,
  contrastRatio,
  DEFAULT_BG,
  DEFAULT_PRIMARY,
  deriveTheme,
  hexFromTriple,
  mix,
  parseHex,
  readable,
  storedColors,
  THEMES,
  toHex,
} from "./theme";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("style");
  document.documentElement.removeAttribute("data-theme");
});

describe("parseHex", () => {
  it("acepta 3 y 6 dígitos", () => {
    expect(parseHex("#00ff41")).toEqual({ r: 0, g: 255, b: 65 });
    expect(parseHex("0f0")).toEqual({ r: 0, g: 255, b: 0 });
  });

  it("rechaza valores inválidos", () => {
    expect(parseHex("#zzzzzz")).toBeNull();
    expect(parseHex("")).toBeNull();
    expect(parseHex("#12345")).toBeNull();
  });
});

describe("mix / toHex", () => {
  it("mezcla colores", () => {
    expect(toHex(mix({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 }, 0.5))).toBe("#808080");
    expect(toHex(mix({ r: 10, g: 20, b: 30 }, { r: 10, g: 20, b: 30 }, 1))).toBe("#0a141e");
  });
});

describe("contraste", () => {
  it("calcula el ratio WCAG", () => {
    expect(contrastRatio({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(21, 0);
    expect(contrastRatio({ r: 255, g: 255, b: 255 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(1, 5);
  });

  it("aclara un color ilegible sobre fondo oscuro", () => {
    const bg = { r: 5, g: 8, b: 5 };
    const out = readable({ r: 0, g: 17, b: 0 }, bg, 4.5);
    expect(contrastRatio(out, bg)).toBeGreaterThanOrEqual(4.5);
    expect(toHex(out)).not.toBe("#001100");
  });

  it("marca cuando el acento se tuvo que ajustar", () => {
    expect(deriveTheme("#001100", "#050805").adjusted).toBe(true);
    expect(deriveTheme(DEFAULT_PRIMARY, DEFAULT_BG).adjusted).toBe(false);
  });

  it("garantiza que dim sea visible sobre el fondo", () => {
    const theme = deriveTheme("#001100", "#050805");
    const dim = theme.dim.split(" ").map(Number);
    const bg = theme.bg.split(" ").map(Number);
    const ratio = contrastRatio(
      { r: dim[0] ?? 0, g: dim[1] ?? 0, b: dim[2] ?? 0 },
      { r: bg[0] ?? 0, g: bg[1] ?? 0, b: bg[2] ?? 0 },
    );
    expect(ratio).toBeGreaterThanOrEqual(3);
  });
});

describe("deriveTheme", () => {
  it("respeta acento y fondo y aclara el texto en fondo oscuro", () => {
    const theme = deriveTheme(DEFAULT_PRIMARY, DEFAULT_BG);
    expect(theme.primary).toBe("0 255 65");
    expect(theme.bg).toBe("5 8 5");
    const text = theme.text.split(" ").map(Number);
    expect(text[0]).toBeGreaterThan(0);
    expect(text[2]).toBeGreaterThan(65);
    const panel = theme.panel.split(" ").map(Number);
    const bg = theme.bg.split(" ").map(Number);
    panel.forEach((v, i) => { expect(Math.abs(v - (bg[i] ?? 0))).toBeLessThanOrEqual(30); });
  });

  it("oscurece el texto si el fondo es claro", () => {
    const theme = deriveTheme(DEFAULT_PRIMARY, "#ffffff");
    const text = theme.text.split(" ").map(Number);
    expect(text.every((v) => v < 120)).toBe(true);
  });

  it("cae al default con hex inválido", () => {
    const theme = deriveTheme("nope", "nope");
    expect(theme.primary).toBe("0 255 65");
    expect(theme.bg).toBe("5 8 5");
  });
});

describe("overrides manuales", () => {
  it("respeta texto, bordes y panel elegidos a mano", () => {
    const theme = deriveTheme("#00ff41", "#050805", { text: "#123456", dim: "#654321", panel: "#0f0f0f" });
    expect(theme.text).toBe("18 52 86");
    expect(theme.dim).toBe("101 67 33");
    expect(theme.panel).toBe("15 15 15");
  });

  it("ignora overrides inválidos", () => {
    const base = deriveTheme("#00ff41", "#050805");
    expect(deriveTheme("#00ff41", "#050805", { text: "nope" }).text).toBe(base.text);
  });

  it("convierte triples a hex", () => {
    expect(hexFromTriple("0 255 65")).toBe("#00ff41");
    expect(hexFromTriple("")).toBe("#000000");
  });
});

describe("persistencia", () => {
  it("devuelve el default sin storage", () => {
    expect(storedColors()).toEqual({ primary: DEFAULT_PRIMARY, bg: DEFAULT_BG });
  });

  it("migra el formato viejo (id de preset)", () => {
    localStorage.setItem("sigcourse.theme", "ambar");
    const preset = THEMES.find((t) => t.id === "ambar");
    expect(storedColors()).toEqual({ primary: preset?.primary, bg: DEFAULT_BG });
  });

  it("ignora JSON inválido", () => {
    localStorage.setItem("sigcourse.theme", "{roto");
    expect(storedColors()).toEqual({ primary: DEFAULT_PRIMARY, bg: DEFAULT_BG });
  });

  it("aplica y guarda colores personalizados", () => {
    const out = applyColors({ primary: "#ff0000", bg: "#000000" });
    expect(out).toEqual({ primary: "#ff0000", bg: "#000000" });
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("255 0 0");
    expect(document.documentElement.style.getPropertyValue("--bg")).toBe("0 0 0");
    expect(document.documentElement.dataset.theme).toBe("custom");
    expect(storedColors()).toEqual({ primary: "#ff0000", bg: "#000000" });
  });

  it("persiste los overrides", () => {
    applyColors({ primary: "#00ff41", bg: "#050805", text: "#112233" });
    expect(document.documentElement.style.getPropertyValue("--text")).toBe("17 34 51");
    expect(storedColors().text).toBe("#112233");
  });

  it("marca el preset cuando coincide con uno conocido", () => {
    applyColors({ primary: DEFAULT_PRIMARY, bg: DEFAULT_BG });
    expect(document.documentElement.dataset.theme).toBe("verde");
  });
});
