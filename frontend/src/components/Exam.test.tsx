import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Attempt } from "../../bindings/github.com/sigkill/sigcourse/internal/exam/models";
import * as ExamAPI from "../../bindings/github.com/sigkill/sigcourse/internal/exam/service";
import { Exam } from "./Exam";

vi.mock("../../bindings/github.com/sigkill/sigcourse/internal/exam/service", () => ({
  SubmitExam: vi.fn(),
  ExamHeartbeat: vi.fn(),
}));

vi.mock("../../bindings/github.com/sigkill/sigcourse/internal/metrics/service", () => ({
  Event: vi.fn(() => Promise.resolve()),
}));

const ATTEMPT: Attempt = {
  attempt_id: "a1",
  title: "Examen de prueba",
  ends_at: "2026-12-06T20:00:00Z",
  remaining_s: 125,
  questions: [
    { id: "q1", prompt: "2+2", options: ["3", "4"] },
    { id: "q2", prompt: "capital de Francia", options: ["Paris", "Roma"] },
  ],
};

describe("Exam", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ExamAPI.SubmitExam).mockResolvedValue({ score: 100, passed: true, pass_score: 70 });
  });

  it("muestra el reloj del servidor y el lockdown", () => {
    render(<Exam attempt={ATTEMPT} courseID="c1" onClose={vi.fn()} />);
    expect(screen.getByText("02:05")).toBeInTheDocument();
    expect(screen.getByText(/navegacion bloqueada/)).toBeInTheDocument();
  });

  it("envía las respuestas y muestra el resultado", async () => {
    render(<Exam attempt={ATTEMPT} courseID="c1" onClose={vi.fn()} />);
    fireEvent.click(screen.getByLabelText("4"));
    fireEvent.click(screen.getByLabelText("Paris"));
    fireEvent.click(screen.getByRole("button", { name: "enviar examen" }));
    fireEvent.click(screen.getByRole("button", { name: "confirmar" }));
    await waitFor(() => {
      expect(ExamAPI.SubmitExam).toHaveBeenCalledWith("a1", { q1: 1, q2: 0 });
    });
    await screen.findByText("100/100");
    expect(screen.getByText(/aprobado/)).toBeInTheDocument();
  });

  it("muestra el error del servidor y permite reintentar", async () => {
    vi.mocked(ExamAPI.SubmitExam).mockRejectedValue(new Error("tiempo agotado"));
    render(<Exam attempt={ATTEMPT} courseID="c1" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "enviar examen" }));
    fireEvent.click(screen.getByRole("button", { name: "confirmar" }));
    await screen.findByText(/tiempo agotado/);
  });
});
