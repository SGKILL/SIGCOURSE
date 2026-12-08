import { describe, expect, it } from "vitest";
import { categoryLabel, difficultyLabel, langLabel } from "./labels";

describe("labels", () => {
  it("traduce categorías conocidas y conserva desconocidas", () => {
    expect(categoryLabel("Red Team")).toBe("Equipo Rojo");
    expect(categoryLabel("Network Security")).toBe("Seguridad de Redes");
    expect(categoryLabel("Cloud")).toBe("Nube");
    expect(categoryLabel("Otra")).toBe("Otra");
    expect(categoryLabel("Red Team", "en")).toBe("Red Team");
  });

  it("traduce dificultad", () => {
    expect(difficultyLabel("beginner")).toBe("principiante");
    expect(difficultyLabel("Intermediate")).toBe("intermedio");
    expect(difficultyLabel("ADVANCED")).toBe("avanzado");
    expect(difficultyLabel("raro")).toBe("raro");
    expect(difficultyLabel("advanced", "en")).toBe("advanced");
  });

  it("traduce idioma", () => {
    expect(langLabel("ES")).toBe("Español");
    expect(langLabel("en")).toBe("Ingles");
    expect(langLabel("EN", "en")).toBe("English");
    expect(langLabel("FR")).toBe("FR");
  });
});
