import { useEffect, useState } from "react";
import { elementFor } from "./tour";

/** Sigue la posición del ancla mientras el tour está activo. */
export function useAnchorRect(anchor: string | null, active: boolean): DOMRect | null {
  const [rect, setRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (!active || !anchor) {
      setRect(null);
      return;
    }
    let alive = true;
    let raf = 0;
    const target = anchor;
    function measure() {
      raf = 0;
      if (!alive) return;
      const el = elementFor(target);
      const next = el ? el.getBoundingClientRect() : null;
      setRect((prev) => {
        if (!next) return prev ?? null;
        if (prev && Math.abs(next.left - prev.left) < 1 && Math.abs(next.top - prev.top) < 1 && Math.abs(next.width - prev.width) < 1 && Math.abs(next.height - prev.height) < 1) {
          return prev;
        }
        return next;
      });
    }
    function schedule() {
      if (raf === 0) raf = window.requestAnimationFrame(measure);
    }
    measure();
    // el ancla puede aparecer recién después de la acción anterior
    const poll = window.setInterval(() => {
      if (elementFor(target)) {
        schedule();
        window.clearInterval(poll);
      }
    }, 250);
    window.addEventListener("resize", schedule);
    document.addEventListener("scroll", schedule, true);
    return () => {
      alive = false;
      if (raf) window.cancelAnimationFrame(raf);
      window.clearInterval(poll);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("scroll", schedule, true);
    };
  }, [anchor, active]);

  return rect;
}

