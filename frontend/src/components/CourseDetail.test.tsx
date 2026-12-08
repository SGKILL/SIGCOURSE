import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Course, Enrollment, ModuleWithLessons } from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/models";
import * as CatalogAPI from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/service";
import * as Player from "../../bindings/github.com/sigkill/sigcourse/internal/player/service";
import { CourseDetail } from "./CourseDetail";

vi.mock("../../bindings/github.com/sigkill/sigcourse/internal/catalog/service", () => ({
  GetCourse: vi.fn(),
  ListEnrollments: vi.fn(),
  Enroll: vi.fn(),
}));

vi.mock("../../bindings/github.com/sigkill/sigcourse/internal/exam/service", () => ({
  ListCourseExams: vi.fn(() => Promise.resolve([])),
  StartExam: vi.fn(),
}));

vi.mock("../../bindings/github.com/sigkill/sigcourse/internal/metrics/service", () => ({
  Event: vi.fn(() => Promise.resolve()),
}));

vi.mock("../../bindings/github.com/sigkill/sigcourse/internal/lab/service", () => ({
  Available: vi.fn(() => Promise.resolve([true, "firejail 0.9"])),
  ListCourseLabs: vi.fn(() => Promise.resolve([])),
  StartLab: vi.fn(),
  SubmitLab: vi.fn(),
  KillLab: vi.fn(),
  LabWrite: vi.fn(),
  LabResize: vi.fn(),
}));

vi.mock("../../bindings/github.com/sigkill/sigcourse/internal/player/service", () => ({
  StreamURL: vi.fn(),
  RecordProgress: vi.fn(),
  ListProgress: vi.fn(),
}));

const COURSE: Course = {
  id: "course-1",
  slug: "malware-101",
  title: "Malware 101",
  category: "Malware",
  difficulty: "beginner",
  lang: "ES",
  description: "curso de prueba",
};

const ENROLLMENT: Enrollment = { id: "e1", status: "active", started_at: "2026-12-06T00:00:00Z", course: COURSE };

const MODULES: ModuleWithLessons[] = [
  {
    module: { id: "m1", title: "Modulo 1", position: 1 },
    lessons: [
      { id: "l1", title: "Leccion 1", position: 1, kind: "video" },
      { id: "l2", title: "Leccion 2", position: 2, kind: "video" },
    ],
  },
];

describe("CourseDetail player", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(CatalogAPI.GetCourse).mockResolvedValue([COURSE, MODULES]);
    vi.mocked(CatalogAPI.ListEnrollments).mockResolvedValue([ENROLLMENT]);
    vi.mocked(CatalogAPI.Enroll).mockResolvedValue(undefined);
    vi.mocked(Player.ListProgress).mockResolvedValue([]);
    vi.mocked(Player.StreamURL).mockResolvedValue("http://127.0.0.1:5555/v/l1?t=firma");
    vi.mocked(Player.RecordProgress).mockResolvedValue(undefined);
  });

  it("solo expone la URL local del proxy al webview", async () => {
    const { container } = render(<CourseDetail courseID="course-1" onBack={vi.fn()} />);
    fireEvent.click(await screen.findByText("Leccion 1"));
    await waitFor(() => {
      expect(container.querySelector("video")).not.toBeNull();
    });
    const video = container.querySelector("video");
    expect(video?.getAttribute("src")).toBe("http://127.0.0.1:5555/v/l1?t=firma");
    expect(Player.StreamURL).toHaveBeenCalledWith("l1");
    expect(document.body.innerHTML).not.toContain("elhacker.info");
  });

  it("ofrece inscribirse si el curso no está en la lista del usuario", async () => {
    vi.mocked(CatalogAPI.ListEnrollments).mockResolvedValue([]);
    render(<CourseDetail courseID="course-1" onBack={vi.fn()} />);
    await waitFor(() => { expect(CatalogAPI.ListEnrollments).toHaveBeenCalled(); });
    fireEvent.click(await screen.findByText("Leccion 1"));
    await screen.findByText(/no estas inscripto en este curso/i);
    expect(Player.StreamURL).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "inscribirme" }));
    await waitFor(() => { expect(CatalogAPI.Enroll).toHaveBeenCalledWith("course-1"); });
  });

  it("muestra el error del proxy sin romper el curso", async () => {
    vi.mocked(Player.StreamURL).mockRejectedValue(new Error("no hay video disponible para esta lección"));
    render(<CourseDetail courseID="course-1" onBack={vi.fn()} />);
    fireEvent.click(await screen.findByText("Leccion 2"));
    await screen.findByText(/no hay video disponible/i);
  });
});
