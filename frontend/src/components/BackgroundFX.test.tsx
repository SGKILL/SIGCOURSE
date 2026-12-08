import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BackgroundFX } from "./BackgroundFX";

describe("BackgroundFX", () => {
  it("no renderiza nada apagado", () => {
    const { container } = render(<BackgroundFX effect="off" />);
    expect(container.firstElementChild).toBeNull();
  });

  it("renderiza canvas para matrix y estrellas", () => {
    for (const effect of ["matrix", "stars"] as const) {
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
});
