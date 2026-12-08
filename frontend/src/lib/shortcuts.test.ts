import { describe, expect, it } from "vitest";
import { isBlockedShortcut } from "./shortcuts";

describe("isBlockedShortcut", () => {
  it("bloquea devtools, ver fuente, guardar e imprimir", () => {
    expect(isBlockedShortcut({ key: "F12" })).toBe(true);
    expect(isBlockedShortcut({ key: "u", ctrlKey: true })).toBe(true);
    expect(isBlockedShortcut({ key: "s", ctrlKey: true })).toBe(true);
    expect(isBlockedShortcut({ key: "p", metaKey: true })).toBe(true);
    expect(isBlockedShortcut({ key: "I", ctrlKey: true, shiftKey: true })).toBe(true);
    expect(isBlockedShortcut({ key: "j", ctrlKey: true, shiftKey: true })).toBe(true);
    expect(isBlockedShortcut({ key: "c", metaKey: true, shiftKey: true })).toBe(true);
    expect(isBlockedShortcut({ key: "k", ctrlKey: true, shiftKey: true })).toBe(true);
  });

  it("deja pasar atajos normales", () => {
    expect(isBlockedShortcut({ key: "c", ctrlKey: true })).toBe(false);
    expect(isBlockedShortcut({ key: "v", ctrlKey: true })).toBe(false);
    expect(isBlockedShortcut({ key: "u" })).toBe(false);
    expect(isBlockedShortcut({ key: "F5" })).toBe(false);
    expect(isBlockedShortcut({ key: "i", ctrlKey: true, altKey: true, shiftKey: true })).toBe(false);
  });
});
