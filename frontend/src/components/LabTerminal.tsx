import { useEffect, useRef, useState } from "react";
import { Events } from "@wailsio/runtime";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import type { Grade, LabSession } from "../../bindings/github.com/sigkill/sigcourse/internal/lab/models";
import * as LabAPI from "../../bindings/github.com/sigkill/sigcourse/internal/lab/service";
import { Button, Panel } from "./ui";

function cssColor(name: string, fallback: string): string {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return raw ? `rgb(${raw})` : fallback;
}

export function LabTerminal({ session, onClose }: { session: LabSession; onClose: () => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [grade, setGrade] = useState<Grade | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const term = new Terminal({
      fontFamily: '"JetBrains Mono", ui-monospace, monospace',
      fontSize: 12,
      cursorBlink: true,
      theme: {
        background: cssColor("--bg", "#050805"),
        foreground: cssColor("--text", "#c8ffc8"),
        cursor: cssColor("--primary", "#00ff41"),
        selectionBackground: cssColor("--dim", "#1f7a33"),
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box);
    try {
      fit.fit();
    } catch {
      // sin dimensiones todavía
    }

    const dataSub = term.onData((data) => {
      void LabAPI.LabWrite(data).catch(() => undefined);
    });
    const offOutput = Events.On("lab:output", (ev) => {
      const text = typeof ev.data === "string" ? ev.data : "";
      if (text) term.write(text);
    });
    const offExit = Events.On("lab:exit", () => {
      term.write("\r\n[session terminada]\r\n");
    });

    function onResize() {
      try {
        fit.fit();
      } catch {
        return;
      }
      void LabAPI.LabResize(term.cols, term.rows).catch(() => undefined);
    }
    onResize();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
    ro?.observe(box);

    return () => {
      ro?.disconnect();
      dataSub.dispose();
      offOutput();
      offExit();
      term.dispose();
    };
  }, []);

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const g = await LabAPI.SubmitLab();
      if (g) setGrade(g);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function close() {
    try {
      await LabAPI.KillLab();
    } catch {
      // el sandbox se cierra igual
    }
    onClose();
  }

  return (
    <Panel title={`LAB: ${session.title}`}>
      {session.instructions ? (
        <p className="text-dim text-[11px] mb-2 whitespace-pre-wrap">{session.instructions}</p>
      ) : null}
      <div ref={boxRef} className="h-[360px] border border-dim/40 bg-black p-1" />
      {error ? <p className="text-danger text-xs mt-2">error: {error}</p> : null}
      {grade ? (
        <div className={`mt-2 border px-3 py-2 text-xs ${grade.passed ? "border-primary/60 text-primary" : "border-danger/60 text-danger"}`}>
          nota: {grade.grade}/100 · {grade.passed ? "aprobado" : "desaprobado"}
          {grade.feedback ? <span className="text-dim"> · {grade.feedback}</span> : null}
        </div>
      ) : null}
      <div className="flex items-center gap-2 mt-2">
        <Button variant="primary" disabled={busy || grade !== null} onClick={() => { void submit(); }}>
          {busy ? "enviando..." : "enviar evidencia"}
        </Button>
        <Button onClick={() => { void close(); }}>cerrar lab</Button>
        <span className="text-dim/60 text-[10px] ml-auto">sandbox firejail · sin red</span>
      </div>
    </Panel>
  );
}
