import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BackgroundFX } from "./BackgroundFX";

describe("BackgroundFX", () => {
  it("no renderiza nada apagado", () => {
    const { container } = render(<BackgroundFX effect="off" />);
    expect(container.firstElementChild).toBeNull();
  });

  it("renderiza canvas para matrix, estrellas, circuito y brasas", () => {
    for (const effect of ["matrix", "stars", "circuit", "embers"] as const) {
      const { container, unmount } = render(<BackgroundFX effect={effect} />);
      expect(container.querySelector("canvas")).not.toBeNull();
      unmount();
    }
  });

  it("renderiza la grilla 3d y el pulso", () => {
    const grid = render(<BackgroundFX effect="grid" />);
    expect(grid.container.querySelector(".fx-grid")).not.toBeNull();
    grid.unmount();
    const pulse = render(<BackgroundFX effect="pulse" />);
    expect(pulse.container.querySelector(".fx-pulse")).not.toBeNull();
  });

  it("renderiza scanlines crt y aurora", () => {
    const crt = render(<BackgroundFX effect="crt" />);
    expect(crt.container.querySelector(".fx-crt")).not.toBeNull();
    expect(crt.container.querySelector(".fx-crt-scan")).not.toBeNull();
    crt.unmount();
    const aurora = render(<BackgroundFX effect="aurora" />);
    expect(aurora.container.querySelector(".fx-aurora")).not.toBeNull();
    expect(aurora.container.querySelectorAll(".fx-aurora-blob")).toHaveLength(3);
  });
});
