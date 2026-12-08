import { describe, expect, it } from "vitest";
import { resolveCountry } from "./validation";

describe("resolveCountry", () => {
  it("acepta código ISO en cualquier caso", () => {
    expect(resolveCountry("ve")).toBe("VE");
    expect(resolveCountry("CO")).toBe("CO");
  });

  it("acepta el nombre del país", () => {
    expect(resolveCountry("Venezuela")).toBe("VE");
    expect(resolveCountry(" colombia ")).toBe("CO");
  });

  it("rechaza desconocidos", () => {
    expect(resolveCountry("XX")).toBeNull();
    expect(resolveCountry("Narnia")).toBeNull();
    expect(resolveCountry("")).toBeNull();
  });
});
