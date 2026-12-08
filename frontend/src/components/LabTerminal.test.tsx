import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LabSession } from "../../bindings/github.com/sigkill/sigcourse/internal/lab/models";
import * as LabAPI from "../../bindings/github.com/sigkill/sigcourse/internal/lab/service";
import { LabTerminal } from "./LabTerminal";

vi.mock("@wailsio/runtime", () => ({ Events: { On: vi.fn(() => () => undefined) } }));

vi.mock("@xterm/xterm", () => ({
  Terminal: class {
    cols = 80;
    rows = 24;
    write = vi.fn();
    onData = vi.fn(() => ({ dispose: vi.fn() }));
    loadAddon = vi.fn();
    open = vi.fn();
    dispose = vi.fn();
  },
}));

vi.mock("@xterm/addon-fit", () => ({ FitAddon: class { fit = vi.fn(); } }));

vi.mock("../../bindings/github.com/sigkill/sigcourse/internal/lab/service", () => ({
  SubmitLab: vi.fn(),
  KillLab: vi.fn(),
  LabWrite: vi.fn(),
  LabResize: vi.fn(),
}));

const SESSION: LabSession = {
  attempt_id: "a1",
  lab_id: "l1",
  title: "Lab de prueba",
  instructions: "crea flag.txt",
  workdir: "/tmp/x",
};

describe("LabTerminal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(LabAPI.KillLab).mockResolvedValue(undefined);
    vi.mocked(LabAPI.LabWrite).mockResolvedValue(undefined);
    vi.mocked(LabAPI.LabResize).mockResolvedValue(undefined);
  });

  it("muestra instrucciones y envía la evidencia", async () => {
    vi.mocked(LabAPI.SubmitLab).mockResolvedValue({ grade: 100, passed: true, feedback: "" });
    render(<LabTerminal session={SESSION} onClose={vi.fn()} />);
    expect(screen.getByText("crea flag.txt")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "enviar evidencia" }));
    await waitFor(() => { expect(LabAPI.SubmitLab).toHaveBeenCalled(); });
    await screen.findByText(/100\/100/);
    expect(screen.getByText(/aprobado/)).toBeInTheDocument();
  });

  it("muestra el error del grade y permite reintentar", async () => {
    vi.mocked(LabAPI.SubmitLab).mockRejectedValue(new Error("falta flag.txt"));
    render(<LabTerminal session={SESSION} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "enviar evidencia" }));
    await screen.findByText(/falta flag.txt/);
  });

  it("cierra el sandbox", async () => {
    const onClose = vi.fn();
    render(<LabTerminal session={SESSION} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "cerrar lab" }));
    await waitFor(() => { expect(LabAPI.KillLab).toHaveBeenCalled(); });
    expect(onClose).toHaveBeenCalled();
  });
});
