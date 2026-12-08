import data from "./tour.json";

export interface TourStep {
  id: string;
  anchor: string;
  texto: string;
  texto_en?: string;
  accion: "click" | "input";
  min?: number;
}

export interface TourFile {
  version: number;
  steps: TourStep[];
}

export const TOUR: TourFile = {
  version: data.version,
  steps: data.steps.map((step) => ({
    ...step,
    accion: step.accion === "input" ? "input" : "click",
  })),
};

export function selectorFor(anchor: string): string {
  return `[data-tour-id="${anchor.replace(/"/g, '\\"')}"]`;
}

export function elementFor(anchor: string): HTMLElement | null {
  const el = document.querySelector(selectorFor(anchor));
  return el instanceof HTMLElement ? el : null;
}

export function targetMatches(anchor: string, target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.closest(selectorFor(anchor)) !== null;
}

/** Un paso de tipo input avanza cuando el usuario escribió al menos `min` caracteres. */
export function inputMatches(step: TourStep, target: EventTarget | null): boolean {
  if (!targetMatches(step.anchor, target)) return false;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return false;
  return target.value.trim().length >= (step.min ?? 1);
}

/** Coloca el widget al lado del ancla, sin salirse del viewport. */
export function besideAnchor(
  rect: { left: number; top: number; right: number; height: number },
  widget: { w: number; h: number },
  margin: number,
  viewport: { width: number; height: number },
): { x: number; y: number } {
  const gap = 16;
  let x = rect.right + gap;
  if (x + widget.w > viewport.width - margin) x = rect.left - widget.w - gap;
  if (x < margin) x = margin;
  let y = rect.top;
  if (y + widget.h > viewport.height - margin) y = viewport.height - widget.h - margin;
  if (y < margin) y = margin;
  return { x, y };
}
