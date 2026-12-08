import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "../../bindings/github.com/sigkill/sigcourse/internal/auth/models";
import type { Course } from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/models";
import * as CatalogAPI from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/service";
import { Dashboard } from "./Dashboard";

vi.mock("../../bindings/github.com/sigkill/sigcourse/internal/catalog/service", () => ({
  Recommend: vi.fn(),
  ListEnrollments: vi.fn(),
  Enroll: vi.fn(),
}));

function course(id: string, title: string, difficulty: string): Course {
  return { id, slug: id, title, difficulty, category: "Red Team", lang: "ES", description: "" };
}

function session(interests: string[], idioma = "ES"): Session {
  return {
    access_token: "t",
    refresh_token: "r",
    token_type: "bearer",
    expires_in: 3600,
    user: {
      id: "u1",
      email: "tester@sigcourse.local",
      user_metadata: { apodo: "tester", nombre: "T", apellido: "T", pais: "AR", idioma, intereses: interests },
    },
  };
}

describe("Dashboard ruta de estudio", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("arma la ruta con los intereses y ofrece el próximo curso", async () => {
    vi.mocked(CatalogAPI.Recommend).mockResolvedValue([
      course("1", "Alpha", "beginner"),
      course("2", "Beta", "intermediate"),
    ]);
    vi.mocked(CatalogAPI.ListEnrollments).mockResolvedValue([]);
    vi.mocked(CatalogAPI.Enroll).mockResolvedValue(undefined);

    const onEnrolled = vi.fn();
    render(
      <Dashboard
        session={session(["Red Team"])}
        enrolledCount={0}
        onNavigate={vi.fn()}
        onOpenCourse={vi.fn()}
        onEnrolled={onEnrolled}
      />,
    );

    await screen.findByText(/oferta :: próximo curso/i);
    expect(CatalogAPI.Recommend).toHaveBeenCalledWith(["Red Team"], "ES");
    expect(screen.getAllByText(/Alpha/).length).toBeGreaterThan(0);
    expect(screen.getByText(/etapa 2 · intermedios/i)).toBeInTheDocument();

    const enrollButtons = screen.getAllByRole("button", { name: "inscribirme" });
    const first = enrollButtons[0];
    if (!first) throw new Error("sin botón inscribirme");
    fireEvent.click(first);
    await waitFor(() => {
      expect(CatalogAPI.Enroll).toHaveBeenCalledWith("1");
      expect(onEnrolled).toHaveBeenCalled();
    });
  });

  it("usa español por defecto si no hay idioma guardado", async () => {
    vi.mocked(CatalogAPI.Recommend).mockResolvedValue([]);
    vi.mocked(CatalogAPI.ListEnrollments).mockResolvedValue([]);

    render(
      <Dashboard
        session={session(["Red Team"], "")}
        enrolledCount={0}
        onNavigate={vi.fn()}
        onOpenCourse={vi.fn()}
        onEnrolled={vi.fn()}
      />,
    );
    await waitFor(() => {
      expect(CatalogAPI.Recommend).toHaveBeenCalledWith(["Red Team"], "ES");
    });
  });

  it("invita a elegir intereses si no hay ninguno", async () => {
    render(
      <Dashboard
        session={session([])}
        enrolledCount={0}
        onNavigate={vi.fn()}
        onOpenCourse={vi.fn()}
        onEnrolled={vi.fn()}
      />,
    );
    await screen.findByText(/tu ruta se arma con tus intereses/i);
    expect(CatalogAPI.Recommend).not.toHaveBeenCalled();
  });
});
