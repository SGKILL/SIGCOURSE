export type Corner = "nw" | "ne" | "sw" | "se";

export interface WidgetRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Calcula el rectángulo al arrastrar una esquina, manteniendo fija la esquina opuesta.
 * El tamaño se limita a [min, max] y el origen solo se mueve por el tamaño realmente aplicado.
 */
export function resizeRect(
  start: WidgetRect,
  corner: Corner,
  dx: number,
  dy: number,
  min: { w: number; h: number },
  max: { w: number; h: number },
): WidgetRect {
  const east = corner.includes("e");
  const south = corner.includes("s");

  let w = start.w + (east ? dx : -dx);
  let h = start.h + (south ? dy : -dy);
  w = Math.min(Math.max(min.w, w), max.w);
  h = Math.min(Math.max(min.h, h), max.h);

  const x = east ? start.x : start.x + (start.w - w);
  const y = south ? start.y : start.y + (start.h - h);
  return { x, y, w, h };
}
