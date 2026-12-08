import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import * as Auth from "../../bindings/github.com/sigkill/sigcourse/internal/auth/service";
import * as CatalogAPI from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/service";
import * as CommunityAPI from "../../bindings/github.com/sigkill/sigcourse/internal/community/service";
import * as MetricsAPI from "../../bindings/github.com/sigkill/sigcourse/internal/metrics/service";
import * as PlansAPI from "../../bindings/github.com/sigkill/sigcourse/internal/plans/service";
import type { Session } from "../../bindings/github.com/sigkill/sigcourse/internal/auth/models";
import type { Mention } from "../../bindings/github.com/sigkill/sigcourse/internal/community/models";
import { Anuncios } from "./Anuncios";
import { BackgroundFX } from "./BackgroundFX";
import { Catalog } from "./Catalog";
import { Chat } from "./Chat";
import { Certificates } from "./Certificates";
import { CourseDetail } from "./CourseDetail";
import { Dashboard } from "./Dashboard";
import { Enrolled } from "./Enrolled";
import { Intro } from "./Intro";
import { ModerationGate } from "./ModerationGate";
import { Planes } from "./Planes";
import { Settings } from "./Settings";
import { isActive } from "../lib/activity";
import { storedFX } from "../lib/fx";
import { unseenMentions } from "../lib/mentions";
import { radioEnabled, startAmbient, stopRadio, storedGenre } from "../lib/radio";
import { playMention } from "../lib/sound";
import { applyColors, DEFAULT_BG, DEFAULT_PRIMARY, isFreeTheme, storedColors } from "../lib/theme";
import { useLocale } from "../lib/locale";
import { Sigterm } from "./Sigterm";
import { UpdateBanner } from "./UpdateBanner";

type View = "dashboard" | "catalog" | "enrolled" | "certificates" | "chat" | "anuncios" | "planes" | "settings";

function navItems(t: (es: string, en: string) => string): { id: View; label: string; icon: string }[] {
  return [
    { id: "dashboard", label: "dashboard", icon: "■" },
    { id: "catalog", label: t("catalogo", "catalog"), icon: "≡" },
    { id: "enrolled", label: t("mis cursos", "my courses"), icon: "▶" },
    { id: "certificates", label: t("certificados", "certificates"), icon: "◆" },
    { id: "chat", label: "chat", icon: "#" },
    { id: "anuncios", label: t("anuncios", "announcements"), icon: "!" },
    { id: "planes", label: t("planes", "plans"), icon: "$" },
    { id: "settings", label: t("ajustes", "settings"), icon: "⚙" },
  ];
}

export function Workspace({
  session,
  onLogout,
  onSessionChange,
}: {
  session: Session;
  onLogout: () => void;
  onSessionChange: (s: Session) => void;
}) {
  const [view, setView] = useState<View>("dashboard");
  const [courseID, setCourseID] = useState<string | null>(null);
  const [enrolledCount, setEnrolledCount] = useState<number | null>(null);
  const [touring, setTouring] = useState(false);
  const [intro, setIntro] = useState(true);
  const [radioOn, setRadioOn] = useState(() => radioEnabled());
  const [analyticsConsent, setAnalyticsConsent] = useState<boolean | null>(null);
  const [clock, setClock] = useState(() => new Date().toLocaleTimeString("es-AR", { hour12: false }));
  // null = todavía no se sabe; evita borrar la personalización PRO antes de tiempo.
  const [paid, setPaid] = useState<boolean | null>(null);
  const [mentions, setMentions] = useState<Mention[]>([]);
  const [mentionToast, setMentionToast] = useState<Mention | null>(null);
  const [showMentions, setShowMentions] = useState(false);
  const [chatChannel, setChatChannel] = useState<string | null>(null);
  const seenMentions = useRef<Set<string>>(new Set());
  const firstMentions = useRef(true);
  const reduced = useReducedMotion();
  const { t, setLocale } = useLocale();
  const NAV = navItems(t);

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(new Date().toLocaleTimeString("es-AR", { hour12: false }));
    }, 1000);
    return () => { window.clearInterval(id); };
  }, []);

  const refreshEnrolledCount = useCallback(async () => {
    try {
      const items = await CatalogAPI.ListEnrollments();
      setEnrolledCount(Array.isArray(items) ? items.filter((e) => e.status !== "dropped").length : 0);
    } catch {
      setEnrolledCount(null);
    }
  }, []);

  useEffect(() => {
    void refreshEnrolledCount();
  }, [refreshEnrolledCount]);

  // la interfaz sigue el idioma elegido en el registro/perfil
  useEffect(() => {
    setLocale(session.user.user_metadata.idioma === "EN" ? "en" : "es");
  }, [session.user.user_metadata.idioma, setLocale]);

  // plan activo: habilita efectos y personalización PRO
  useEffect(() => {
    let alive = true;
    void PlansAPI.MyPlan()
      .then((plan) => { if (alive && plan) setPaid(plan.slug !== "free"); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

  // sin plan pago solo quedan los temas gratuitos; el resto vuelve al default
  useEffect(() => {
    if (paid !== false) return;
    const colors = storedColors();
    if (!isFreeTheme(colors.primary, colors.bg)) {
      applyColors({ primary: DEFAULT_PRIMARY, bg: DEFAULT_BG });
    }
  }, [paid]);

  // ambiente del curso: la radio entra con un fade lento a volumen bajo
  useEffect(() => {
    startAmbient(45000, true);
    setRadioOn(radioEnabled());
  }, []);

  useEffect(() => {
    let alive = true;
    void MetricsAPI.GetConsent("analytics")
      .then((granted) => { if (alive) setAnalyticsConsent(granted); })
      .catch(() => { if (alive) setAnalyticsConsent(false); });
    return () => { alive = false; };
  }, []);

  // heartbeat cada 60s solo con consentimiento y actividad reciente
  useEffect(() => {
    if (analyticsConsent !== true) return;
    let lastActivity = Date.now();
    const mark = () => { lastActivity = Date.now(); };
    window.addEventListener("pointerdown", mark);
    window.addEventListener("keydown", mark);
    const id = window.setInterval(() => {
      if (!isActive(lastActivity, Date.now())) return;
      void MetricsAPI.Heartbeat().catch(() => undefined);
    }, 60000);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("pointerdown", mark);
      window.removeEventListener("keydown", mark);
    };
  }, [analyticsConsent]);

  useEffect(() => {
    try {
      if (localStorage.getItem("sigcourse.tour.seen") !== "1") setTouring(true);
    } catch {
      // sin persistencia: no auto-tour
    }
  }, []);

  async function pollMentions() {
    try {
      const list = await CommunityAPI.ListMentions(20);
      const items = Array.isArray(list) ? list : [];
      setMentions(items);
      const fresh = unseenMentions(seenMentions.current, items);
      for (const m of items) seenMentions.current.add(m.id);
      if (firstMentions.current) {
        firstMentions.current = false;
        return;
      }
      if (fresh.length > 0) {
        playMention();
        setMentionToast(fresh[0] ?? null);
      }
    } catch {
      // sin conexión: se reintenta en el próximo ciclo
    }
  }

  useEffect(() => {
    void pollMentions();
    const id = window.setInterval(() => { void pollMentions(); }, 15000);
    return () => { window.clearInterval(id); };
  }, []);

  useEffect(() => {
    if (!mentionToast) return;
    const id = window.setTimeout(() => { setMentionToast(null); }, 8000);
    return () => { window.clearTimeout(id); };
  }, [mentionToast]);

  async function openMention(m: Mention) {
    setMentionToast(null);
    setShowMentions(false);
    setCourseID(null);
    setChatChannel(m.channel_id);
    setView("chat");
    try {
      await CommunityAPI.MarkMentionsRead([m.id]);
    } catch {
      // la marca se reintenta en el próximo poll
    }
    setMentions((prev) => prev.map((x) => (x.id === m.id ? { ...x, read_at: new Date().toISOString() } : x)));
  }

  function endTour() {
    setTouring(false);
    try {
      localStorage.setItem("sigcourse.tour.seen", "1");
    } catch {
      // persistencia best-effort
    }
  }

  const fallback = session.user.email.split("@")[0] ?? "operador";
  const apodo = session.user.user_metadata.apodo.length > 0 ? session.user.user_metadata.apodo : fallback;
  const unreadMentions = mentions.filter((m) => !m.read_at).length;

  async function logout() {
    try {
      await Auth.Logout();
    } catch {
      // la sesion local se limpia igual
    }
    onLogout();
  }

  function go(v: View) {
    setCourseID(null);
    setChatChannel(null);
    setView(v);
    if (v === "enrolled" || v === "dashboard") void refreshEnrolledCount();
  }

  const content = courseID ? (
    <CourseDetail
      courseID={courseID}
      onBack={() => { setCourseID(null); }}
      onEnrolled={() => { void refreshEnrolledCount(); }}
    />
  ) : view === "dashboard" ? (
    <Dashboard
      session={session}
      enrolledCount={enrolledCount}
      onNavigate={go}
      onOpenCourse={(id) => { setCourseID(id); }}
      onEnrolled={() => { void refreshEnrolledCount(); }}
    />
  ) : view === "catalog" ? (
    <Catalog
      onOpenCourse={(c) => { setCourseID(c.id); }}
      onGoEnrolled={() => { go("enrolled"); }}
      onEnrolled={() => { void refreshEnrolledCount(); }}
    />
  ) : view === "enrolled" ? (
    <Enrolled
      onOpenCourse={(id) => { setCourseID(id); }}
      onGoCatalog={() => { go("catalog"); }}
      onChanged={() => { void refreshEnrolledCount(); }}
    />
  ) : view === "certificates" ? (
    <Certificates session={session} />
  ) : view === "chat" ? (
    <Chat
      session={session}
      focusChannelID={chatChannel}
      onFocusChannelDone={() => { setChatChannel(null); }}
    />
  ) : view === "anuncios" ? (
    <Anuncios />
  ) : view === "planes" ? (
    <Planes session={session} />
  ) : (
    <Settings
      session={session}
      onLogout={() => { void logout(); }}
      onSessionChange={onSessionChange}
      onStartTour={() => { setTouring(true); }}
      analyticsConsent={analyticsConsent}
      onConsentChange={(granted) => { setAnalyticsConsent(granted); }}
    />
  );

  return (
    <div className="relative isolate h-full flex flex-col bg-bg text-text font-mono">
      <BackgroundFX effect={paid === false ? "off" : storedFX()} />
      <header className="relative z-10 border-b border-dim/60 px-3 py-1.5 flex items-center gap-4 text-[11px]">
        <span className="text-primary term-glow">SIGCOURSE</span>
        <UpdateBanner />
        <span className="text-dim/60 hidden md:inline">{t("terminal de entrenamiento", "training terminal")}</span>
        <button
          type="button"
          className="ml-auto text-dim hover:text-primary text-[10px]"
          onClick={() => {
            if (radioOn) {
              stopRadio();
              setRadioOn(false);
            } else {
              startAmbient(2000, true);
              setRadioOn(true);
            }
          }}
          title="ambiente del curso"
        >
          {radioOn ? "♪" : "×"} {storedGenre()}
        </button>
        <div className="relative">
          <button
            type="button"
            className="text-dim hover:text-primary text-[10px]"
            title={t("menciones", "mentions")}
            onClick={() => { setShowMentions((v) => !v); }}
          >
            [@]{unreadMentions > 0 ? <span className="ml-1 border border-primary/60 px-1 text-primary">{unreadMentions}</span> : null}
          </button>
          {showMentions ? (
            <div className="absolute right-0 top-full z-30 mt-2 max-h-80 w-80 overflow-y-auto border border-dim/60 bg-bg/95 p-2 text-[11px] shadow-lg">
              <p className="text-primary mb-2">{t("MENCIONES", "MENTIONS")}</p>
              {mentions.length === 0 ? (
                <p className="text-dim">{t("sin menciones todavía.", "no mentions yet.")}</p>
              ) : null}
              {mentions.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => { void openMention(m); }}
                  className={`block w-full border-b border-dim/20 px-1 py-1.5 text-left hover:bg-primary/5 ${m.read_at ? "text-dim/60" : "text-text"}`}
                >
                  <span className="text-primary"># {m.channel_name}</span>
                  <span className="text-dim"> · {m.author_apodo}</span>
                  <span className="block truncate text-[10px] text-dim">{m.body}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <span className="text-name">{apodo}</span>
        <span className="text-primary">{clock}</span>
      </header>

      <div className="relative z-10 flex-1 flex min-h-0">
        <nav className="w-40 shrink-0 border-r border-dim/60 py-2">
          {NAV.map((n) => (
            <button
              key={n.id}
              className={`w-full text-left px-3 py-2 text-[11px] flex items-center gap-2 border-l-2 transition-colors ${
                view === n.id && courseID === null
                  ? "border-primary text-primary bg-primary/5"
                  : "border-transparent text-dim hover:text-text"
              }`}
              data-tour-id={`nav-${n.id}`}
              onClick={() => { go(n.id); }}
            >
              <span>{n.icon}</span>
              <span className="flex-1">{n.label}</span>
              {n.id === "enrolled" && enrolledCount !== null && enrolledCount > 0 ? (
                <span className="text-[10px] border border-primary/50 px-1 text-primary">{enrolledCount}</span>
              ) : null}
              {n.id === "chat" && unreadMentions > 0 ? (
                <span className="text-[10px] border border-primary/50 px-1 text-primary">@{unreadMentions}</span>
              ) : null}
            </button>
          ))}
          <div className="mt-4 px-3 text-[10px] text-dim/60 leading-relaxed">
            <p>{t("estado:", "status:")}</p>
            <p className="text-primary">online</p>
          </div>
        </nav>

        <main className="flex-1 min-h-0 overflow-y-auto p-4">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={courseID ?? view}
              initial={reduced ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: reduced ? 0 : 0.14 }}
            >
              {content}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <footer className="relative z-10 border-t border-dim/60 px-3 py-1 text-[10px] text-dim flex justify-between">
        <span>└─[ SIGKILL / secure shell ]</span>
      </footer>

      {mentionToast ? (
        <div className="fixed top-12 right-4 z-40 w-80 border border-primary/70 bg-bg/95 p-3 text-[11px]">
          <p className="text-primary">@ {t("te mencionaron en", "you were mentioned in")} # {mentionToast.channel_name}</p>
          <p className="mt-1 text-dim">
            {mentionToast.author_apodo}: <span className="text-text">{mentionToast.body.slice(0, 140)}</span>
          </p>
          <div className="mt-2 flex gap-3">
            <button type="button" className="text-primary hover:underline" onClick={() => { void openMention(mentionToast); }}>
              {t("ir al canal", "go to channel")}
            </button>
            <button type="button" className="text-dim hover:text-text" onClick={() => { setMentionToast(null); }}>
              {t("cerrar", "close")}
            </button>
          </div>
        </div>
      ) : null}

      {intro ? <Intro apodo={apodo} onDone={() => { setIntro(false); }} /> : null}

      <ModerationGate onLogout={() => { void logout(); }} />

      <Sigterm
        view={courseID ? "course" : view}
        touring={touring}
        onStartTour={() => { setTouring(true); }}
        onTourEnd={endTour}
      />
    </div>
  );
}
