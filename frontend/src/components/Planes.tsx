import { useCallback, useEffect, useState } from "react";
import type { Session } from "../../bindings/github.com/sigkill/sigcourse/internal/auth/models";
import type { Plan, Subscription } from "../../bindings/github.com/sigkill/sigcourse/internal/plans/models";
import * as PlansAPI from "../../bindings/github.com/sigkill/sigcourse/internal/plans/service";
import { FONTS, applyFont, storedFont } from "../lib/fonts";
import { useLocale } from "../lib/locale";
import { applyColors, deriveTheme, hexFromTriple, storedColors } from "../lib/theme";
import type { ColorChoice } from "../lib/theme";
import { Button, Panel } from "./ui";

const COMING_SOON = new Set(["elite", "tutoria"]);

const PLAN_EN: Record<string, { name: string; features: string[] }> = {
  free: { name: "free", features: ["full catalog", "progress & certificates", "general chat", "leaderboard"] },
  pro: { name: "pro", features: ["custom fonts", "name & border colors", "all chat channels", "pro badge in chat"] },
  elite: { name: "elite", features: ["everything in pro", "monthly 1:1 tutoring", "priority support", "early access to labs"] },
  tutoria: { name: "1:1 tutoring", features: ["60 min session", "course review", "custom study plan"] },
};

function planName(plan: { slug: string; name: string }, locale: "es" | "en"): string {
  return locale === "en" ? (PLAN_EN[plan.slug]?.name ?? plan.name) : plan.name;
}

function planFeatures(plan: Plan, locale: "es" | "en"): string[] {
  return locale === "en" ? (PLAN_EN[plan.slug]?.features ?? plan.features ?? []) : (plan.features ?? []);
}

export function Planes({ session }: { session: Session }) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [my, setMy] = useState<{ slug: string; name: string; status: string } | null>(null);
  const [subs, setSubs] = useState<Subscription[]>([]);
  const [colors, setColors] = useState<ColorChoice>(() => storedColors());
  const [font, setFont] = useState(() => storedFont());
  const [nameEffect, setNameEffect] = useState("none");
  const [nameGlow, setNameGlow] = useState(2);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { t, locale } = useLocale();

  const load = useCallback(async () => {
    setError(null);
    try {
      const [list, mine, requests, effect, glow] = await Promise.all([
        PlansAPI.ListPlans(),
        PlansAPI.MyPlan(),
        PlansAPI.MySubscriptions(),
        PlansAPI.MyNameEffect(),
        PlansAPI.MyNameGlow(),
      ]);
      setPlans(Array.isArray(list) ? list : []);
      setMy(mine ? { slug: mine.slug, name: mine.name, status: mine.status } : null);
      setSubs(Array.isArray(requests) ? requests : []);
      setNameEffect(effect);
      setNameGlow(glow);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const paid = my !== null && my.slug !== "free";
  const applied = deriveTheme(colors.primary, colors.bg, colors);
  const apodo = session.user.user_metadata.apodo.length > 0
    ? session.user.user_metadata.apodo
    : session.user.email.split("@")[0] ?? "";

  function apply(next: ColorChoice) {
    setColors(applyColors(next));
  }

  function shown(key: "text" | "dim" | "panel" | "name"): string {
    return colors[key] ?? hexFromTriple(applied[key]);
  }

  function clearOverride(key: "text" | "dim" | "panel" | "name") {
    apply({
      primary: colors.primary,
      bg: colors.bg,
      ...(key !== "text" && colors.text ? { text: colors.text } : {}),
      ...(key !== "dim" && colors.dim ? { dim: colors.dim } : {}),
      ...(key !== "panel" && colors.panel ? { panel: colors.panel } : {}),
      ...(key !== "name" && colors.name ? { name: colors.name } : {}),
    });
  }

  async function request(slug: string) {
    if (busy) return;
    setBusy(slug);
    setError(null);
    setNotice(null);
    try {
      await PlansAPI.RequestPlan(slug);
      setNotice(t(`solicitud de ${slug} registrada. coordinamos el pago por email.`, `request for ${slug} registered. we will coordinate payment by email.`));
      const list = await PlansAPI.MySubscriptions();
      setSubs(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function toggleNameEffect() {
    const next = nameEffect === "neon" ? "none" : "neon";
    setError(null);
    setNotice(null);
    try {
      await PlansAPI.SetNameEffect(next);
      setNameEffect(next);
      setNotice(next === "neon" ? t("nombre neon activado.", "neon name enabled.") : t("nombre neon desactivado.", "neon name disabled."));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function changeGlow(level: number) {
    if (level === nameGlow) return;
    setError(null);
    setNotice(null);
    try {
      await PlansAPI.SetNameGlow(level);
      setNameGlow(level);
      setNotice(t(`intensidad del neon: ${String(level)}/3.`, `neon intensity: ${String(level)}/3.`));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function planStatus(p: Plan): string {
    if (my?.slug === p.slug) return t("▸ plan actual", "▸ current plan");
    const pending = subs.some((s) => s.plan_slug === p.slug && s.status === "pending");
    if (pending) return t("pendiente de pago", "pending payment");
    return "";
  }

  return (
    <div className="space-y-4">
      {error ? <p className="text-danger text-xs">error: {error}</p> : null}
      {notice ? <p className="text-primary text-xs">{notice}</p> : null}

      <Panel title={t("TU PLAN", "YOUR PLAN")}>
        <p className="text-xs text-dim">
          {t("plan actual:", "current plan:")} <span className="text-primary">{my ? planName({ slug: my.slug, name: my.name }, locale) : "..."}</span> · operador <span className="text-name">{apodo}</span>
        </p>
        <p className="text-[10px] text-dim/70 mt-1">
          {t("el pago se coordina por email o cripto (ver abajo). el equipo activa el plan a mano.", "payment is coordinated by email or crypto (see below). the team activates the plan manually.")}
        </p>
      </Panel>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        {plans.map((p) => (
          <Panel
            key={p.slug}
            title={p.slug === "free" ? t("PLAN GRATIS", "FREE PLAN") : `${t("PLAN", "PLAN")} ${planName(p, locale).toUpperCase()}`}
            className={p.highlight ? "neon" : ""}
          >
            {COMING_SOON.has(p.slug) ? (
              <p className="text-amber text-[10px] mb-1">[ proximamente ]</p>
            ) : null}
            <p className="text-2xl text-primary">
              {p.price_cents === 0 ? t("gratis", "free") : `USD ${(p.price_cents / 100).toFixed(0)}`}
              <span className="text-[10px] text-dim"> {p.slug === "tutoria" ? t("/sesión", "/session") : p.price_cents > 0 ? t("/mes", "/month") : ""}</span>
            </p>
            <ul className="mt-2 space-y-0.5 text-[11px] text-dim min-h-[72px]">
              {planFeatures(p, locale).map((f) => (
                <li key={f}><span className="text-primary">+</span> {f}</li>
              ))}
            </ul>
            <div className="mt-3 min-h-[28px]">
              {planStatus(p) ? (
                <span className={`text-[10px] ${my?.slug === p.slug ? "text-primary" : "text-amber"}`}>{planStatus(p)}</span>
              ) : p.slug === "free" ? null : COMING_SOON.has(p.slug) ? (
                <span className="text-dim text-[10px]">{t("no disponible aun", "not available yet")}</span>
              ) : (
                <Button variant={p.highlight ? "primary" : "ghost"} disabled={busy !== null} onClick={() => { void request(p.slug); }}>
                  {busy === p.slug ? t("solicitando...", "requesting...") : t("solicitar", "request")}
                </Button>
              )}
            </div>
          </Panel>
        ))}
      </div>

      <Panel
        title={t("PAGOS / CONTACTO", "PAYMENTS / CONTACT")}
        className="neon"
      >
        <div className="space-y-2 text-xs">
          <p className="text-dim">{t("para pagar o consultar:", "to pay or ask:")}</p>
          <p className="text-primary term-glow select-all">sigcourse@atomicmail.io</p>
          <div className="border border-dim/40 p-2 space-y-1 text-[11px] text-dim">
            <p>
              <span className="text-text uppercase tracking-wider">{t("asunto", "subject")}:</span>{" "}
              <span className="text-primary select-all">SIGCOURSE PRO - {apodo}</span>
            </p>
            <p>{t("para elite o tutoría, cambia PRO por ELITE o TUTORIA.", "for elite or tutoring, replace PRO with ELITE or TUTORIA.")}</p>
            <p>{t("incluye en el correo: tu usuario, la captura del pago y la referencia (hash o ID de la transacción).", "include in the email: your username, the payment screenshot and the reference (transaction hash or ID).")}</p>
            <p>{t("si pagas con Binance, agrega también tu ID de Binance.", "if you pay with Binance, also add your Binance ID.")}</p>
          </div>
          <p className="text-dim mt-3">{t("cripto (BNB Smart Chain - BEP20):", "crypto (BNB Smart Chain - BEP20):")}</p>
          <p className="text-primary term-glow select-all break-all">0x5069ad2951f4620996bcEE9bdb0023223967F9aC</p>
          <p className="text-dim/60 text-[10px]">{t("envía solo por BEP20 a esta dirección; otros formatos pueden perderse.", "send only via BEP20 to this address; other formats may be lost.")}</p>
        </div>
      </Panel>

      <Panel title={t("PERSONALIZACION", "CUSTOMIZATION")} className="neon">
        <p className="text-dim text-[11px] mb-3">
          {paid ? t(`incluido en tu plan ${my.name}.`, `included in your ${my.name} plan.`) : t("requiere plan pro o elite.", "requires pro or elite plan.")}
        </p>
        <div className={`space-y-4 ${paid ? "" : "opacity-50"}`}>
          <div>
            <p className="text-dim text-[10px] uppercase tracking-wider mb-1">{t("fuente de la interfaz", "interface font")}</p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              {FONTS.map((f) => {
                const active = font === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    disabled={!paid}
                    style={{ fontFamily: f.stack }}
                    onClick={() => { setFont(applyFont(f.id)); }}
                    className={`border px-2 py-2 text-[11px] text-left transition-colors disabled:cursor-not-allowed ${
                      active ? "border-primary text-primary" : "border-dim/50 text-dim hover:border-dim hover:text-text"
                    }`}
                  >
                    {active ? "▸ " : ""}{f.label}
                    <span className="block mt-1 text-[13px] opacity-80">Aa Bb 123 → _</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
            {([
              { key: "name", label: t("nombre", "name") },
              { key: "text", label: t("texto", "text") },
              { key: "dim", label: t("bordes", "borders") },
              { key: "panel", label: t("panel", "panel") },
            ] as const).map((f) => (
              <label key={f.key} className="flex items-center gap-2 border border-dim/50 px-2 py-1.5 text-[10px] text-dim">
                <span className="uppercase tracking-wider">{f.label}</span>
                <input
                  type="color"
                  disabled={!paid}
                  value={shown(f.key)}
                  aria-label={`color de ${f.label}`}
                  onChange={(e) => { apply({ ...colors, [f.key]: e.target.value }); }}
                  className="h-6 w-10 cursor-pointer border border-dim/50 bg-transparent p-0 disabled:cursor-not-allowed"
                />
                <span className="text-text">{shown(f.key)}</span>
                {colors[f.key] ? (
                  <button type="button" disabled={!paid} className="ml-auto text-primary hover:underline" onClick={() => { clearOverride(f.key); }}>
                    auto
                  </button>
                ) : (
                  <span className="ml-auto text-dim/50">auto</span>
                )}
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-dim/20 pt-3 text-[11px] text-dim">
            <span className="uppercase tracking-wider">{t("nombre neon", "neon name")}</span>
            <span className={`text-lg ${nameEffect === "neon" ? `name-neon name-neon-${String(nameGlow)}` : "text-name"}`}>{apodo}</span>
            <button
              type="button"
              disabled={!paid}
              onClick={() => { void toggleNameEffect(); }}
              className="border border-primary/50 px-2 py-1 text-primary disabled:cursor-not-allowed disabled:opacity-40"
            >
              {nameEffect === "neon" ? t("desactivar", "disable") : t("activar", "enable")}
            </button>
            <div className="flex items-center gap-1">
              {[1, 2, 3].map((level) => (
                <button
                  key={level}
                  type="button"
                  disabled={!paid || nameEffect !== "neon"}
                  onClick={() => { void changeGlow(level); }}
                  className={`border px-2 py-1 text-[10px] disabled:cursor-not-allowed disabled:opacity-40 ${
                    nameGlow === level ? "border-primary text-primary bg-primary/5" : "border-dim/50 text-dim hover:text-text"
                  }`}
                >
                  {level === 1 ? t("suave", "soft") : level === 2 ? t("normal", "normal") : t("fuerte", "strong")}
                </button>
              ))}
            </div>
            <span className="text-[9px] text-amber">pro</span>
          </div>
        </div>
        {!paid ? (
          <div className="mt-3">
            <Button variant="primary" onClick={() => { void request("pro"); }}>{t("solicitar pro", "request pro")}</Button>
          </div>
        ) : null}
      </Panel>

      <Panel title={t("TUTORIAS PERSONALIZADAS", "ONE-ON-ONE TUTORING")}>
        <p className="text-dim text-xs">
          {t("sesiones 1:1 de 60 minutos: repaso de un curso, armado de plan de estudio o ayuda con un lab. USD 49 la sesión suelta, o incluida en el plan elite.", "60-minute 1:1 sessions: course review, study plan design or help with a lab. USD 49 per session, or included in the elite plan.")}
        </p>
        <div className="flex gap-2 mt-3 items-center">
          <Button variant="primary" disabled>{t("proximamente", "coming soon")}</Button>
          <span className="text-dim/60 text-[10px]">{t("estamos armando la agenda de tutores.", "we are setting up the tutoring schedule.")}</span>
        </div>
      </Panel>

    </div>
  );
}
