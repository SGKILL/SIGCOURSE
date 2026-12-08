import { describe, expect, it } from "vitest";
import { isActive } from "./activity";

describe("isActive", () => {
  it("marca activo dentro de la ventana de idle", () => {
    expect(isActive(1000, 1000)).toBe(true);
    expect(isActive(1000, 60000)).toBe(true);
    expect(isActive(1000, 121000)).toBe(true);
  });

  it("marca inactivo pasados 120s", () => {
    expect(isActive(1000, 121001)).toBe(false);
    expect(isActive(1000, 500000)).toBe(false);
  });

  it("tolera valores inválidos", () => {
    expect(isActive(Number.NaN, 1000)).toBe(false);
    expect(isActive(1000, Number.NaN)).toBe(false);
    expect(isActive(2000, 1000)).toBe(false);
  });
});
