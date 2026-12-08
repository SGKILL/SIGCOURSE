import { beforeEach, describe, expect, it } from "vitest";
import { setClickVolume, setKeyVolume, storedClickVolume, storedKeyVolume } from "./sound";

describe("volumen de la UI", () => {
  beforeEach(() => { localStorage.clear(); });

  it("usa valores audibles por defecto", () => {
    expect(storedClickVolume()).toBeCloseTo(0.5);
    expect(storedKeyVolume()).toBeCloseTo(0.32);
  });

  it("guarda y recorta cada volumen", () => {
    setClickVolume(0.35);
    setKeyVolume(0.15);
    expect(storedClickVolume()).toBeCloseTo(0.35);
    expect(storedKeyVolume()).toBeCloseTo(0.15);
    setClickVolume(5);
    setKeyVolume(-1);
    expect(storedClickVolume()).toBe(1);
    expect(storedKeyVolume()).toBe(0);
  });

  it("ignora valores guardados inválidos", () => {
    localStorage.setItem("sigcourse.sound.click", "ruido");
    localStorage.setItem("sigcourse.sound.key", "2");
    expect(storedClickVolume()).toBeCloseTo(0.5);
    expect(storedKeyVolume()).toBeCloseTo(0.32);
  });
});
