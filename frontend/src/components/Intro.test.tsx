import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Intro } from "./Intro";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Intro", () => {
  it("se cierra sola", () => {
    const onDone = vi.fn();
    render(<Intro apodo="sigkill" onDone={onDone} />);
    expect(screen.getByText(/bienvenido/)).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(3800); });
    expect(onDone).toHaveBeenCalled();
  });

  it("se puede saltar con click", () => {
    const onDone = vi.fn();
    render(<Intro apodo="sigkill" onDone={onDone} />);
    fireEvent.click(screen.getByText(/click para saltar/));
    expect(onDone).toHaveBeenCalled();
  });
});
