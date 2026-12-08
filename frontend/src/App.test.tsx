import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("../bindings/github.com/sigkill/sigcourse/internal/auth/service", () => ({
  AcceptTerms: vi.fn(),
  AccessToken: vi.fn(),
  ChallengeAndVerify: vi.fn(),
  ClearSession: vi.fn(),
  CurrentSession: vi.fn(),
  EnrollTOTP: vi.fn(),
  LatestTerms: vi.fn(),
  Login: vi.fn(),
  Logout: vi.fn(),
  Register: vi.fn(),
  ResolveApodo: vi.fn(),
  RestoreSession: vi.fn(),
  VerifyEnrollTOTP: vi.fn(),
  VerifyTOTP: vi.fn(),
}));

vi.mock("../bindings/github.com/sigkill/sigcourse/internal/catalog/service", () => ({
  ListCourses: vi.fn(() => Promise.resolve([])),
  ListEnrollments: vi.fn(() => Promise.resolve([])),
  GetCourse: vi.fn(),
  Enroll: vi.fn(),
}));

import { App } from "./App";

describe("App", () => {
  it("renders the terminal login boot", () => {
    render(<App />);
    expect(screen.getByText(/SIGKILL :: SIGCOURSE/i)).toBeInTheDocument();
    expect(screen.getByText(/Escribe login si ya tienes cuenta/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/escribe un comando/i)).toBeInTheDocument();
  });

  it("bloquea click derecho y atajos de devtools", () => {
    render(<App />);
    expect(fireEvent.contextMenu(document.body)).toBe(false);
    expect(fireEvent.keyDown(document, { key: "F12" })).toBe(false);
    expect(fireEvent.keyDown(document, { key: "u", ctrlKey: true })).toBe(false);
    expect(fireEvent.keyDown(document, { key: "c", ctrlKey: true })).toBe(true);
  });
});
