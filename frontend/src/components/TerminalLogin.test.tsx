import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as Auth from "../../bindings/github.com/sigkill/sigcourse/internal/auth/service";
import { TerminalLogin } from "./TerminalLogin";

vi.mock("../../bindings/github.com/sigkill/sigcourse/internal/auth/service", () => ({
  AcceptTerms: vi.fn(),
  ClearSession: vi.fn(),
  HasAcceptedTerms: vi.fn(),
  LatestTerms: vi.fn(),
  Register: vi.fn(),
  ResolveApodo: vi.fn(),
}));

async function send(text: string, placeholder: RegExp) {
  const input = await screen.findByPlaceholderText(placeholder);
  fireEvent.change(input, { target: { value: text } });
  const form = input.closest("form");
  if (!form) throw new Error("input sin form");
  fireEvent.submit(form);
}

describe("TerminalLogin registro", () => {
  it("pide intereses después del email y los pasa a Register", async () => {
    vi.mocked(Auth.ResolveApodo).mockResolvedValue("");
    vi.mocked(Auth.Register).mockResolvedValue(null);

    render(<TerminalLogin onAuthenticated={vi.fn()} />);

    await send("register", /escribe un comando/i);
    await send("Ana", /nombre/i);
    await send("Gomez", /apellido/i);
    await send("AR", /codigo ISO/i);
    await send("es", /ES o EN/i);
    await send("anita", /minusculas/i);
    await send("ana@example.com", /tu@email/i);

    await screen.findByText(/Tus intereses arman tu ruta de estudio/i);
    await screen.findByText(/01\. Equipo Azul/i);

    await send("1,3", /ej: 1,3,5/i);
    await send("Password123!", /minimo 10 caracteres/i);
    await send("Password123!", /repite la contraseña/i);

    await waitFor(() => {
      expect(Auth.Register).toHaveBeenCalledWith(
        "Ana",
        "Gomez",
        "AR",
        "anita",
        "ana@example.com",
        "ES",
        ["Blue Team", "Forensics"],
        "Password123!",
      );
    });
  });
});
