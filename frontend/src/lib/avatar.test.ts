import { describe, expect, it } from "vitest";
import { avatarFor } from "./avatar";

describe("avatarFor", () => {
  it("usa las iniciales y es estable", () => {
    const a = avatarFor("sigkill");
    expect(a.initials).toBe("SI");
    expect(a.color).toBe(avatarFor("sigkill").color);
    expect(a.color).toMatch(/^hsl\(\d+/);
  });

  it("maneja apodo vacío", () => {
    expect(avatarFor("").initials).toBe("?");
  });
});
