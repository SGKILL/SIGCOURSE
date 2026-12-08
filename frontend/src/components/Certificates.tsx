import { useCallback, useEffect, useState } from "react";
import type { Session } from "../../bindings/github.com/sigkill/sigcourse/internal/auth/models";
import type { Enrollment } from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/models";
import * as CatalogAPI from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/service";
import type { CertificateRow } from "../../bindings/github.com/sigkill/sigcourse/internal/certs/models";
import * as CertsAPI from "../../bindings/github.com/sigkill/sigcourse/internal/certs/service";
import { useLocale } from "../lib/locale";
import { Button, Empty, Panel } from "./ui";

function fmtDate(raw: string, locale: "es" | "en"): string {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString(locale === "en" ? "en-US" : "es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function Certificates({ session }: { session: Session }) {
  const [certs, setCerts] = useState<CertificateRow[]>([]);
  const [courses, setCourses] = useState<Enrollment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const { t, locale } = useLocale();
  const apodo = session.user.user_metadata.apodo.length > 0
    ? session.user.user_metadata.apodo
    : session.user.email.split("@")[0] ?? "";

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [list, enrollments] = await Promise.all([CertsAPI.ListCertificates(), CatalogAPI.ListEnrollments()]);
      setCerts(Array.isArray(list) ? list : []);
      setCourses((Array.isArray(enrollments) ? enrollments : []).filter((e) => e.status !== "dropped"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function issue(courseID: string) {
    if (busy) return;
    setBusy(courseID);
    setError(null);
    setNotice(null);
    try {
      const cert = await CertsAPI.IssueCertificate(courseID);
      if (cert) {
        setNotice(`${t("certificado", "certificate")} ${cert.serial} ${cert.already ? t("recuperado", "recovered") : t("emitido", "issued")}.`);
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function exportPDF(serial: string) {
    if (busy) return;
    setBusy(serial);
    setError(null);
    setNotice(null);
    try {
      const path = await CertsAPI.ExportCertificatePDF(serial, apodo);
      setNotice(`${t("PDF guardado en", "PDF saved to")} ${path}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <Panel title={`${t("CERTIFICADOS", "CERTIFICATES")} :: ${String(certs.length).padStart(2, "0")}`}>
        {error ? <p className="text-danger text-xs">error: {error}</p> : null}
        {notice ? <p className="text-primary text-xs">{notice}</p> : null}
        {loading ? <p className="text-dim text-xs animate-pulse">{t("cargando certificados...", "loading certificates...")}</p> : null}
        {!loading && certs.length === 0 ? (
          <Empty>{t("todavía no tienes certificados. completa al menos el 80% de un curso y emite uno abajo.", "no certificates yet. complete at least 80% of a course and issue one below.")}</Empty>
        ) : (
          <div className="divide-y divide-dim/20">
            {certs.map((c) => (
              <div key={c.serial} className="flex items-center gap-3 py-2.5 text-xs px-1">
                <span className="text-primary">◆</span>
                <div className="flex-1 min-w-0">
                  <p className="text-text truncate">{c.course.title}</p>
                  <p className="text-[10px] text-dim/80">
                    {c.serial} · {fmtDate(c.issued_at, locale)} · hash {c.hash.slice(0, 12)}...
                  </p>
                </div>
                <Button variant="primary" disabled={busy !== null} onClick={() => { void exportPDF(c.serial); }}>
                  {busy === c.serial ? t("generando...", "generating...") : t("exportar PDF", "export PDF")}
                </Button>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Panel title={t("EMITIR CERTIFICADO", "ISSUE CERTIFICATE")}>
        {courses.length === 0 ? (
          <Empty>{t("inscribite en un curso para poder emitir su certificado.", "enroll in a course to issue its certificate.")}</Empty>
        ) : (
          <div className="divide-y divide-dim/20">
            {courses.map((e) => (
              <div key={e.id} className="flex items-center gap-3 py-2 text-xs px-1">
                <span className="text-dim flex-1 truncate">{e.course.title}</span>
                <Button disabled={busy !== null} onClick={() => { void issue(e.course.id); }}>
                  {busy === e.course.id ? t("emitiendo...", "issuing...") : t("emitir", "issue")}
                </Button>
              </div>
            ))}
          </div>
        )}
        <p className="text-dim/60 text-[10px] mt-2">
          {t("se requiere 80% de las lecciones completadas. el PDF se guarda en tu carpeta personal.", "requires 80% of lessons completed. the PDF is saved to your home folder.")}
        </p>
      </Panel>
    </div>
  );
}
