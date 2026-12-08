import { beforeEach, describe, expect, it } from "vitest";
import { applyFont, FONTS, storedFont } from "./fonts";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("style");
  document.documentElement.removeAttribute("data-font");
});

describe("fonts", () => {
  it("usa jetbrains por defecto", () => {
    expect(storedFont()).toBe("jetbrains");
  });

  it("aplica y persiste la fuente", () => {
    expect(applyFont("vt323")).toBe("vt323");
    expect(document.documentElement.style.getPropertyValue("--font-mono")).toContain("VT323");
    expect(storedFont()).toBe("vt323");
  });

  it("ignora ids desconocidos", () => {
    localStorage.setItem("sigcourse.font", "comic-sans");
    expect(storedFont()).toBe("jetbrains");
  });

  it("todos los stacks tienen fallback", () => {
    for (const f of FONTS) {
      expect(f.stack).toContain("monospace");
    }
  });
});
