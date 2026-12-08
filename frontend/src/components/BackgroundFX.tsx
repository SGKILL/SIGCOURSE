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

function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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

interface Trace {
  points: { x: number; y: number }[];
  speed: number;
  progress: number;
}

/** Placa de circuito con pulsos viajando por las pistas. */
function CircuitFX() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const { fg, bg } = themeColors();
    const still = reducedMotion();
    const cell = 36;
    let traces: Trace[] = [];
    let w = 0;
    let h = 0;
    function resize() {
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
      const cols = Math.max(3, Math.floor(w / cell));
      const rows = Math.max(3, Math.floor(h / cell));
      traces = Array.from({ length: Math.max(10, Math.floor((cols * rows) / 16)) }, () => {
        let x = Math.floor(Math.random() * cols) * cell;
        let y = Math.floor(Math.random() * rows) * cell;
        const points = [{ x, y }];
        const steps = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < steps; i++) {
          if (Math.random() < 0.5) {
            x += (Math.random() < 0.5 ? -1 : 1) * cell * (1 + Math.floor(Math.random() * 3));
          } else {
            y += (Math.random() < 0.5 ? -1 : 1) * cell * (1 + Math.floor(Math.random() * 3));
          }
          points.push({ x, y });
        }
        return { points, speed: 0.002 + Math.random() * 0.006, progress: Math.random() };
      });
    }
    resize();
    let raf = 0;
    function draw() {
      if (!ctx) return;
      ctx.fillStyle = `rgba(${bg.join(",")},0.35)`;
      ctx.fillRect(0, 0, w, h);
      ctx.lineWidth = 1;
      for (const tr of traces) {
        const first = tr.points[0] ?? { x: 0, y: 0 };
        ctx.strokeStyle = `rgba(${fg.join(",")},0.22)`;
        ctx.beginPath();
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < tr.points.length; i++) {
          const p = tr.points[i] ?? first;
          ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
        for (const p of tr.points) {
          ctx.fillStyle = `rgba(${fg.join(",")},0.35)`;
          ctx.fillRect(p.x - 1, p.y - 1, 3, 3);
        }
        tr.progress += tr.speed;
        if (tr.progress > 1) tr.progress = 0;
        const total = tr.points.length - 1;
        const pos = tr.progress * total;
        const seg = Math.min(Math.max(0, total - 1), Math.floor(pos));
        const k = pos - seg;
        const a = tr.points[seg] ?? first;
        const b = tr.points[seg + 1] ?? a;
        const px = a.x + (b.x - a.x) * k;
        const py = a.y + (b.y - a.y) * k;
        ctx.fillStyle = `rgba(${fg.join(",")},0.95)`;
        ctx.fillRect(px - 1.5, py - 1.5, 4, 4);
      }
      if (!still) raf = requestAnimationFrame(draw);
    }
    draw();
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full opacity-40" />;
}

interface Ember {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
}

/** Brasas que suben lentamente. */
function EmbersFX() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const { fg, bg } = themeColors();
    const still = reducedMotion();
    let w = 0;
    let h = 0;
    let embers: Ember[] = [];
    function spawn(atBottom: boolean): Ember {
      const max = 120 + Math.random() * 220;
      return {
        x: Math.random() * w,
        y: atBottom ? h + Math.random() * 30 : Math.random() * h,
        vx: (Math.random() - 0.5) * 0.25,
        vy: 0.25 + Math.random() * 0.6,
        life: atBottom ? max : Math.random() * max,
        max,
        size: 1 + Math.random() * 2,
      };
    }
    function resize() {
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
      embers = Array.from({ length: 80 }, () => spawn(false));
    }
    resize();
    let raf = 0;
    function draw() {
      if (!ctx) return;
      ctx.fillStyle = `rgba(${bg.join(",")},0.3)`;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < embers.length; i++) {
        const e = embers[i];
        if (!e) continue;
        e.x += e.vx;
        e.y -= e.vy;
        e.life -= 1;
        if (e.life <= 0 || e.y < -10) {
          embers[i] = spawn(true);
          continue;
        }
        const alpha = Math.max(0, e.life / e.max) * 0.8;
        ctx.fillStyle = `rgba(${fg.join(",")},${String(alpha)})`;
        ctx.fillRect(e.x, e.y, e.size, e.size);
      }
      if (!still) raf = requestAnimationFrame(draw);
    }
    draw();
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full opacity-60" />;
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
      {effect === "crt" ? (
        <>
          <div className="fx-crt absolute inset-0" />
          <div className="fx-crt-scan absolute inset-x-0" />
        </>
      ) : null}
      {effect === "aurora" ? (
        <div className="fx-aurora absolute inset-0">
          <div className="fx-aurora-blob fx-aurora-a" />
          <div className="fx-aurora-blob fx-aurora-b" />
          <div className="fx-aurora-blob fx-aurora-c" />
        </div>
      ) : null}
      {effect === "circuit" ? <CircuitFX /> : null}
      {effect === "embers" ? <EmbersFX /> : null}
    </div>
  );
}
