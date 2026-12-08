import { beforeEach, describe, expect, it } from "vitest";
import { setSoundVolume, storedSoundVolume } from "./sound";

describe("volumen de la UI", () => {
  beforeEach(() => { localStorage.clear(); });

  it("por defecto suena al máximo", () => {
    expect(storedSoundVolume()).toBe(1);
  });

  it("guarda y recorta el volumen", () => {
    setSoundVolume(0.35);
    expect(storedSoundVolume()).toBeCloseTo(0.35);
    setSoundVolume(5);
    expect(storedSoundVolume()).toBe(1);
    setSoundVolume(-1);
    expect(storedSoundVolume()).toBe(0);
  });

  it("ignora valores guardados inválidos", () => {
    localStorage.setItem("sigcourse.sound.volume", "ruido");
    expect(storedSoundVolume()).toBe(1);
    localStorage.setItem("sigcourse.sound.volume", "2");
    expect(storedSoundVolume()).toBe(1);
  });
});
