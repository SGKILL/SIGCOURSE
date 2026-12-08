import { useCallback, useEffect, useState } from "react";
import type { Announcement } from "../../bindings/github.com/sigkill/sigcourse/internal/community/models";
import * as CommunityAPI from "../../bindings/github.com/sigkill/sigcourse/internal/community/service";
import { useLocale } from "../lib/locale";
import { Button, Empty, Panel } from "./ui";

const KINDS = ["hackathon", "evento", "noticia", "comunidad"] as const;
type Kind = (typeof KINDS)[number];

const KIND_LABEL: Record<Kind, { es: string; en: string }> = {
  hackathon: { es: "hackathon", en: "hackathon" },
  evento: { es: "evento", en: "event" },
  noticia: { es: "noticia", en: "news" },
  comunidad: { es: "comunidad", en: "community" },
};

function fmtDate(raw: string, locale: string): string {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(locale === "en" ? "en-US" : "es-AR", { year: "numeric", month: "short", day: "2-digit" });
}

export function Anuncios() {
  const { t, locale } = useLocale();
  const [items, setItems] = useState<Announcement[]>([]);
  const [role, setRole] = useState("user");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>("noticia");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [link, setLink] = useState("");

  const load = useCallback(async () => {
    setError(null);
    try {
      const list = await CommunityAPI.ListAnnouncements();
      setItems(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    void CommunityAPI.MyRole()
      .then((r) => { setRole(r); })
      .catch(() => undefined);
  }, [load]);

  const admin = role === "admin";

  async function publish() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await CommunityAPI.CreateAnnouncement(title, body, kind, link);
      setNotice(`${t("anuncio publicado:", "announcement posted:")} ${created?.title ?? title}`);
      setTitle("");
      setBody("");
      setLink("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setConfirmDelete(null);
    try {
      await CommunityAPI.DeleteAnnouncement(id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="space-y-4">
      {error ? <p className="text-danger text-xs">error: {error}</p> : null}
      {notice ? <p className="text-primary text-xs">{notice}</p> : null}

      {admin ? (
        <Panel title={t("PUBLICAR ANUNCIO", "POST ANNOUNCEMENT")} className="neon">
          <div className="flex flex-wrap gap-2 mb-3">
            {KINDS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => { setKind(k); }}
                className={`border px-2 py-1 text-[11px] ${
                  kind === k ? "border-primary text-primary bg-primary/5" : "border-dim/50 text-dim hover:text-text"
                }`}
              >
                {kind === k ? "▸ " : ""}{KIND_LABEL[k][locale === "en" ? "en" : "es"]}
              </button>
            ))}
          </div>
          <div className="space-y-2">
            <input
              value={title}
              onChange={(e) => { setTitle(e.target.value); }}
              placeholder={t("título", "title")}
              maxLength={120}
              className="w-full bg-black border border-dim/70 px-2 py-1.5 text-xs text-text outline-none focus:border-primary placeholder:text-dim/60"
            />
            <textarea
              value={body}
              onChange={(e) => { setBody(e.target.value); }}
              placeholder={t("contenido del anuncio...", "announcement body...")}
              maxLength={4000}
              rows={4}
              className="w-full bg-black border border-dim/70 px-2 py-1.5 text-xs text-text outline-none focus:border-primary placeholder:text-dim/60"
            />
            <input
              value={link}
              onChange={(e) => { setLink(e.target.value); }}
              placeholder={t("enlace opcional (https://...)", "optional link (https://...)")}
              maxLength={300}
              className="w-full bg-black border border-dim/70 px-2 py-1.5 text-xs text-text outline-none focus:border-primary placeholder:text-dim/60"
            />
            <Button variant="primary" disabled={busy || title.trim().length < 3 || body.trim().length < 3} onClick={() => { void publish(); }}>
              {busy ? t("publicando...", "posting...") : t("publicar", "post")}
            </Button>
          </div>
        </Panel>
      ) : null}

      {loading ? (
        <p className="text-dim text-xs animate-pulse">{t("cargando anuncios...", "loading announcements...")}</p>
      ) : items.length === 0 ? (
        <Panel title={t("ANUNCIOS", "ANNOUNCEMENTS")}>
          <Empty>{t("todavía no hay anuncios.", "no announcements yet.")}</Empty>
        </Panel>
      ) : (
        items.map((a) => {
          const k = (KINDS.includes(a.kind as Kind) ? a.kind : "noticia") as Kind;
          return (
            <Panel key={a.id} title={`${KIND_LABEL[k][locale === "en" ? "en" : "es"].toUpperCase()} · ${fmtDate(a.created_at, locale)}`}>
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-primary text-sm">{a.title}</p>
                  <p className="text-dim text-[10px] mt-0.5">por {a.author_apodo || "equipo"}</p>
                  <p className="text-text text-xs mt-2 whitespace-pre-wrap break-words">{a.body}</p>
                  {a.url ? (
                    <p className="mt-2 text-[11px] text-primary break-all select-all">{a.url}</p>
                  ) : null}
                </div>
                {admin ? (
                  confirmDelete === a.id ? (
                    <span className="shrink-0 text-[10px]">
                      <span className="text-danger mr-1">{t("borrar?", "delete?")}</span>
                      <button type="button" className="text-danger hover:underline" onClick={() => { void remove(a.id); }}>{t("si", "yes")}</button>
                      <button type="button" className="text-dim hover:text-text ml-1" onClick={() => { setConfirmDelete(null); }}>{t("no", "no")}</button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="shrink-0 text-dim hover:text-danger text-[10px]"
                      onClick={() => { setConfirmDelete(a.id); }}
                    >
                      [x]
                    </button>
                  )
                ) : null}
              </div>
            </Panel>
          );
        })
      )}

      <p className="text-dim/60 text-[10px]">
        {t("los anuncios los publica el equipo desde la cuenta admin.", "announcements are posted by the team from the admin account.")}
      </p>
    </div>
  );
}
