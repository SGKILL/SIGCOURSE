import { motion, useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";
import { QUICK_ANSWERS, quickText } from "../lib/chat";
import type { ChatMsg, QuickAnswer } from "../lib/chat";
import { useLocale } from "../lib/locale";
import { resizeRect } from "../lib/sigtermSize";
import type { Corner, WidgetRect } from "../lib/sigtermSize";
import { besideAnchor, inputMatches, targetMatches, TOUR } from "../lib/tour";
import { useAnchorRect } from "../lib/useAnchorRect";
import { TourOverlay } from "./Tour";

const TIPS: Record<string, [string, string][]> = {
  dashboard: [
    ["Bienvenido a SIGCOURSE, operador.", "Welcome to SIGCOURSE, operator."],
    ["Explora el catalogo para elegir tu primera ruta.", "Explore the catalog to pick your first path."],
    ["Tus cursos inscritos quedan en MIS CURSOS.", "Your enrolled courses live in MY COURSES."],
  ],
  catalog: [
    ["Usa los filtros para acotar por idioma, categoria o dificultad.", "Use the filters to narrow by language, category or difficulty."],
    ["Toca el nombre del curso para abrir el indice.", "Click a course name to open its index."],
    ["Toca inscribirme para guardarlo en tus cursos.", "Click enroll to save it to your courses."],
  ],
  enrolled: [
    ["Aqui ves los cursos en los que ya te inscribiste.", "Here are the courses you are enrolled in."],
    ["Toca abrir para entrar al indice de lecciones.", "Click open to enter the lesson index."],
  ],
  certificates: [
    ["Emite el certificado de un curso cuando superes el 80%.", "Issue a course certificate once you pass 80%."],
    ["El PDF se guarda en tu carpeta personal.", "The PDF is saved to your home folder."],
  ],
  chat: [
    ["Un canal general y uno por categoria.", "One general channel and one per category."],
    ["El badge al lado del nombre muestra admin o pro.", "The badge next to each name shows admin or pro."],
  ],
  planes: [
    ["Los planes habilitan la personalizacion paga.", "Plans unlock paid customization."],
    ["Puedes cambiar fuentes, color del nombre y bordes.", "You can change fonts, name color and borders."],
    ["Las tutorias 1:1 estan proximamente.", "1:1 tutoring is coming soon."],
  ],
  course: [
    ["Selecciona una leccion del indice para verla.", "Select a lesson from the index to watch it."],
    ["El reproductor usa el proxy local para ocultar la URL de origen.", "The player uses the local proxy to hide the origin URL."],
  ],
  settings: [
    ["Aqui revisas tu cuenta, intereses y colores.", "Here you manage your account, interests and colors."],
    ["Preguntas simples con opciones desde el boton preguntas.", "Simple questions with options from the questions tab."],
  ],
};

const AVATAR = [
  "   [ o_o ]",
  "  /|  |  |\\",
  "   |  |  |",
  "  / \\   / \\",
];

interface Pos {
  x: number;
  y: number;
}

const POS_KEY = "sigcourse.sigterm.pos";
const OPEN_KEY = "sigcourse.sigterm.open";
const SIZE_KEY = "sigcourse.sigterm.size";
const WIDGET = 320;
const MIN_W = 280;
const MIN_H = 240;
const MARGIN = 12;

interface Size {
  w: number;
  h: number;
}

function clampPos(p: Pos, size: Size = { w: WIDGET, h: WIDGET }): Pos {
  if (typeof window === "undefined") return p;
  const maxX = Math.max(MARGIN, window.innerWidth - size.w - MARGIN);
  const maxY = Math.max(MARGIN, window.innerHeight - size.h - MARGIN);
  return {
    x: Math.min(Math.max(MARGIN, p.x), maxX),
    y: Math.min(Math.max(MARGIN, p.y), maxY),
  };
}

function clampSize(s: Size): Size {
  if (typeof window === "undefined") return s;
  return {
    w: Math.min(Math.max(MIN_W, s.w), Math.max(MIN_W, window.innerWidth - MARGIN * 2)),
    h: Math.min(Math.max(MIN_H, s.h), Math.max(MIN_H, window.innerHeight - MARGIN * 2)),
  };
}

function initialSize(): Size {
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(SIZE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Size>;
        if (typeof parsed.w === "number" && typeof parsed.h === "number") {
          return clampSize({ w: parsed.w, h: parsed.h });
        }
      }
    } catch {
      // tamano default
    }
  }
  return { w: WIDGET, h: WIDGET };
}

function initialPos(): Pos {
  if (typeof window === "undefined") return { x: 20, y: 20 };
  try {
    const raw = localStorage.getItem(POS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Pos>;
      if (typeof parsed.x === "number" && typeof parsed.y === "number") {
        return clampPos({ x: parsed.x, y: parsed.y });
      }
    }
  } catch {
    // posicion default
  }
  return { x: window.innerWidth - WIDGET - 20, y: window.innerHeight - WIDGET - 20 };
}

export function Sigterm({
  view,
  touring,
  onStartTour,
  onTourEnd,
}: {
  view: string;
  touring: boolean;
  onStartTour: () => void;
  onTourEnd: () => void;
}) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(OPEN_KEY) !== "0";
    } catch {
      return true;
    }
  });
  const [mode, setMode] = useState<"idle" | "qa">("idle");
  const [pos, setPos] = useState<Pos>(initialPos);
  const [size, setSize] = useState<Size>(initialSize);
  const [dragging, setDragging] = useState(false);
  const sizeRef = useRef(size);
  const resize = useRef<{ corner: Corner; sx: number; sy: number; rect: WidgetRect } | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const placedStep = useRef(-1);
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const reduced = useReducedMotion();
  const { t, locale } = useLocale();
  const tips = (TIPS[view] ?? TIPS.dashboard ?? []).map(([es, en]) => t(es, en));
  const step = touring ? TOUR.steps[stepIndex] : undefined;
  const rect = useAnchorRect(step?.anchor ?? null, touring);

  useEffect(() => {
    sizeRef.current = size;
  }, [size]);

  useEffect(() => {
    function onResize() {
      const s = clampSize(sizeRef.current);
      if (s.w !== sizeRef.current.w || s.h !== sizeRef.current.h) setSize(s);
      setPos((p) => clampPos(p, s));
    }
    window.addEventListener("resize", onResize);
    return () => { window.removeEventListener("resize", onResize); };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SIZE_KEY, JSON.stringify(size));
    } catch {
      // persistencia best-effort
    }
  }, [size]);

  useEffect(() => {
    try {
      localStorage.setItem(OPEN_KEY, open ? "1" : "0");
    } catch {
      // persistencia best-effort
    }
  }, [open]);

  useEffect(() => {
    if (dragging) return;
    try {
      localStorage.setItem(POS_KEY, JSON.stringify(pos));
    } catch {
      // persistencia best-effort
    }
  }, [pos, dragging]);

  useEffect(() => {
    if (touring) {
      setStepIndex(0);
      setOpen(true);
    }
  }, [touring]);

  // ubicar el widget al lado del ancla una sola vez por paso (evita animar en cada scroll)
  useEffect(() => {
    if (!touring || !rect || placedStep.current === stepIndex) return;
    placedStep.current = stepIndex;
    setPos(besideAnchor(rect, sizeRef.current, MARGIN, { width: window.innerWidth, height: window.innerHeight }));
  }, [touring, rect, stepIndex]);

  const advance = useCallback(() => {
    if (stepIndex + 1 >= TOUR.steps.length) {
      onTourEnd();
      return;
    }
    setStepIndex(stepIndex + 1);
  }, [stepIndex, onTourEnd]);

  useEffect(() => {
    if (!touring || !step) return;
    function onClick(e: MouseEvent) {
      if (step?.accion === "click" && targetMatches(step.anchor, e.target)) advance();
    }
    function onInput(e: Event) {
      if (step?.accion === "input" && inputMatches(step, e.target)) advance();
    }
    document.addEventListener("click", onClick);
    document.addEventListener("input", onInput);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("input", onInput);
    };
  }, [touring, step, advance]);





  function askQuick(qa: QuickAnswer) {
    const txt = quickText(qa, locale);
    setChat((prev) => [...prev, { role: "user", content: txt.question }, { role: "assistant", content: txt.answer }]);
  }



  function startDrag(e: React.PointerEvent<HTMLDivElement>) {
    if (touring || e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
    setDragging(true);
  }

  function onDrag(e: React.PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    setPos(clampPos({ x: e.clientX - drag.current.dx, y: e.clientY - drag.current.dy }, size));
  }

  function startResize(e: React.PointerEvent<HTMLSpanElement>, corner: Corner) {
    if (touring || e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    resize.current = { corner, sx: e.clientX, sy: e.clientY, rect: { x: pos.x, y: pos.y, w: size.w, h: size.h } };
  }

  function onResizeMove(e: React.PointerEvent<HTMLSpanElement>) {
    const r = resize.current;
    if (!r) return;
    const next = resizeRect(
      r.rect,
      r.corner,
      e.clientX - r.sx,
      e.clientY - r.sy,
      { w: MIN_W, h: MIN_H },
      { w: Math.max(MIN_W, window.innerWidth - MARGIN * 2), h: Math.max(MIN_H, window.innerHeight - MARGIN * 2) },
    );
    setSize({ w: next.w, h: next.h });
    setPos(clampPos({ x: next.x, y: next.y }, { w: next.w, h: next.h }));
  }

  function endResize(e: React.PointerEvent<HTMLSpanElement>) {
    if (!resize.current) return;
    resize.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }

  function endDrag(e: React.PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }

  function setActiveMode(next: "idle" | "qa") {
    setMode(next);
    if (touring) onTourEnd();
  }

  if (!open && !touring) {
    return (
      <button
        type="button"
        className="fixed bottom-4 right-4 z-40 border border-primary/70 bg-bg/95 px-3 py-1.5 text-primary text-[11px] hover:bg-primary/10 term-glow"
        onClick={() => { setOpen(true); }}
      >
        SIGTERM [ + ]
      </button>
    );
  }

  const tourPos = touring && rect
    ? besideAnchor(rect, size, MARGIN, { width: window.innerWidth, height: window.innerHeight })
    : null;
  const shownPos = tourPos ?? pos;

  return (
    <>
      {touring ? <TourOverlay rect={rect} /> : null}
      <motion.div
        className={`fixed z-40 border bg-bg/95 flex flex-col font-mono text-[11px] ${
          dragging ? "border-primary" : "border-primary/70"
        }`}
        initial={false}
        animate={{ left: shownPos.x, top: shownPos.y }}
        transition={{ duration: reduced || dragging ? 0 : 0.25 }}
        style={{ position: "fixed", width: size.w, height: size.h }}
      >
        {!touring ? (
          <>
            {(["nw", "ne", "sw", "se"] as Corner[]).map((corner) => (
              <span
                key={corner}
                role="presentation"
                className={`absolute w-2.5 h-2.5 z-20 ${
                  corner === "nw"
                    ? "left-0 top-0 cursor-nwse-resize"
                    : corner === "se"
                      ? "right-0 bottom-0 cursor-nwse-resize"
                      : corner === "ne"
                        ? "right-0 top-0 cursor-nesw-resize"
                        : "left-0 bottom-0 cursor-nesw-resize"
                }`}
                onPointerDown={(e) => { startResize(e, corner); }}
                onPointerMove={onResizeMove}
                onPointerUp={endResize}
                onPointerCancel={endResize}
              />
            ))}
          </>
        ) : null}
        <div
          className={`flex items-center gap-2 border-b border-primary/50 px-2 py-1.5 select-none bg-primary/5 ${
            touring ? "cursor-default" : "cursor-move"
          }`}
          onPointerDown={startDrag}
          onPointerMove={onDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <span className="text-primary term-glow">SIGTERM</span>
          <span className="text-dim text-[10px]">:: asistente</span>
          <span className="ml-auto flex items-center gap-2">
            <span className="text-primary term-pulse">●</span>
            {!touring ? (
              <button
                type="button"
                className="text-dim hover:text-primary px-1"
                onPointerDown={(e) => { e.stopPropagation(); }}
                onClick={() => { setOpen(false); }}
                aria-label="minimizar SIGTERM"
              >
                [ - ]
              </button>
            ) : null}
          </span>
        </div>

        <div className="flex border-b border-dim/40 text-[10px]">
          <button
            type="button"
            className={`flex-1 py-1 ${!touring && mode === "idle" ? "text-primary bg-primary/10" : "text-dim hover:text-text"}`}
            onClick={() => { setActiveMode("idle"); }}
          >
            idle
          </button>
          <button
            type="button"
            className={`flex-1 py-1 ${touring ? "text-primary bg-primary/10" : "text-dim hover:text-text"}`}
            onClick={() => { if (!touring) onStartTour(); }}
          >
            tour
          </button>
          <button
            type="button"
            className={`flex-1 py-1 ${!touring && mode === "qa" ? "text-primary bg-primary/10" : "text-dim hover:text-text"}`}
            onClick={() => { setActiveMode("qa"); }}
          >
            {t("preguntas", "questions")}
          </button>
        </div>

        <div className="px-2 pt-2">
          <pre className="text-primary leading-tight text-[10px] term-glow">{AVATAR.join("\n")}</pre>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-2 py-2 space-y-1.5">
          {touring && step ? (
            <>
              <p className="text-primary text-[10px]">[{stepIndex + 1}/{TOUR.steps.length}] {t("tour guiado", "guided tour")}</p>
              <p className="text-text">{locale === "en" && step.texto_en ? step.texto_en : step.texto}</p>
              <p className="text-dim/80 text-[10px]">
                {step.accion === "click"
                  ? t("> accion: haz clic en el elemento resaltado", "> action: click the highlighted element")
                  : t(`> accion: escribe al menos ${String(step.min ?? 1)} caracteres`, `> action: type at least ${String(step.min ?? 1)} characters`)}
              </p>
              <p className="text-dim/60 text-[10px]">{t("o avanza paso a paso con los botones.", "or move step by step with the buttons.")}</p>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={stepIndex === 0}
                  className="text-dim hover:text-primary text-[10px] disabled:opacity-30"
                  onClick={() => { setStepIndex(Math.max(0, stepIndex - 1)); }}
                >
                  [ &lt; {t("atras", "back")} ]
                </button>
                <button type="button" className="text-primary text-[10px]" onClick={advance}>
                  [ {t("siguiente", "next")} &gt; ]
                </button>
                <button type="button" className="ml-auto text-dim hover:text-primary text-[10px]" onClick={onTourEnd}>
                  [ {t("saltar", "skip")} ]
                </button>
              </div>
            </>
          ) : mode === "idle" ? (
            <>
              {tips.map((t, i) => (
                <p key={i} className="text-text">
                  <span className="text-primary">&gt;</span> {t}
                </p>
              ))}
              <p className="text-dim/70 pt-1">{t("modo idle · sin modelo", "idle mode · no model")}</p>
            </>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1">
                {QUICK_ANSWERS.map((qa) => (
                  <button
                    key={qa.id}
                    type="button"
                    className="border border-dim/40 px-1.5 py-0.5 text-[10px] text-dim hover:border-primary hover:text-primary"
                    onClick={() => { askQuick(qa); }}
                  >
                    {quickText(qa, locale).question}
                  </button>
                ))}
              </div>
              {chat.length === 0 ? (
                <p className="text-dim/80 text-[10px]">{t("preguntale algo a SIGTERM sobre el curso.", "ask SIGTERM something about the course.")}</p>
              ) : null}
              {chat.map((m) => (
                <div key={`${m.role}-${m.content.slice(0, 24)}`} className={m.role === "user" ? "text-text" : "text-primary/90"}>
                  <span className="text-dim text-[10px]">{m.role === "user" ? t("> usuario: ", "> user: ") : "SIGTERM: "}</span>
                  <span className="whitespace-pre-wrap">{m.content}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="border-t border-dim/40 px-2 py-1 text-[10px] text-dim/70 flex justify-between">
          <span>
            {touring ? t("tour / guiando", "tour / guiding") : mode === "idle" ? t("idle / guia", "idle / guide") : t("preguntas / simple", "questions / simple")}
          </span>
          <span className="term-cursor text-primary">█</span>
        </div>
      </motion.div>
    </>
  );
}
