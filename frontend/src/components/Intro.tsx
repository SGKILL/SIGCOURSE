import { useEffect, useRef } from "react";
import { SIGCOURSE_ART } from "../lib/ascii";

/** Intro post-login: título ASCII y arranque del ambiente del curso. */
export function Intro({ apodo, onDone }: { apodo: string; onDone: () => void }) {
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const id = window.setTimeout(() => { done.current(); }, 3800);
    return () => { window.clearTimeout(id); };
  }, []);

  return (
    <div
      className="fixed inset-0 z-[60] bg-bg flex items-center justify-center cursor-pointer"
      onClick={() => { done.current(); }}
    >
      <div className="text-center space-y-3 px-4">
        <pre className="text-primary text-[8px] sm:text-[10px] md:text-[12px] leading-tight term-glow">
          {SIGCOURSE_ART.join("\n")}
        </pre>
        <p className="text-dim text-xs">
          bienvenido, <span className="text-name">{apodo}</span>. cargando ruta...
        </p>
        <p className="text-dim/60 text-[10px]">click para saltar</p>
      </div>
    </div>
  );
}
