import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "../../bindings/github.com/sigkill/sigcourse/internal/auth/models";
import type { Channel, Message } from "../../bindings/github.com/sigkill/sigcourse/internal/community/models";
import * as CommunityAPI from "../../bindings/github.com/sigkill/sigcourse/internal/community/service";
import * as PlansAPI from "../../bindings/github.com/sigkill/sigcourse/internal/plans/service";
import { avatarFor } from "../lib/avatar";
import { useLocale } from "../lib/locale";
import { categoryLabel } from "../lib/labels";
import { mentionSegments } from "../lib/mentions";
import { Leaderboard } from "./Leaderboard";
import { Empty } from "./ui";

const PLAN_RANK: Record<string, number> = { free: 0, pro: 1, elite: 2, tutoria: 3 };

function fmtTime(raw: string): string {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
}

function Box({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`border border-dim/60 bg-panel/40 term-panel flex flex-col min-h-0 ${className}`}>
      <div className="border-b border-dim/60 px-3 py-1.5 text-primary text-xs tracking-wide shrink-0">
        ┌─[ {title} ]─┐
      </div>
      {children}
    </div>
  );
}

export function Chat({
  session,
  focusChannelID,
  onFocusChannelDone,
}: {
  session: Session;
  focusChannelID?: string | null;
  onFocusChannelDone?: () => void;
}) {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [myPlan, setMyPlan] = useState("free");
  const [myRole, setMyRole] = useState("user");
  const [commandMsg, setCommandMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const { t, locale } = useLocale();
  const endRef = useRef<HTMLDivElement>(null);
  const staff = myRole === "mod" || myRole === "admin";

  useEffect(() => {
    void PlansAPI.MyPlan()
      .then((p) => { if (p) setMyPlan(p.slug); })
      .catch(() => undefined);
    void CommunityAPI.MyRole()
      .then((role) => { setMyRole(role); })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!focusChannelID) return;
    setActive(focusChannelID);
    onFocusChannelDone?.();
  }, [focusChannelID, onFocusChannelDone]);

  useEffect(() => {
    let alive = true;
    void CommunityAPI.ListChannels()
      .then((list) => {
        if (!alive) return;
        const chs = Array.isArray(list) ? list : [];
        setChannels(chs);
        setActive((current) => current ?? chs[0]?.id ?? null);
      })
      .catch((e: unknown) => {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const loadMessages = useCallback(async (channelID: string) => {
    try {
      const list = await CommunityAPI.ListMessages(channelID, 50);
      setMessages(Array.isArray(list) ? list : []);
    } catch {
      // el polling no debe romper la UI
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void loadMessages(active);
    const id = window.setInterval(() => { void loadMessages(active); }, 5000);
    return () => { window.clearInterval(id); };
  }, [active, loadMessages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  function channelName(c: Channel): string {
    if (c.category) return categoryLabel(c.category, locale);
    if (c.slug === "pro") return "pro";
    return c.name;
  }

  function locked(c: Channel): boolean {
    if (!c.min_plan) return false;
    return (PLAN_RANK[myPlan] ?? 0) < (PLAN_RANK[c.min_plan] ?? 0);
  }

  async function remove(messageID: string) {
    setConfirmDelete(null);
    try {
      await CommunityAPI.DeleteMessage(messageID);
      if (active) await loadMessages(active);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function runCommand(text: string) {
    const [rawCmd = "", ...rest] = text.slice(1).split(/\s+/);
    const cmd = rawCmd.toLowerCase();
    const arg = rest.join(" ").trim();
    switch (cmd) {
      case "help":
      case "ayuda":
        setCommandMsg(
          [
            "/help               esta ayuda",
            "/rol                tu rol (user / mod / admin)",
            staff ? "/del <id|last>      borra un mensaje del canal" : "",
            staff ? "/clear confirmar    vacía el canal actual" : "/clear              limpia la vista local",
            staff ? "/mute <apodo> [min] [motivo]" : "",
            staff ? "/kick <apodo> [motivo]" : "",
            myRole === "admin" ? "/ban <apodo> [min] [motivo]  (0 = permanente)" : "",
            staff ? "/aviso [info|alerta|mantenimiento] <mensaje>" : "",
            myRole === "admin" ? "/anuncio <tipo> | <titulo> | <cuerpo>" : "",
            "tipos de anuncio: hackathon, evento, noticia, comunidad",
          ].filter(Boolean).join("\n"),
        );
        return;
      case "rol":
      case "role":
        setCommandMsg(`rol: ${myRole}`);
        return;
      case "del":
      case "borrar": {
        if (!staff) {
          setCommandMsg(t("solo moderadores o admin pueden borrar mensajes ajenos.", "only mods or admins can delete other messages."));
          return;
        }
        if (!arg) {
          setCommandMsg(t("uso: /del <id|last>", "usage: /del <id|last>"));
          return;
        }
        const target = arg === "last"
          ? messages[messages.length - 1]
          : messages.find((m) => m.id.startsWith(arg) || m.id.replace(/-/g, "").startsWith(arg));
        if (!target) {
          setCommandMsg(t("no encontré ese mensaje en el canal.", "message not found in this channel."));
          return;
        }
        try {
          await CommunityAPI.DeleteMessage(target.id);
          if (active) await loadMessages(active);
          setCommandMsg(`${t("borrado", "deleted")}: ${target.id.slice(0, 8)}`);
        } catch (e) {
          setCommandMsg(e instanceof Error ? e.message : String(e));
        }
        return;
      }
      case "anuncio":
      case "announce": {
        if (myRole !== "admin") {
          setCommandMsg(t("solo admin puede publicar anuncios.", "only admins can post announcements."));
          return;
        }
        const [kind = "", title = "", ...bodyParts] = arg.split("|").map((s) => s.trim());
        const body = bodyParts.join(" | ");
        if (!kind || !title || !body) {
          setCommandMsg(t("uso: /anuncio <tipo> | <titulo> | <cuerpo>", "usage: /anuncio <type> | <title> | <body>"));
          return;
        }
        try {
          const created = await CommunityAPI.CreateAnnouncement(title, body, kind, "");
          setCommandMsg(`${t("anuncio publicado", "announcement posted")}: ${created?.title ?? title}`);
        } catch (e) {
          setCommandMsg(e instanceof Error ? e.message : String(e));
        }
        return;
      }
      case "mute":
      case "kick":
      case "ban": {
        if (!staff) {
          setCommandMsg(t("solo moderadores o admin pueden aplicar sanciones.", "only mods or admins can apply sanctions."));
          return;
        }
        if (cmd === "ban" && myRole !== "admin") {
          setCommandMsg(t("solo admin puede banear.", "only admins can ban."));
          return;
        }
        const parts = arg.split(/\s+/).filter(Boolean);
        const target = parts.shift() ?? "";
        let minutes = 0;
        if (parts[0] && /^\d+$/.test(parts[0])) minutes = Number(parts.shift());
        const reason = parts.join(" ");
        if (!target) {
          setCommandMsg(t(`uso: /${cmd} <apodo> [minutos] [motivo]`, `usage: /${cmd} <nickname> [minutes] [reason]`));
          return;
        }
        try {
          const applied = await CommunityAPI.ModerateUser(target, cmd, minutes, reason);
          setCommandMsg(
            `${cmd} → ${applied?.kind ?? cmd}: ${target}${applied?.expires_at ? ` · ${t("hasta", "until")} ${new Date(applied.expires_at).toLocaleString()}` : ""}`,
          );
        } catch (e) {
          setCommandMsg(e instanceof Error ? e.message : String(e));
        }
        return;
      }
      case "aviso":
      case "broadcast": {
        if (!staff) {
          setCommandMsg(t("solo moderadores o admin pueden enviar avisos.", "only mods or admins can send announcements."));
          return;
        }
        let kind = "info";
        let text = arg;
        const match = /^(info|alerta|mantenimiento)\s+([\s\S]+)$/i.exec(arg);
        if (match) {
          kind = (match[1] ?? "info").toLowerCase();
          text = match[2] ?? "";
        }
        if (!text.trim()) {
          setCommandMsg(t("uso: /aviso [info|alerta|mantenimiento] <mensaje>", "usage: /aviso [info|alerta|mantenimiento] <message>"));
          return;
        }
        try {
          const sent = await CommunityAPI.SendBroadcast(text.trim(), kind);
          setCommandMsg(`${t("aviso enviado", "announcement sent")}: ${sent?.message ?? text}`);
        } catch (e) {
          setCommandMsg(e instanceof Error ? e.message : String(e));
        }
        return;
      }
      case "clear": {
        if (!staff) {
          setMessages([]);
          setCommandMsg(t("vista local limpiada; se recarga con los próximos mensajes.", "local view cleared; it reloads with the next messages."));
          return;
        }
        if (!active) return;
        if (!["confirmar", "confirm"].includes(arg.toLowerCase())) {
          setCommandMsg(t("esto vacía el canal para todos: /clear confirmar", "this clears the channel for everyone: /clear confirm"));
          return;
        }
        try {
          const n = await CommunityAPI.PurgeChannel(active);
          await loadMessages(active);
          setCommandMsg(`${t("canal vaciado", "channel cleared")} (${String(n)} ${t("mensajes", "messages")}).`);
        } catch (e) {
          setCommandMsg(e instanceof Error ? e.message : String(e));
        }
        return;
      }
      default:
        setCommandMsg(t("comando desconocido. prueba /help", "unknown command. try /help"));
    }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || !active) return;
    setInput("");
    setError(null);
    if (text.startsWith("/")) {
      await runCommand(text);
      return;
    }
    setCommandMsg(null);
    try {
      await CommunityAPI.SendMessage(active, text);
      await loadMessages(active);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const activeChannel = channels.find((c) => c.id === active);
  const activeLocked = activeChannel ? locked(activeChannel) : false;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 lg:h-[calc(100vh-180px)] lg:min-h-[480px]">
      <div className="lg:col-span-1 flex flex-col gap-4 min-h-0">
        <Box title={t("CANALES", "CHANNELS")} className="flex-1">
          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-0.5">
            {loading ? <p className="text-dim text-xs animate-pulse">{t("cargando...", "loading...")}</p> : null}
            {channels.map((c) => {
              const isLocked = locked(c);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    if (isLocked) {
                      setError(`${t("el canal", "channel")} # ${channelName(c)} ${t("requiere plan", "requires plan")} ${c.min_plan}.`);
                      return;
                    }
                    setError(null);
                    setActive(c.id);
                  }}
                  className={`block w-full text-left px-2 py-1 text-[11px] border-l ${
                    active === c.id
                      ? "border-primary text-primary bg-primary/5"
                      : isLocked
                        ? "border-dim/20 text-dim/50"
                        : "border-dim/30 text-dim hover:text-text"
                  }`}
                >
                  # {channelName(c)}{isLocked ? " [plan]" : ""}
                </button>
              );
            })}
          </div>
          <p className="border-t border-dim/30 px-3 py-1.5 text-dim/50 text-[10px] shrink-0">
            {t("los canales con [plan] requieren un plan.", "channels marked [plan] require a plan.")}
          </p>
        </Box>
        <Leaderboard />
      </div>

      <div className="lg:col-span-3 min-h-0">
        <Box title={`# ${activeChannel ? channelName(activeChannel) : "chat"}`} className="h-full">
          {error ? <p className="px-3 pt-2 text-danger text-xs">error: {error}</p> : null}
          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
            {!loading && messages.length === 0 ? <Empty>{t("todavía no hay mensajes. inicia la conversación.", "no messages yet. start the conversation.")}</Empty> : null}
            {messages.map((m) => {
              const av = avatarFor(m.author_apodo);
              const own = m.user_id === session.user.id;
              const nameClass = `${own ? "text-primary" : "text-text"} ${
                m.author_name_effect === "neon"
                  ? `name-neon name-neon-${String(Math.min(3, Math.max(1, m.author_name_glow)))}`
                  : ""
              }`;
              return (
                <div key={m.id} className="flex gap-2 items-start term-line">
                  <span
                    className="w-7 h-7 shrink-0 flex items-center justify-center border text-[10px]"
                    style={{ color: av.color, borderColor: av.color }}
                  >
                    {av.initials}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] text-dim">
                      <span className={nameClass}>{m.author_apodo || "anon"}</span>
                      {m.author_badge ? (
                        <span
                          className={`ml-1 border px-1 text-[9px] ${
                            m.author_badge === "admin"
                              ? "text-amber border-amber/60"
                              : m.author_badge === "mod"
                                ? "text-[#7ae7ff] border-[#7ae7ff]/60"
                                : "text-primary border-primary/60"
                          }`}
                        >
                          {m.author_badge}
                        </span>
                      ) : null}
                      <span className="ml-2 text-dim/60">{fmtTime(m.created_at)}</span>
                      {staff ? <span className="ml-2 text-dim/40">{m.id.slice(0, 8)}</span> : null}
                    </p>
                    <p className="text-xs text-text whitespace-pre-wrap break-words">
                      {mentionSegments(m.body).map((seg, i) =>
                        seg.mention
                          ? <span key={i} className="text-primary">{seg.text}</span>
                          : <span key={i}>{seg.text}</span>
                      )}
                    </p>
                  </div>
                  {own || staff ? (
                    <span className="shrink-0 text-[10px]">
                      {confirmDelete === m.id ? (
                        <>
                          <span className="text-danger mr-1">{t("borrar?", "delete?")}</span>
                          <button type="button" className="text-danger hover:underline" onClick={() => { void remove(m.id); }}>{t("si", "yes")}</button>
                          <button type="button" className="text-dim hover:text-text ml-1" onClick={() => { setConfirmDelete(null); }}>{t("no", "no")}</button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="text-dim hover:text-danger"
                          aria-label={t("borrar mensaje", "delete message")}
                          onClick={() => { setConfirmDelete(m.id); }}
                        >
                          [x]
                        </button>
                      )}
                    </span>
                  ) : null}
                </div>
              );
            })}
            <div ref={endRef} />
          </div>
          {commandMsg ? (
            <div className="border-t border-dim/30 px-3 py-1.5 flex items-start gap-2 text-[10px] text-dim">
              <pre className="flex-1 whitespace-pre-wrap font-mono text-primary/90">{commandMsg}</pre>
              <button type="button" className="text-dim hover:text-text" onClick={() => { setCommandMsg(null); }}>[x]</button>
            </div>
          ) : null}
          <form onSubmit={(e) => { void send(e); }} className="border-t border-dim/60 p-2 flex gap-2 shrink-0">
            <input
              value={input}
              onChange={(e) => { setInput(e.target.value); }}
              placeholder={activeLocked ? t("canal bloqueado", "channel locked") : t("escribe en el canal... (/help)", "type in the channel... (/help)")}
              disabled={!active || activeLocked}
              className="flex-1 min-w-0 bg-transparent border border-dim/40 px-2 py-1.5 text-xs outline-none focus:border-primary placeholder:text-dim/50 disabled:opacity-40"
              autoComplete="off"
              maxLength={2000}
            />
            <button
              type="submit"
              disabled={!input.trim() || !active || activeLocked}
              className="border border-primary/50 text-primary px-2 text-[11px] disabled:opacity-40"
            >
              {t("enviar", "send")}
            </button>
          </form>
        </Box>
      </div>
    </div>
  );
}
