import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";
import type { Session } from "../../bindings/github.com/sigkill/sigcourse/internal/auth/models";
import type { Course } from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/models";
import * as CatalogAPI from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/service";
import { Workspace } from "./Workspace";

vi.mock("../../bindings/github.com/sigkill/sigcourse/internal/auth/service", () => ({
  Logout: vi.fn(),
}));

vi.mock("../../bindings/github.com/sigkill/sigcourse/internal/catalog/service", () => ({
  ListEnrollments: vi.fn(),
  Recommend: vi.fn(),
  ListCourses: vi.fn(),
  ListProgressAll: vi.fn(),
  Enroll: vi.fn(),
  Unenroll: vi.fn(),
  GetCourse: vi.fn(),
}));

vi.mock("../../bindings/github.com/sigkill/sigcourse/internal/exam/service", () => ({
  ListCourseExams: vi.fn(() => Promise.resolve([])),
  StartExam: vi.fn(),
}));

vi.mock("../../bindings/github.com/sigkill/sigcourse/internal/metrics/service", () => ({
  GetConsent: vi.fn(() => Promise.resolve(false)),
  SetConsent: vi.fn(),
  Heartbeat: vi.fn(),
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

vi.mock("../../bindings/github.com/sigkill/sigcourse/internal/update/service", () => ({
  CurrentVersion: vi.fn(() => Promise.resolve("0.1.0")),
  Check: vi.fn(() => Promise.resolve(null)),
  CanSelfUpdate: vi.fn(() => Promise.resolve(false)),
  Available: vi.fn(() => Promise.resolve(false)),
  Apply: vi.fn(),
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

function session(): Session {
  return {
    access_token: "t",
    refresh_token: "r",
    token_type: "bearer",
    expires_in: 3600,
    user: {
      id: "u1",
      email: "tester@sigcourse.local",
      user_metadata: { apodo: "tester", nombre: "T", apellido: "T", pais: "AR", idioma: "ES", intereses: ["Red Team"] },
    },
  };
}

describe("Workspace secciones", () => {
  let consoleError: MockInstance;

  beforeEach(() => {
    vi.clearAllMocks();
    consoleError = vi.spyOn(console, "error");
    vi.mocked(CatalogAPI.ListEnrollments).mockResolvedValue([]);
    vi.mocked(CatalogAPI.Recommend).mockResolvedValue([]);
    vi.mocked(CatalogAPI.ListCourses).mockResolvedValue([COURSE]);
    vi.mocked(CatalogAPI.ListProgressAll).mockResolvedValue([]);
    vi.mocked(CatalogAPI.GetCourse).mockResolvedValue([COURSE, []]);
  });

  afterEach(() => {
    const calls = consoleError.mock.calls.map((c) => c.map(String).join(" "));
    consoleError.mockRestore();
    expect(calls.filter((m) => !m.includes("not wrapped in act"))).toEqual([]);
  });

  async function renderWorkspace() {
    render(<Workspace session={session()} onLogout={vi.fn()} onSessionChange={vi.fn()} />);
    await screen.findByText(/SISTEMA/);
    await waitFor(() => { expect(CatalogAPI.Recommend).toHaveBeenCalled(); });
  }

  it("navega entre secciones sin ventanas flotantes", { timeout: 15000 }, async () => {
    await renderWorkspace();
    const nav = screen.getByRole("navigation");

    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(within(nav).getByRole("button", { name: /catalogo/i }));
    await waitFor(() => { expect(CatalogAPI.ListCourses).toHaveBeenCalled(); });
    await screen.findByText(/CATALOGO/, {}, { timeout: 5000 });
  });

  it("abre un curso y vuelve al catálogo", { timeout: 15000 }, async () => {
    await renderWorkspace();
    const nav = screen.getByRole("navigation");
    fireEvent.click(within(nav).getByRole("button", { name: /catalogo/i }));

    const courseButton = await screen.findByRole("button", { name: "Malware 101" }, { timeout: 5000 });
    fireEvent.click(courseButton);
    await screen.findByText(/INDICE/, {}, { timeout: 5000 });

    fireEvent.click(screen.getByRole("button", { name: /volver/i }));
    await screen.findByText(/CATALOGO/, {}, { timeout: 5000 });
  });
});
