import { describe, expect, it } from "vitest";
import type { Progress } from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/models";
import { fmtDuration, numField, summarizeProgress } from "./progress";

function row(lesson: string, course: string, kind: string, position: number, at = "2026-12-06T00:00:00Z"): Progress {
  return {
    id: `${lesson}-${kind}-${String(position)}`,
    course_id: course,
    lesson_id: lesson,
    kind,
    meta: { position_s: position, duration_s: 300 },
    created_at: at,
  };
}

describe("summarizeProgress", () => {
  it("toma la posición máxima por lección y no suma eventos repetidos", () => {
    const sum = summarizeProgress([
      row("l1", "c1", "video_progress", 10),
      row("l1", "c1", "video_progress", 90),
      row("l1", "c1", "video_paused", 40),
      row("l2", "c1", "video_progress", 30),
    ]);
    expect(sum.lessons).toBe(2);
    expect(sum.watchedSeconds).toBe(120);
    expect(sum.courses).toBe(1);
  });

  it("cuenta lecciones completadas y cursos distintos", () => {
    const sum = summarizeProgress([
      row("l1", "c1", "video_completed", 300),
      row("l2", "c2", "video_progress", 5),
    ]);
    expect(sum.completed).toBe(1);
    expect(sum.courses).toBe(2);
  });

  it("limita la actividad reciente", () => {
    const rows = Array.from({ length: 20 }, (_, i) => row(`l${String(i)}`, "c1", "video_progress", i));
    expect(summarizeProgress(rows, 5).recent).toHaveLength(5);
  });

  it("ignora eventos sin lección para el tiempo", () => {
    const sum = summarizeProgress([{ ...row("l1", "c1", "video_progress", 50), lesson_id: "" }]);
    expect(sum.lessons).toBe(0);
    expect(sum.watchedSeconds).toBe(0);
  });

  it("no rompe con meta nula", () => {
    const r = row("l1", "c1", "video_progress", 0);
    r.meta = null;
    expect(numField(r.meta, "position_s")).toBe(0);
    expect(summarizeProgress([r]).watchedSeconds).toBe(0);
  });
});

describe("fmtDuration", () => {
  it("formatea horas, minutos y segundos", () => {
    expect(fmtDuration(0)).toBe("00m");
    expect(fmtDuration(45)).toBe("45s");
    expect(fmtDuration(125)).toBe("2m 05s");
    expect(fmtDuration(3725)).toBe("1h 02m");
  });
});
