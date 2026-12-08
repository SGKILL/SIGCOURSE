import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import * as Auth from "../../bindings/github.com/sigkill/sigcourse/internal/auth/service";
import * as CatalogAPI from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/service";
import * as MetricsAPI from "../../bindings/github.com/sigkill/sigcourse/internal/metrics/service";
import type { Session } from "../../bindings/github.com/sigkill/sigcourse/internal/auth/models";
import { BackgroundFX } from "./BackgroundFX";
import { Catalog } from "./Catalog";
import { Chat } from "./Chat";
import { Certificates } from "./Certificates";
import { CourseDetail } from "./CourseDetail";
import { Dashboard } from "./Dashboard";
import { Enrolled } from "./Enrolled";
import { Intro } from "./Intro";
import { Planes } from "./Planes";
import { Settings } from "./Settings";
import { isActive } from "../lib/activity";
import { storedFX } from "../lib/fx";
import { radioEnabled, startAmbient, stopRadio, storedGenre } from "../lib/radio";
import { useLocale } from "../lib/locale";
import { Sigterm } from "./Sigterm";
import { UpdateBanner } from "./UpdateBanner";

type View = "dashboard" | "catalog" | "enrolled" | "certificates" | "chat" | "planes" | "settings";

function navItems(t: (es: string, en: string) => string): { id: View; label: string; icon: string }[] {
  return [
    { id: "dashboard", label: "dashboard", icon: "■" },
    { id: "catalog", label: t("catalogo", "catalog"), icon: "≡" },
    { id: "enrolled", label: t("mis cursos", "my courses"), icon: "▶" },
    { id: "certificates", label: t("certificados", "certificates"), icon: "◆" },
    { id: "chat", label: "chat", icon: "#" },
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
    <Chat session={session} />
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
      <BackgroundFX effect={storedFX()} />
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

      {intro ? <Intro apodo={apodo} onDone={() => { setIntro(false); }} /> : null}

      <Sigterm
        view={courseID ? "course" : view}
        touring={touring}
        onStartTour={() => { setTouring(true); }}
        onTourEnd={endTour}
      />
    </div>
  );
}
