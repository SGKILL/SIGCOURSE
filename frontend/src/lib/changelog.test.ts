import { describe, expect, it } from "vitest";
import { notesFor } from "./changelog";

describe("notesFor", () => {
  it("devuelve las notas de la versión en el idioma pedido", () => {
    const es = notesFor("v0.2.0", "es");
    expect(es).toContain("menciones @usuario");
    expect(es).toContain("v0.2.0");
    expect(notesFor("0.2.0", "en")).toContain("neon name");
  });

  it("devuelve vacío para versiones desconocidas", () => {
    expect(notesFor("9.9.9", "es")).toBe("");
  });
});
