import { describe, expect, it } from "vitest";
import { CATEGORIES, MAX_INTERESTS, parseInterests } from "./categories";

describe("parseInterests", () => {
  it("acepta números separados por coma", () => {
    expect(parseInterests("1,3")).toEqual([CATEGORIES[0], CATEGORIES[2]]);
  });

  it("acepta nombres y normaliza mayúsculas", () => {
    expect(parseInterests("red team, cloud")).toEqual(["Red Team", "Cloud"]);
  });

  it("deduplica y acepta 'todas'", () => {
    expect(parseInterests("1,1,1")).toEqual([CATEGORIES[0]]);
    expect(parseInterests("todas")).toEqual([...CATEGORIES]);
  });

  it("rechaza vacío, números fuera de rango y más del máximo", () => {
    expect(parseInterests("")).toBeNull();
    expect(parseInterests("11")).toBeNull();
    expect(parseInterests("99")).toBeNull();
    expect(parseInterests("1,2,3,4,5,6")).toBeNull();
  });

  it("el máximo coincide con la constante", () => {
    expect(MAX_INTERESTS).toBe(5);
  });
});
