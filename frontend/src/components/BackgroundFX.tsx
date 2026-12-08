import { useEffect, useRef } from "react";
import type { FXEffect } from "../lib/fx";

function themeColors(): { fg: [number, number, number]; bg: [number, number, number] } {
  const style = getComputedStyle(document.documentElement);
  const parse = (name: string, fallback: string): [number, number, number] => {
    const raw = style.getPropertyValue(name).trim() || fallback;
    const [r = 0, g = 0, b = 0] = raw.split(" ").map(Number);
    return [r, g, b];
  };
  return { fg: parse("--primary", "0 255 65"), bg: parse("--bg", "5 8 5") };
}

/** Lluvia de caracteres estilo matrix. */
function MatrixFX() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const { fg, bg } = themeColors();
    const glyphs = "01ABCDEF<>/\\=+*#$%&@";
    const font = 16;
    let drops: number[] = [];
    let columns = 0;
    function resize() {
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
      columns = Math.max(1, Math.floor(canvas.clientWidth / font));
      drops = Array.from({ length: columns }, () => Math.random() * (canvas.clientHeight / font));
    }
    resize();
    let raf = 0;
    function draw() {
      if (!canvas || !ctx) return;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      ctx.fillStyle = `rgba(${bg.join(",")},0.09)`;
      ctx.fillRect(0, 0, w, h);
      ctx.font = `${String(font)}px monospace`;
      for (let i = 0; i < drops.length; i++) {
        const y = (drops[i] ?? 0) * font;
        const ch = glyphs[Math.floor(Math.random() * glyphs.length)] ?? "0";
        ctx.fillStyle = `rgba(${fg.join(",")},0.85)`;
        ctx.fillText(ch, i * font, y);
        ctx.fillStyle = `rgba(${fg.join(",")},0.25)`;
        ctx.fillText(ch, i * font, y - font);
        if (y > h && Math.random() > 0.975) drops[i] = 0;
        drops[i] = (drops[i] ?? 0) + 1;
      }
      raf = requestAnimationFrame(draw);
    }
    draw();
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full opacity-30" />;
}

/** Campo de estrellas en movimiento lento. */
function StarsFX() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const { fg, bg } = themeColors();
    interface Star { x: number; y: number; z: number; }
    let stars: Star[] = [];
    function resize() {
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
      stars = Array.from({ length: 160 }, () => ({
        x: Math.random() * canvas.clientWidth,
        y: Math.random() * canvas.clientHeight,
        z: Math.random() * 0.8 + 0.2,
      }));
    }
    resize();
    let raf = 0;
    function draw() {
      if (!canvas || !ctx) return;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      ctx.fillStyle = `rgba(${bg.join(",")},0.35)`;
      ctx.fillRect(0, 0, w, h);
      for (const star of stars) {
        star.y += star.z * 0.35;
        if (star.y > h) star.y = 0;
        ctx.fillStyle = `rgba(${fg.join(",")},${String(0.2 + star.z * 0.6)})`;
        ctx.fillRect(star.x, star.y, star.z * 1.6, star.z * 1.6);
      }
      raf = requestAnimationFrame(draw);
    }
    draw();
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full opacity-50" />;
}

/** Fondo animado (efecto PRO). */
export function BackgroundFX({ effect }: { effect: FXEffect }) {
  if (effect === "off") return null;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
      {effect === "matrix" ? <MatrixFX /> : null}
      {effect === "stars" ? <StarsFX /> : null}
      {effect === "grid" ? (
        <>
          <div className="fx-grid absolute inset-x-0 bottom-0 top-1/3 opacity-25" />
          <div className="fx-glow absolute inset-0" />
        </>
      ) : null}
      {effect === "pulse" ? <div className="fx-pulse absolute inset-0" /> : null}
    </div>
  );
}
