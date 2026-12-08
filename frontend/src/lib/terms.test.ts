import { describe, expect, it } from "vitest";
import { parseTerms } from "./terms";

describe("parseTerms", () => {
  it("clasifica títulos, secciones, items y citas", () => {
    const lines = parseTerms("# Titulo\n## 1. Seccion\n- item\n> nota\ntexto");
    expect(lines.map((l) => l.kind)).toEqual(["title", "section", "item", "quote", "text"]);
    expect(lines[0]?.text).toBe("Titulo");
    expect(lines[1]?.text).toBe("1. Seccion");
    expect(lines[2]?.text).toBe("item");
  });

  it("limpia marcas inline", () => {
    const lines = parseTerms("- **importante** y `code` y [link](http://x)");
    expect(lines[0]?.text).toBe("importante y code y link");
  });

  it("preserva líneas en blanco", () => {
    const lines = parseTerms("a\n\nb");
    expect(lines.map((l) => l.kind)).toEqual(["text", "blank", "text"]);
  });
});
