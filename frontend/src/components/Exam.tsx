import { useCallback, useEffect, useRef, useState } from "react";
import type { Attempt, Result } from "../../bindings/github.com/sigkill/sigcourse/internal/exam/models";
import * as ExamAPI from "../../bindings/github.com/sigkill/sigcourse/internal/exam/service";
import * as MetricsAPI from "../../bindings/github.com/sigkill/sigcourse/internal/metrics/service";
import { Button } from "./ui";

function mmss(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function Exam({ attempt, courseID, onClose }: { attempt: Attempt; courseID: string; onClose: () => void }) {
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [remaining, setRemaining] = useState(attempt.remaining_s);
  const [submitting, setSubmitting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const submitted = useRef(false);
  const questions = attempt.questions ?? [];

  const submit = useCallback(async () => {
    if (submitted.current) return;
    submitted.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const res = await ExamAPI.SubmitExam(attempt.attempt_id, answersRef.current);
      if (res) {
        setResult(res);
        void MetricsAPI.Event("exam_submit", courseID, "").catch(() => undefined);
      }
    } catch (e) {
      submitted.current = false;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  }, [attempt.attempt_id, courseID]);

  // reloj local que solo decrece; se resincroniza con el servidor
  useEffect(() => {
    if (result) return;
    const id = window.setInterval(() => {
      setRemaining((r) => Math.max(0, r - 1));
    }, 1000);
    return () => { window.clearInterval(id); };
  }, [result]);

  useEffect(() => {
    if (remaining === 0 && !result && !submitted.current) void submit();
  }, [remaining, result, submit]);

  // heartbeat: el servidor manda el tiempo restante real
  useEffect(() => {
    if (result) return;
    const id = window.setInterval(() => {
      void ExamAPI.ExamHeartbeat(attempt.attempt_id)
        .then((h) => { if (h) setRemaining(h.remaining_s); })
        .catch(() => undefined);
    }, 30000);
    return () => { window.clearInterval(id); };
  }, [attempt.attempt_id, result]);

  // lockdown: pantalla completa mientras dura el examen
  useEffect(() => {
    const el = document.documentElement;
    try {
      void el.requestFullscreen().catch(() => undefined);
    } catch {
      // jsdom o entorno sin fullscreen
    }
    return () => {
      try {
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      } catch {
        // sin fullscreen
      }
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 bg-bg text-text font-mono overflow-y-auto">
      <div className="max-w-4xl mx-auto p-4 space-y-4">
        <div className="border-b border-dim/60 pb-2 flex items-center gap-3 text-xs">
          <span className="text-primary truncate">┌─[ EXAMEN: {attempt.title} ]─┐</span>
          <span className={`ml-auto shrink-0 ${remaining <= 60 ? "text-danger term-pulse" : "text-primary"}`}>
            {mmss(remaining)}
          </span>
        </div>
        <p className="text-dim text-[10px]">navegacion bloqueada · reloj del servidor · sin respuestas visibles</p>

        {result ? (
          <div className="border border-primary/60 p-6 text-center space-y-3">
            <p className="text-primary text-3xl">{result.score}/100</p>
            <p className={result.passed ? "text-primary" : "text-danger"}>
              {result.passed ? "aprobado" : "desaprobado"} (minimo {result.pass_score})
            </p>
            <Button variant="primary" onClick={onClose}>cerrar</Button>
          </div>
        ) : (
          <>
            {questions.map((q, qi) => (
              <div key={q.id} className="border border-dim/40 p-3 space-y-2">
                <p className="text-text text-xs">
                  {String(qi + 1).padStart(2, "0")}. {q.prompt}
                </p>
                <div className="space-y-1">
                  {(q.options ?? []).map((opt, oi) => (
                    <label
                      key={oi}
                      className={`flex items-center gap-2 text-[11px] px-2 py-1 border cursor-pointer ${
                        answers[q.id] === oi ? "border-primary text-primary bg-primary/5" : "border-dim/30 text-dim hover:text-text"
                      }`}
                    >
                      <input
                        type="radio"
                        name={q.id}
                        checked={answers[q.id] === oi}
                        onChange={() => { setAnswers((prev) => ({ ...prev, [q.id]: oi })); }}
                        className="accent-[rgb(var(--primary))]"
                      />
                      {opt}
                    </label>
                  ))}
                </div>
              </div>
            ))}

            {error ? <p className="text-danger text-xs">error: {error}</p> : null}

            <div className="flex flex-wrap items-center gap-3">
              {confirming ? (
                <>
                  <span className="text-amber text-[11px]">enviar examen? no se puede volver atras.</span>
                  <Button variant="primary" disabled={submitting} onClick={() => { void submit(); }}>
                    {submitting ? "enviando..." : "confirmar"}
                  </Button>
                  <Button disabled={submitting} onClick={() => { setConfirming(false); }}>cancelar</Button>
                </>
              ) : (
                <Button variant="primary" onClick={() => { setConfirming(true); }}>enviar examen</Button>
              )}
              <span className="text-dim text-[10px]">
                respondidas: {Object.keys(answers).length}/{questions.length}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
