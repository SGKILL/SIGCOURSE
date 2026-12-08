import { describe, expect, it } from "vitest";
import { resizeRect } from "./sigtermSize";

const MIN = { w: 280, h: 240 };
const MAX = { w: 1200, h: 900 };

describe("resizeRect", () => {
  it("agranda desde la esquina sureste", () => {
    expect(resizeRect({ x: 100, y: 100, w: 320, h: 320 }, "se", 40, 20, MIN, MAX)).toEqual({
      x: 100, y: 100, w: 360, h: 340,
    });
  });

  it("achica desde la esquina noroeste moviendo el origen", () => {
    expect(resizeRect({ x: 100, y: 100, w: 320, h: 320 }, "nw", 30, 10, MIN, MAX)).toEqual({
      x: 130, y: 110, w: 290, h: 310,
    });
  });

  it("respeta el mínimo sin mover el origen de más", () => {
    const out = resizeRect({ x: 100, y: 100, w: 300, h: 300 }, "nw", 200, 200, MIN, MAX);
    expect(out).toEqual({ x: 120, y: 160, w: 280, h: 240 });
  });

  it("respeta el máximo", () => {
    const out = resizeRect({ x: 100, y: 100, w: 320, h: 320 }, "se", 5000, 5000, MIN, MAX);
    expect(out).toEqual({ x: 100, y: 100, w: 1200, h: 900 });
  });

  it("calcula las cuatro esquinas", () => {
    const start = { x: 100, y: 100, w: 320, h: 320 };
    expect(resizeRect(start, "ne", 10, -10, MIN, MAX)).toEqual({ x: 100, y: 90, w: 330, h: 330 });
    expect(resizeRect(start, "sw", -10, 10, MIN, MAX)).toEqual({ x: 90, y: 100, w: 330, h: 330 });
  });
});
