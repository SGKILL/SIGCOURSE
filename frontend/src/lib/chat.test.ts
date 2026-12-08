import { describe, expect, it } from "vitest";
import { QUICK_ANSWERS, quickAnswer } from "./chat";

describe("respuestas rapidas", () => {
  it("tienen ids unicos y se pueden buscar", () => {
    const ids = new Set(QUICK_ANSWERS.map((q) => q.id));
    expect(ids.size).toBe(QUICK_ANSWERS.length);
    expect(quickAnswer("privacidad")?.answer).toMatch(/telemetria/i);
    expect(quickAnswer("no-existe")).toBeNull();
  });
});
