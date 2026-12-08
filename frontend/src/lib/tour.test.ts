import { describe, expect, it } from "vitest";
import { besideAnchor } from "./tour";

const VIEWPORT = { width: 1600, height: 900 };
const WIDGET = { w: 320, h: 320 };
const MARGIN = 12;

describe("besideAnchor", () => {
  it("ubica a la derecha del ancla", () => {
    expect(besideAnchor({ left: 6, top: 100, right: 166, height: 30 }, WIDGET, MARGIN, VIEWPORT)).toEqual({
      x: 182,
      y: 100,
    });
  });

  it("pasa a la izquierda si no entra a la derecha", () => {
    expect(besideAnchor({ left: 1400, top: 100, right: 1560, height: 30 }, WIDGET, MARGIN, VIEWPORT)).toEqual({
      x: 1064,
      y: 100,
    });
  });

  it("no se sale por abajo", () => {
    expect(besideAnchor({ left: 6, top: 850, right: 166, height: 30 }, WIDGET, MARGIN, VIEWPORT)).toEqual({
      x: 182,
      y: 568,
    });
  });

  it("clampea en viewports chicos", () => {
    expect(
      besideAnchor({ left: 0, top: 10, right: 20, height: 30 }, { w: 500, h: 320 }, MARGIN, { width: 400, height: 300 }),
    ).toEqual({ x: 12, y: 12 });
  });
});
