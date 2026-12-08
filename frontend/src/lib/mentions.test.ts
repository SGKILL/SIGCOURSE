import { describe, expect, it } from "vitest";
import { mentionSegments, unseenMentions } from "./mentions";

describe("mentionSegments", () => {
  it("separa texto y menciones", () => {
    expect(mentionSegments("hola @stravva mira esto")).toEqual([
      { text: "hola ", mention: false },
      { text: "@stravva", mention: true },
      { text: " mira esto", mention: false },
    ]);
  });

  it("ignora tokens demasiado cortos o con caracteres inválidos", () => {
    expect(mentionSegments("@ab y @stravva!")).toEqual([
      { text: "@ab y ", mention: false },
      { text: "@stravva", mention: true },
      { text: "!", mention: false },
    ]);
  });

  it("devuelve el texto completo si no hay menciones", () => {
    expect(mentionSegments("sin menciones")).toEqual([{ text: "sin menciones", mention: false }]);
  });
});

describe("unseenMentions", () => {
  const list = [
    { id: "a", read_at: "" },
    { id: "b", read_at: "2026-12-08T00:00:00Z" },
    { id: "c", read_at: "" },
  ];

  it("filtra leídas y ya vistas", () => {
    expect(unseenMentions(new Set(["a"]), list).map((m) => m.id)).toEqual(["c"]);
  });

  it("sin vistas previas devuelve solo las no leídas", () => {
    expect(unseenMentions(new Set(), list).map((m) => m.id)).toEqual(["a", "c"]);
  });
});
