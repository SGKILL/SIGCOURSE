import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "../../bindings/github.com/sigkill/sigcourse/internal/auth/models";
import type { CertificateRow } from "../../bindings/github.com/sigkill/sigcourse/internal/certs/models";
import * as CertsAPI from "../../bindings/github.com/sigkill/sigcourse/internal/certs/service";
import * as CatalogAPI from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/service";
import { Certificates } from "./Certificates";

vi.mock("../../bindings/github.com/sigkill/sigcourse/internal/certs/service", () => ({
  ListCertificates: vi.fn(),
  IssueCertificate: vi.fn(),
  ExportCertificatePDF: vi.fn(),
}));

vi.mock("../../bindings/github.com/sigkill/sigcourse/internal/catalog/service", () => ({
  ListEnrollments: vi.fn(),
}));

const SESSION: Session = {
  access_token: "t",
  refresh_token: "r",
  token_type: "bearer",
  expires_in: 3600,
  user: {
    id: "u1",
    email: "tester@sigcourse.local",
    user_metadata: { apodo: "tester", nombre: "T", apellido: "T", pais: "AR", idioma: "ES", intereses: [] },
  },
};

const CERT: CertificateRow = {
  serial: "SIG-ABC123",
  hash: "deadbeefdeadbeef",
  issued_at: "2026-12-06T15:00:00Z",
  course: { title: "Curso de prueba" },
};

describe("Certificates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(CertsAPI.ListCertificates).mockResolvedValue([CERT]);
    vi.mocked(CatalogAPI.ListEnrollments).mockResolvedValue([]);
    vi.mocked(CertsAPI.ExportCertificatePDF).mockResolvedValue("/home/user/Documentos/sigcourse-SIG-ABC123.pdf");
  });

  it("lista y exporta un certificado a PDF", async () => {
    render(<Certificates session={SESSION} />);
    await screen.findByText("Curso de prueba");
    fireEvent.click(screen.getByRole("button", { name: "exportar PDF" }));
    await waitFor(() => {
      expect(CertsAPI.ExportCertificatePDF).toHaveBeenCalledWith("SIG-ABC123", "tester");
    });
    await screen.findByText(/PDF guardado en/);
  });

  it("muestra el error de la RPC al emitir sin progreso", async () => {
    vi.mocked(CatalogAPI.ListEnrollments).mockResolvedValue([
      {
        id: "e1",
        status: "active",
        started_at: "2026-12-06T00:00:00Z",
        course: { id: "c1", slug: "c1", title: "Curso incompleto", category: "Malware", difficulty: "beginner", lang: "ES", description: "" },
      },
    ]);
    vi.mocked(CertsAPI.IssueCertificate).mockRejectedValue(new Error("progreso insuficiente: 3 de 338 lecciones (mínimo 80%)"));

    render(<Certificates session={SESSION} />);
    await screen.findByText("Curso incompleto");
    fireEvent.click(screen.getByRole("button", { name: "emitir" }));
    await screen.findByText(/progreso insuficiente/);
  });
});
