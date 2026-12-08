import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Sigterm } from "./Sigterm";

function props(overrides: Partial<Parameters<typeof Sigterm>[0]> = {}): Parameters<typeof Sigterm>[0] {
  return { view: "dashboard", touring: false, onStartTour: vi.fn(), onTourEnd: vi.fn(), ...overrides };
}

function byTourID(id: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`[data-tour-id="${id}"]`);
  if (!el) throw new Error(`falta el ancla ${id}`);
  return el;
}

function anchor(tag: "button" | "input", id: string): HTMLElement {
  const el = document.createElement(tag);
  el.setAttribute("data-tour-id", id);
  document.body.appendChild(el);
  return el;
}

describe("Sigterm", () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = "";
  });

  it("minimiza y restaura el widget", () => {
    render(<Sigterm {...props()} />);
    fireEvent.click(screen.getByLabelText("minimizar SIGTERM"));
    expect(screen.queryByLabelText("minimizar SIGTERM")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "SIGTERM [ + ]" }));
    expect(screen.getByLabelText("minimizar SIGTERM")).toBeInTheDocument();
  });

  it("recuerda el estado minimizado", () => {
    localStorage.setItem("sigcourse.sigterm.open", "0");
    render(<Sigterm {...props()} />);
    expect(screen.getByRole("button", { name: "SIGTERM [ + ]" })).toBeInTheDocument();
  });

  it("lanza el tour desde la pestaña tour", () => {
    const onStartTour = vi.fn();
    render(<Sigterm {...props({ onStartTour })} />);
    fireEvent.click(screen.getByRole("button", { name: "tour" }));
    expect(onStartTour).toHaveBeenCalled();
  });

  it("avanza el tour con las acciones reales del usuario", async () => {
    const onTourEnd = vi.fn();
    anchor("button", "nav-catalog");
    const search = anchor("input", "catalogo-search");
    anchor("button", "nav-enrolled");
    anchor("button", "nav-certificates");
    anchor("button", "nav-chat");
    anchor("button", "nav-planes");

    render(<Sigterm {...props({ touring: true, onTourEnd })} />);
    expect(screen.getByText(/Este es el catalogo/)).toBeInTheDocument();

    fireEvent.click(byTourID("nav-catalog"));
    expect(await screen.findByText(/Busca algo/)).toBeInTheDocument();

    fireEvent.input(search, { target: { value: "linux" } });
    expect(await screen.findByText(/Aqui quedan los cursos/)).toBeInTheDocument();

    fireEvent.click(byTourID("nav-enrolled"));
    expect(await screen.findByText(/Cuando completes el 80%/)).toBeInTheDocument();

    fireEvent.click(byTourID("nav-certificates"));
    expect(await screen.findByText(/El chat de la comunidad/)).toBeInTheDocument();

    fireEvent.click(byTourID("nav-chat"));
    fireEvent.click(byTourID("nav-planes"));
    expect(onTourEnd).toHaveBeenCalled();
  });

  it("permite avanzar y volver paso a paso", async () => {
    const onTourEnd = vi.fn();
    anchor("button", "nav-catalog");
    anchor("input", "catalogo-search");
    anchor("button", "nav-enrolled");
    anchor("button", "nav-certificates");
    anchor("button", "nav-chat");
    anchor("button", "nav-planes");

    render(<Sigterm {...props({ touring: true, onTourEnd })} />);
    fireEvent.click(screen.getByText("[ siguiente > ]"));
    expect(await screen.findByText(/Busca algo/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("[ < atras ]"));
    expect(await screen.findByText(/Este es el catalogo/)).toBeInTheDocument();

    fireEvent.click(screen.getByText("[ siguiente > ]"));
    fireEvent.click(screen.getByText("[ siguiente > ]"));
    fireEvent.click(screen.getByText("[ siguiente > ]"));
    fireEvent.click(screen.getByText("[ siguiente > ]"));
    fireEvent.click(screen.getByText("[ siguiente > ]"));
    fireEvent.click(screen.getByText("[ siguiente > ]"));
    expect(onTourEnd).toHaveBeenCalled();
  });

  it("responde consultas simples sin modelo", () => {
    render(<Sigterm {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "preguntas" }));
    fireEvent.click(screen.getByRole("button", { name: /como cambio los colores/ }));
    expect(screen.getByText(/En AJUSTES eliges acento y fondo/)).toBeInTheDocument();
  });

  it("permite saltar el tour", () => {
    const onTourEnd = vi.fn();
    render(<Sigterm {...props({ touring: true, onTourEnd })} />);
    fireEvent.click(screen.getByText("[ saltar ]"));
    expect(onTourEnd).toHaveBeenCalled();
  });
});
