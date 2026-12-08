import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as UpdateAPI from "../../bindings/github.com/sigkill/sigcourse/internal/update/service";
import { UpdateBanner } from "./UpdateBanner";

vi.mock("../../bindings/github.com/sigkill/sigcourse/internal/update/service", () => ({
  CurrentVersion: vi.fn(),
  Check: vi.fn(),
  CanSelfUpdate: vi.fn(),
  Available: vi.fn(),
  Apply: vi.fn(),
}));

const SEEN_KEY = "sigcourse.version.seen";

function setup(remote: { version: string; notes: string } | null, available: boolean) {
  vi.mocked(UpdateAPI.CurrentVersion).mockResolvedValue("0.2.0");
  vi.mocked(UpdateAPI.Check).mockResolvedValue(remote ? { version: remote.version, notes: remote.notes, url: "https://github.com/SGKILL/SIGCOURSE/releases" } : null);
  vi.mocked(UpdateAPI.CanSelfUpdate).mockResolvedValue(false);
  vi.mocked(UpdateAPI.Available).mockResolvedValue(available);
}

describe("UpdateBanner", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it("muestra el changelog una sola vez después de actualizar", async () => {
    setup({ version: "0.2.0", notes: "novedades de la versión" }, false);
    localStorage.setItem(SEEN_KEY, "0.1.0");
    render(<UpdateBanner />);
    expect(await screen.findByText("novedades de v0.2.0")).toBeInTheDocument();
    expect(localStorage.getItem(SEEN_KEY)).toBe("0.2.0");
  });

  it("no muestra changelog en la primera instalación", async () => {
    setup({ version: "0.2.0", notes: "novedades" }, false);
    render(<UpdateBanner />);
    await screen.findByText("v0.2.0");
    expect(screen.queryByText("novedades de v0.2.0")).toBeNull();
    expect(localStorage.getItem(SEEN_KEY)).toBe("0.2.0");
  });

  it("muestra el aviso cuando hay una versión nueva", async () => {
    setup({ version: "0.3.0", notes: "más novedades" }, true);
    render(<UpdateBanner />);
    expect(await screen.findByText("[ actualización v0.3.0 ]")).toBeInTheDocument();
  });
});
