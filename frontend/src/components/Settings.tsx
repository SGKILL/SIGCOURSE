import { useEffect, useState } from "react";
import type { Session } from "../../bindings/github.com/sigkill/sigcourse/internal/auth/models";
import * as CommunityAPI from "../../bindings/github.com/sigkill/sigcourse/internal/community/service";
import * as MetricsAPI from "../../bindings/github.com/sigkill/sigcourse/internal/metrics/service";
import * as PlansAPI from "../../bindings/github.com/sigkill/sigcourse/internal/plans/service";
import * as Auth from "../../bindings/github.com/sigkill/sigcourse/internal/auth/service";
import { CATEGORIES, MAX_INTERESTS } from "../lib/categories";
import { useLocale } from "../lib/locale";
import { RADIO_STATIONS, radioEnabled, setRadioGenre, setRadioVolume, storedGenre, storedVolume, toggleRadio } from "../lib/radio";
import { playClick, playKey, setClickVolume, setKeyVolume, setSoundEnabled, soundEnabled, storedClickVolume, storedKeyVolume } from "../lib/sound";
import { categoryLabel } from "../lib/labels";
import { FX_EFFECTS, setFX as persistFX, storedFX } from "../lib/fx";
import { BackgroundFX } from "./BackgroundFX";
import type { FXEffect } from "../lib/fx";
import { applyColors, DEFAULT_BG, DEFAULT_PRIMARY, deriveTheme, isFreeTheme, presetColors, storedColors, THEMES } from "../lib/theme";
import type { ColorChoice } from "../lib/theme";
import { Button, Panel } from "./ui";
import { TermsView } from "./TermsView";

export function Settings({
  session,
  onLogout,
  onSessionChange,
  onStartTour,
  analyticsConsent,
  onConsentChange,
}: {
  session: Session;
  onLogout: () => void;
  onSessionChange: (s: Session) => void;
  onStartTour: () => void;
  analyticsConsent: boolean | null;
  onConsentChange: (granted: boolean) => void;
}) {
  const { locale, setLocale, t } = useLocale();
  const [colors, setColors] = useState<ColorChoice>(() => storedColors());
  const [myPlan, setMyPlan] = useState("free");
  const [planLoaded, setPlanLoaded] = useState(false);
  const [fxEffect, setFXEffect] = useState<FXEffect>(() => storedFX());
  const paid = myPlan !== "free";
  const [selected, setSelected] = useState<string[]>(() => [...(session.user.user_metadata.intereses ?? [])]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [terms, setTerms] = useState<{ id: string; version: number; body: string } | null>(null);
  const [termsAccepted, setTermsAccepted] = useState<boolean | null>(null);
  const [termsBusy, setTermsBusy] = useState(false);
  const [termsMsg, setTermsMsg] = useState<string | null>(null);
  const [consentMsg, setConsentMsg] = useState<string | null>(null);
  const [sound, setSound] = useState(() => soundEnabled());
  const [clickVolume, setClickVolumeState] = useState(() => storedClickVolume());
  const [keyVolume, setKeyVolumeState] = useState(() => storedKeyVolume());
  const [radioOn, setRadioOn] = useState(() => radioEnabled());
  const [genre, setGenre] = useState(() => storedGenre());
  const [volume, setVolume] = useState(() => storedVolume());
  const [reportSubject, setReportSubject] = useState("");
  const [reportBody, setReportBody] = useState("");
  const [reportMsg, setReportMsg] = useState<string | null>(null);
  const [reportBusy, setReportBusy] = useState(false);
  const [totpActive, setTotpActive] = useState<boolean | null>(null);
  const [enrollFactor, setEnrollFactor] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [totpMsg, setTotpMsg] = useState<string | null>(null);
  const [totpBusy, setTotpBusy] = useState(false);


  useEffect(() => {
    let alive = true;
    void PlansAPI.MyPlan()
      .then((plan) => {
        if (!alive || !plan) return;
        setMyPlan(plan.slug);
        setPlanLoaded(true);
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

  // sin plan pago: efectos apagados y solo temas gratuitos
  useEffect(() => {
    if (!planLoaded || paid) return;
    setFXEffect("off");
    persistFX("off");
    const colors = storedColors();
    if (!isFreeTheme(colors.primary, colors.bg)) {
      setColors(applyColors({ primary: DEFAULT_PRIMARY, bg: DEFAULT_BG }));
    }
  }, [planLoaded, paid]);

  useEffect(() => {
    let alive = true;
    void Auth.HasVerifiedTOTP()
      .then((v) => { if (alive) setTotpActive(v); })
      .catch(() => { if (alive) setTotpActive(false); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    void (async () => {
      try {
        const raw: unknown = await Auth.LatestTerms();
        if (!raw || typeof raw !== "object") return;
        const term = raw as Record<string, unknown>;
        const id = typeof term.id === "string" ? term.id : "";
        const version = typeof term.version === "number" ? term.version : Number(term.version) || 0;
        const body = typeof term.body_md === "string" ? term.body_md : "";
        if (!id) return;
        const accepted = await Auth.HasAcceptedTerms(id);
        if (!ac.signal.aborted) {
          setTerms({ id, version, body });
          setTermsAccepted(accepted);
        }
      } catch {
        // sin terminos disponibles
      }
    })();
    return () => { ac.abort(); };
  }, []);

  function toggleSound() {
    const v = !sound;
    setSound(v);
    setSoundEnabled(v);
  }

  function toggleRadioOn() {
    setRadioOn(toggleRadio());
  }

  function pickGenre(g: string) {
    setRadioGenre(g);
    setGenre(storedGenre());
  }

  function changeVolume(v: number) {
    setRadioVolume(v);
    setVolume(v);
  }

  async function sendReport() {
    if (reportBusy) return;
    setReportBusy(true);
    setReportMsg(null);
    try {
      const rep = await CommunityAPI.SendReport(reportSubject.trim(), reportBody.trim());
      if (rep) {
        setReportMsg(`reporte enviado (${rep.status}). gracias.`);
        setReportSubject("");
        setReportBody("");
      }
    } catch (e) {
      setReportMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setReportBusy(false);
    }
  }

  async function startTOTP() {
    if (totpBusy) return;
    setTotpBusy(true);
    setTotpMsg(null);
    try {
      const factor = await Auth.EnrollTOTP();
      if (!factor) throw new Error(t("no se pudo iniciar el enrolamiento TOTP", "could not start TOTP enrollment"));
      setEnrollFactor({ id: factor.id, qr: factor.totp.qr_code, secret: factor.totp.secret });
    } catch (e) {
      setTotpMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setTotpBusy(false);
    }
  }

  async function verifyTOTP() {
    if (!enrollFactor || totpBusy) return;
    setTotpBusy(true);
    setTotpMsg(null);
    try {
      const updated = await Auth.VerifyEnrollTOTP(enrollFactor.id, totpCode.trim());
      if (!updated) throw new Error(t("codigo invalido", "invalid code"));
      onSessionChange(updated);
      setTotpActive(true);
      setEnrollFactor(null);
      setTotpCode("");
      setTotpMsg("TOTP activado.");
    } catch (e) {
      setTotpMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setTotpBusy(false);
    }
  }

  async function saveConsent(granted: boolean) {
    setConsentMsg(null);
    try {
      await MetricsAPI.SetConsent("analytics", granted);
      onConsentChange(granted);
      setConsentMsg(granted ? t("metricas habilitadas.", "metrics enabled.") : t("metricas revocadas: no se envia nada.", "metrics revoked: nothing is sent."));
    } catch (e) {
      setConsentMsg(e instanceof Error ? e.message : String(e));
    }
  }

  async function acceptTerms() {
    if (!terms || termsBusy) return;
    setTermsBusy(true);
    setTermsMsg(null);
    try {
      await Auth.AcceptTerms(terms.id, "0.1.0");
      setTermsAccepted(true);
      setTermsMsg(t("terminos aceptados.", "terms accepted."));
      try {
        await MetricsAPI.SetConsent("analytics", true);
        onConsentChange(true);
      } catch {
        // no bloquea la aceptacion
      }
    } catch (e) {
      setTermsMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setTermsBusy(false);
    }
  }

  const meta = session.user.user_metadata;
  const fallback = session.user.email.split("@")[0] ?? "";
  const apodo = meta.apodo.length > 0 ? meta.apodo : fallback;
  const pais = meta.pais;

  const applied = deriveTheme(colors.primary, colors.bg, colors);

  function apply(next: ColorChoice) {
    setColors(applyColors(next));
  }

  function toggle(category: string) {
    setMessage(null);
    setSelected((prev) => {
      if (prev.includes(category)) return prev.filter((c) => c !== category);
      if (prev.length >= MAX_INTERESTS) {
        setMessage(`máximo ${String(MAX_INTERESTS)} intereses.`);
        return prev;
      }
      return [...prev, category];
    });
  }

  async function saveLang(lang: string) {
    if (saving) return;
    setLocale(lang === "EN" ? "en" : "es");
    setSaving(true);
    setMessage(null);
    try {
      const updated = await Auth.UpdateLanguage(lang);
      if (updated) {
        onSessionChange(updated);
        setMessage(`idioma guardado: ${lang}. tu ruta se rearma con eso.`);
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  async function saveInterests() {
    if (saving) return;
    setSaving(true);
    setMessage(null);
    try {
      const updated = await Auth.UpdateInterests(selected);
      if (updated) {
        onSessionChange(updated);
        setMessage(t("guardado. tu ruta se rearma con estos intereses.", "saved. your path is rebuilt with these interests."));
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4 max-w-3xl">
      <Panel title={t("CUENTA", "ACCOUNT")}>
        <div className="space-y-3 text-xs">
          <div className="flex justify-between border-b border-dim/20 pb-2">
            <span className="text-dim">{t("apodo", "nickname")}</span>
            <span className="text-text">{apodo}</span>
          </div>
          <div className="flex justify-between border-b border-dim/20 pb-2">
            <span className="text-dim">email</span>
            <span className="text-text">{session.user.email}</span>
          </div>
          {pais ? (
            <div className="flex justify-between border-b border-dim/20 pb-2">
              <span className="text-dim">{t("pais", "country")}</span>
              <span className="text-text">{pais}</span>
            </div>
          ) : null}
          <div className="flex justify-between border-b border-dim/20 pb-2">
            <span className="text-dim">{t("sesion", "session")}</span>
            <span className="text-primary">{t("aal2 / activa", "aal2 / active")}</span>
          </div>
          <div className="pt-2">
            <Button variant="danger" onClick={onLogout}>{t("cerrar sesion", "log out")}</Button>
          </div>
        </div>
      </Panel>

      <Panel title={t("SEGURIDAD / TOTP", "SECURITY / TOTP")}>
        {totpActive === null ? <p className="text-dim text-xs animate-pulse">{t("consultando...", "checking...")}</p> : null}
        {totpActive === true ? (
          <p className="text-primary text-xs">{t("TOTP activo: la cuenta pide el codigo al iniciar sesion.", "TOTP active: your account asks for the code at login.")}</p>
        ) : null}
        {totpActive === false && !enrollFactor ? (
          <div className="space-y-2">
            <p className="text-dim text-[11px]">
              {t("TOTP es opcional: activalo para pedir un segundo factor al iniciar sesion.", "TOTP is optional: enable it to require a second factor at login.")}
            </p>
            <Button variant="primary" disabled={totpBusy} onClick={() => { void startTOTP(); }}>
              {totpBusy ? t("abriendo...", "opening...") : t("activar TOTP", "enable TOTP")}
            </Button>
          </div>
        ) : null}
        {enrollFactor ? (
          <div className="space-y-2 max-w-sm">
            <p className="text-dim text-[11px]">{t("escanea el QR con tu app autenticadora:", "scan the QR with your authenticator app:")}</p>
            <img src={enrollFactor.qr} alt="QR TOTP" className="w-40 h-40 border border-dim p-1 bg-white" />
            <p className="text-dim text-[11px]">
              {t("secreto:", "secret:")} <span className="text-primary select-all">{enrollFactor.secret}</span>
            </p>
            <div className="flex gap-2">
              <input
                value={totpCode}
                onChange={(e) => { setTotpCode(e.target.value); }}
                placeholder={t("codigo de 6 digitos", "6-digit code")}
                maxLength={6}
                className="flex-1 min-w-0 bg-black border border-dim/70 px-2 py-1.5 text-xs text-text outline-none focus:border-primary placeholder:text-dim/60"
              />
              <Button variant="primary" disabled={totpBusy || totpCode.trim().length !== 6} onClick={() => { void verifyTOTP(); }}>
                {t("verificar", "verify")}
              </Button>
            </div>
          </div>
        ) : null}
        {totpMsg ? <p className="text-amber text-[10px] mt-2">{totpMsg}</p> : null}
      </Panel>

      <Panel title={t("PRIVACIDAD / CONSENTIMIENTO", "PRIVACY / CONSENT")}>
        <p className="text-dim text-[11px] mb-2">
          {t("las métricas de uso (heartbeats y eventos) son opcionales y se guardan solo en tu Supabase. al revocar se detiene el envío de inmediato.", "usage metrics (heartbeats and events) are optional and stored only in your Supabase. revoking stops sending immediately.")}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant={analyticsConsent === true ? "primary" : "ghost"} onClick={() => { void saveConsent(true); }}>
            {t("permitir metricas", "allow metrics")}
          </Button>
          <Button variant={analyticsConsent === false ? "danger" : "ghost"} onClick={() => { void saveConsent(false); }}>
            {t("revocar", "revoke")}
          </Button>
          <span className="text-[10px] text-dim">
            {t("estado:", "status:")} {analyticsConsent === null ? t("desconocido", "unknown") : analyticsConsent ? t("otorgado", "granted") : t("sin consentimiento", "no consent")}
          </span>
        </div>
        {consentMsg ? <p className="text-amber text-[10px] mt-2">{consentMsg}</p> : null}
      </Panel>

      <Panel title={t("TERMINOS Y CONDICIONES", "TERMS AND CONDITIONS")}>
        {terms ? (
          <>
            <p className="text-dim text-[11px] mb-1">
              {t("version", "version")} {terms.version} ·{" "}
              {termsAccepted ? <span className="text-primary">{t("aceptados", "accepted")}</span> : <span className="text-amber">{t("pendientes", "pending")}</span>}
            </p>
            <div className="max-h-40 overflow-y-auto border border-dim/30 p-2 mb-2 text-[11px]">
              <TermsView body={terms.body} />
            </div>
            {!termsAccepted ? (
              <Button variant="primary" disabled={termsBusy} onClick={() => { void acceptTerms(); }}>
                {termsBusy ? t("aceptando...", "accepting...") : t("aceptar terminos", "accept terms")}
              </Button>
            ) : null}
            {termsMsg ? <p className="text-amber text-[10px] mt-1">{termsMsg}</p> : null}
          </>
        ) : (
          <p className="text-dim text-xs">{t("no hay terminos publicados.", "no terms published.")}</p>
        )}
      </Panel>

      <Panel title={t("SONIDO", "SOUND")}>
        <div className="flex flex-wrap gap-2 text-[11px]">
          <button
            type="button"
            onClick={toggleSound}
            className={`border px-2 py-1 ${sound ? "border-primary text-primary" : "border-dim/50 text-dim hover:text-text"}`}
          >
            [ {sound ? "x" : " "}  ] {t("sonidos de la ui", "ui sounds")}
          </button>
        </div>
        <div className="mt-3 space-y-2 text-[11px] text-dim">
          <div className="flex items-center gap-2">
            <span className="w-28">{t("volumen click", "click volume")}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={clickVolume}
              aria-label="volumen del click de la ui"
              onChange={(e) => {
                const v = Number(e.target.value);
                setClickVolume(v);
                setClickVolumeState(v);
                playClick();
              }}
              className="w-36 accent-primary"
            />
            <span className="text-text w-10 text-right">{Math.round(clickVolume * 100)}%</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-28">{t("volumen tecla", "key volume")}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={keyVolume}
              aria-label="volumen de la tecla de la ui"
              onChange={(e) => {
                const v = Number(e.target.value);
                setKeyVolume(v);
                setKeyVolumeState(v);
                playKey();
              }}
              className="w-36 accent-primary"
            />
            <span className="text-text w-10 text-right">{Math.round(keyVolume * 100)}%</span>
          </div>
          <button
            type="button"
            onClick={() => {
              playClick();
              window.setTimeout(() => { playKey(); }, 120);
            }}
            className="border border-dim/50 px-2 py-0.5 text-dim hover:text-text"
          >
            {t("probar", "test")}
          </button>
        </div>
        <p className="text-dim/70 text-[10px] mt-2">{t("clicks y teclas sintetizados.", "synthesized clicks and keys.")}</p>
      </Panel>

      <Panel title={t("RADIO / MUSICA DE FONDO", "RADIO / BACKGROUND MUSIC")}>
        <p className="text-dim text-[11px] mb-2">{t("elige el género; se muestra solo el género, no la radio.", "pick a genre; only the genre is shown, not the station.")}</p>
        <div className="flex flex-wrap gap-2 text-[11px]">
          {RADIO_STATIONS.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => { pickGenre(r.genre); }}
              className={`border px-2 py-1 ${genre === r.genre ? "border-primary text-primary bg-primary/5" : "border-dim/50 text-dim hover:text-text"}`}
            >
              {genre === r.genre ? "▸ " : ""}{r.genre}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3 mt-3">
          <Button variant={radioOn ? "primary" : "ghost"} onClick={toggleRadioOn}>
            {radioOn ? t("apagar radio", "turn radio off") : t("prender radio", "turn radio on")}
          </Button>
          <label className="flex items-center gap-2 text-[10px] text-dim">
            {t("volumen", "volume")}
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              aria-label="volumen de la radio"
              onChange={(e) => { changeVolume(Number(e.target.value)); }}
              className="w-24 accent-[rgb(var(--primary))]"
            />
            <span className="text-text w-10 text-right">{Math.round(volume * 100)}%</span>
          </label>
        </div>
        <p className="text-dim/60 text-[10px] mt-2">{t("la radio se reproduce desde el género elegido (hard techno por defecto) y requiere internet.", "the radio plays the chosen genre (hard techno by default) and requires internet.")}</p>
      </Panel>

      <Panel title={t("EFECTOS (PRO)", "EFFECTS (PRO)")} className="neon">
        <p className="text-dim text-[11px] mb-2">{t("extras del plan pro:", "pro plan extras:")}</p>
        <div className="relative h-32 mb-3 border border-dim/40 bg-bg overflow-hidden">
          <BackgroundFX effect={fxEffect} />
          {fxEffect === "off" ? (
            <p className="absolute inset-0 flex items-center justify-center text-dim text-[10px]">
              {t("elegí un efecto para verlo acá", "pick an effect to preview it here")}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {FX_EFFECTS.map((fx) => (
            <button
              key={fx.id}
              type="button"
              disabled={!paid}
              onClick={() => {
                persistFX(fx.id);
                setFXEffect(fx.id);
              }}
              className={`border px-2 py-1 text-[11px] disabled:cursor-not-allowed disabled:opacity-40 ${
                fxEffect === fx.id ? "border-primary text-primary bg-primary/5" : "border-dim/50 text-dim hover:text-text"
              }`}
            >
              {fxEffect === fx.id ? "▸ " : ""}{t(fx.label, fx.label_en)}
            </button>
          ))}
        </div>
        {!paid ? <p className="text-dim/60 text-[10px] mt-2">{t("requiere plan pro.", "requires pro plan.")}</p> : null}
      </Panel>

      <Panel title={t("INTERESES / RUTA DE ESTUDIO", "INTERESTS / STUDY PATH")}>
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <span className="text-dim text-[10px] uppercase tracking-wider">{t("idioma de la ruta", "path language")}</span>
          {["ES", "EN"].map((l) => {
            const active = locale === (l === "EN" ? "en" : "es");
            return (
              <button
                key={l}
                type="button"
                className={`border px-2 py-1 text-[11px] transition-colors ${
                  active ? "border-primary text-primary bg-primary/5" : "border-dim/50 text-dim hover:border-dim hover:text-text"
                }`}
                onClick={() => { void saveLang(l); }}
              >
                {active ? "▸ " : ""}{l === "ES" ? "Español" : "English"}
              </button>
            );
          })}
        </div>
        <p className="text-dim text-[11px] mb-3">
          {t(`elige hasta ${String(MAX_INTERESTS)} áreas. con eso se arma tu ruta y la oferta del próximo curso.`, `pick up to ${String(MAX_INTERESTS)} areas. that builds your path and the next course offer.`)}
        </p>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          {CATEGORIES.map((c) => {
            const active = selected.includes(c);
            return (
              <button
                key={c}
                type="button"
                onClick={() => { toggle(c); }}
                className={`border px-2 py-1.5 text-[11px] text-left transition-colors ${
                  active ? "border-primary text-primary bg-primary/5" : "border-dim/50 text-dim hover:border-dim hover:text-text"
                }`}
              >
                {active ? "▸ " : "[ ] "}{categoryLabel(c, locale)}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-3 mt-3">
          <Button variant="primary" disabled={saving || selected.length === 0} onClick={() => { void saveInterests(); }}>
            {saving ? t("guardando...", "saving...") : t("guardar intereses", "save interests")}
          </Button>
          <span className="text-[10px] text-dim/70">{selected.length}/{MAX_INTERESTS} {t("elegidos", "selected")}</span>
        </div>
        {message ? <p className="text-primary text-[11px] mt-2">{message}</p> : null}
      </Panel>

      <Panel title={t("COLORES / TEMA", "COLORS / THEME")}>
        <p className="text-dim text-[11px] mb-3">{t("elige un preset o arma tu propio acento y fondo:", "pick a preset or build your own accent and background:")}</p>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
          {THEMES.map((preset) => {
            const active = colors.primary.toLowerCase() === preset.primary.toLowerCase() && colors.bg.toLowerCase() === (preset.bg ?? DEFAULT_BG).toLowerCase();
            const isPro = preset.tier === "pro";
            return (
              <button
                key={preset.id}
                type="button"
                disabled={isPro && !paid}
                onClick={() => { apply(presetColors(preset)); }}
                className={`border px-2 py-2 text-[11px] text-left transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  active ? "border-primary text-primary" : "border-dim/50 text-dim hover:border-dim hover:text-text"
                }`}
              >
                <span className="flex items-center gap-2">
                  <span className="inline-block w-3 h-3 border border-black/40" style={{ backgroundColor: preset.primary }} />
                  <span>{active ? "▸ " : ""}{preset.label}</span>
                  {isPro ? <span className="ml-auto text-[9px] text-amber">pro</span> : null}
                </span>
                <span className="block mt-1 text-[10px] opacity-60">{preset.primary} · {preset.bg ?? DEFAULT_BG}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-4 pt-3 border-t border-dim/20">
          <label className="flex items-center gap-2 border border-dim/50 px-2 py-1.5 text-[10px] text-dim">
            <span className="uppercase tracking-wider">{t("acento", "accent")}</span>
            <span className="text-[9px] text-amber">pro</span>
            <input
              type="color"
              disabled={!paid}
              value={colors.primary}
              aria-label="color de acento"
              onChange={(e) => { apply({ ...colors, primary: e.target.value }); }}
              className="h-6 w-10 cursor-pointer border border-dim/50 bg-transparent p-0 disabled:cursor-not-allowed disabled:opacity-40"
            />
            <span className="text-text">{colors.primary}</span>
          </label>
          <label className="flex items-center gap-2 border border-dim/50 px-2 py-1.5 text-[10px] text-dim">
            <span className="uppercase tracking-wider">{t("fondo", "background")}</span>
            <span className="text-[9px] text-amber">pro</span>
            <input
              type="color"
              disabled={!paid}
              value={colors.bg}
              aria-label="color de fondo"
              onChange={(e) => { apply({ ...colors, bg: e.target.value }); }}
              className="h-6 w-10 cursor-pointer border border-dim/50 bg-transparent p-0 disabled:cursor-not-allowed disabled:opacity-40"
            />
            <span className="text-text">{colors.bg}</span>
          </label>
        </div>

        {!paid ? (
          <p className="text-dim/60 text-[10px] mt-2">{t("la personalizacion de colores requiere plan pro.", "color customization requires pro plan.")}</p>
        ) : null}
        <div className="flex items-center gap-3 mt-3">
          <Button onClick={() => { apply({ primary: DEFAULT_PRIMARY, bg: DEFAULT_BG }); }}>{t("restablecer", "reset")}</Button>
          <p className="text-dim/70 text-[10px]">{t("se guarda en este equipo. no afecta tus datos.", "saved on this device. it does not affect your data.")}</p>
        </div>
        {applied.adjusted ? (
          <p className="text-amber text-[10px] mt-2">
            {t(`el acento elegido tiene poco contraste sobre el fondo: se ajusta automaticamente a rgb(${applied.primary}) para que se lea.`, `the chosen accent has low contrast on the background: it is adjusted to rgb(${applied.primary}) so it stays readable.`)}
          </p>
        ) : null}
      </Panel>

      <Panel title={t("SIGTERM / PREFERENCIAS", "SIGTERM / PREFERENCES")} className="relative z-20">
        <div className="space-y-2 text-xs text-dim">
          <p>&gt; SIGTERM: {t("modos idle / tour / preguntas", "idle / tour / questions modes")}</p>
          <p>&gt; SIGTERM: tour y preguntas simples</p>
          <p>&gt; consentimientos: gestionables arriba</p>
          <div className="pt-2">
            <Button onClick={onStartTour}>{t("relanzar tour", "restart tour")}</Button>
          </div>
        </div>
      </Panel>

      <Panel title={t("REPORTES", "REPORTS")}>
        <p className="text-dim text-[11px] mb-2">{t("algo se rompió o quieres contarnos algo? deja tu mensaje.", "something broke or want to tell us something? leave a message.")}</p>
        <div className="space-y-2">
          <input
            value={reportSubject}
            onChange={(e) => { setReportSubject(e.target.value); }}
            placeholder={t("asunto", "subject")}
            maxLength={120}
            className="w-full bg-black border border-dim/70 px-2 py-1.5 text-xs text-text outline-none focus:border-primary placeholder:text-dim/60"
          />
          <textarea
            value={reportBody}
            onChange={(e) => { setReportBody(e.target.value); }}
            placeholder={t("tu mensaje...", "your message...")}
            maxLength={4000}
            rows={4}
            className="w-full bg-black border border-dim/70 px-2 py-1.5 text-xs text-text outline-none focus:border-primary placeholder:text-dim/60"
          />
          <div className="flex items-center gap-3">
            <Button
              variant="primary"
              disabled={reportBusy || reportSubject.trim().length < 3 || reportBody.trim().length < 3}
              onClick={() => { void sendReport(); }}
            >
              {reportBusy ? t("enviando...", "sending...") : t("enviar reporte", "send report")}
            </Button>
            {reportMsg ? <span className="text-[10px] text-amber">{reportMsg}</span> : null}
          </div>
        </div>
      </Panel>

    </div>
  );
}
