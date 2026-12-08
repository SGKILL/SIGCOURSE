import { beforeEach, describe, expect, it } from "vitest";
import { RADIO_STATIONS, setRadioGenre, setRadioVolume, stationFor, storedGenre, storedVolume } from "./radio";

beforeEach(() => {
  localStorage.clear();
});

describe("radio", () => {
  it("usa hard techno por defecto", () => {
    expect(storedGenre()).toBe("hard techno");
    expect(stationFor("").genre).toBe("hard techno");
    expect(stationFor("no-existe").genre).toBe("hard techno");
  });

  it("volumen ambiente bajo por defecto", () => {
    expect(storedVolume()).toBeCloseTo(0.05);
  });

  it("guarda género y volumen", () => {
    setRadioGenre("trance");
    expect(storedGenre()).toBe("trance");
    setRadioVolume(0.8);
    expect(storedVolume()).toBeCloseTo(0.8);
  });

  it("limita el volumen entre 0 y 1", () => {
    setRadioVolume(5);
    expect(storedVolume()).toBe(1);
    setRadioVolume(-1);
    expect(storedVolume()).toBe(0);
  });

  it("tiene géneros únicos", () => {
    expect(new Set(RADIO_STATIONS.map((r) => r.genre)).size).toBe(RADIO_STATIONS.length);
  });
});
