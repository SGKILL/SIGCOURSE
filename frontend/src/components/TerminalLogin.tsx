import { useCallback, useEffect, useRef, useState } from "react";
import * as Auth from "../../bindings/github.com/sigkill/sigcourse/internal/auth/service";
import * as MetricsAPI from "../../bindings/github.com/sigkill/sigcourse/internal/metrics/service";
import * as PlansAPI from "../../bindings/github.com/sigkill/sigcourse/internal/plans/service";
import type { Session } from "../../bindings/github.com/sigkill/sigcourse/internal/auth/models";
import { SIGCOURSE_ART } from "../lib/ascii";
import { CATEGORIES, MAX_INTERESTS, parseInterests } from "../lib/categories";
import { categoryLabel } from "../lib/labels";
import {
  apodoSchema,
  countryName,
  emailSchema,
  nameSchema,
  passwordSchema,
  passwordScore,
  resolveCountry,
  totpSchema,
} from "../lib/validation";
import { applyFont, FONTS } from "../lib/fonts";
import { useLocale } from "../lib/locale";
import { applyColors, storedColors, THEMES } from "../lib/theme";
import { TermsView } from "./TermsView";

interface Line {
  text: string;
  tone?: "ok" | "err" | "dim";
}

interface RegisterData {
  nombre: string;
  apellido: string;
  pais: string;
  apodo: string;
  email: string;
  idioma: string;
  intereses: string[];
}

type TermsNext = "welcome" | "workspace";

type Phase =
  | { kind: "command" }
  | { kind: "login_apodo" }
  | { kind: "login_password"; apodo: string }
  | { kind: "login_totp"; factorID: string; challengeID: string }
  | { kind: "register_nombre"; data: Partial<RegisterData> }
  | { kind: "register_apellido"; data: Partial<RegisterData> }
  | { kind: "register_pais"; data: Partial<RegisterData> }
  | { kind: "register_idioma"; data: Partial<RegisterData> }
  | { kind: "register_apodo"; data: Partial<RegisterData> }
  | { kind: "register_email"; data: Partial<RegisterData> }
  | { kind: "register_intereses"; data: Partial<RegisterData> }
  | { kind: "register_password"; data: Partial<RegisterData> }
  | { kind: "register_password_confirm"; data: Partial<RegisterData>; password: string }
  | { kind: "terms"; session: Session; versionID: string; version: number; body: string; next: TermsNext }
  | { kind: "terms_view"; version: number; body: string }
  | { kind: "welcome"; session: Session };

const HELP = [
  "comandos disponibles:",
  "  login     iniciar sesion (apodo o email + password + TOTP)",
  "  register  crear cuenta nueva (email real para recuperar acceso)",
  "  terms     ver los terminos vigentes",
  "  recover   instrucciones de recuperacion",
  "  reenviar  reenvia el email de confirmacion (reenviar <email>)",
  "  clear     limpiar la terminal",
  "  help      mostrar esta ayuda",
];

const HELP_EN = [
  "available commands:",
  "  login    sign in (nickname or email + password + TOTP)",
  "  register create a new account (real email to recover access)",
  "  terms    view current terms",
  "  recover  recovery instructions",
  "  resend   resends the confirmation email (resend <email>)",
  "  clear    clear the terminal",
  "  help     show this help",
];

const BOOT_LINES_EN: Line[] = [
  ...SIGCOURSE_ART.map((text) => ({ text, tone: "ok" as const })),
  { text: "", tone: "dim" },
  { text: "SIGKILL :: SIGCOURSE  v0.1.0", tone: "ok" },
  { text: "cybersecurity training terminal", tone: "dim" },
  { text: "Type login if you already have an account, or register to create one.", tone: "dim" },
];

const BOOT_LINES: Line[] = [
  ...SIGCOURSE_ART.map((text) => ({ text, tone: "ok" as const })),
  { text: "", tone: "dim" },
  { text: "SIGKILL :: SIGCOURSE  v0.1.0", tone: "ok" },
  { text: "terminal de entrenamiento en ciberseguridad", tone: "dim" },
  { text: "Escribe login si ya tienes cuenta, o register para crear una.", tone: "dim" },
];

const STEP_LABEL: Partial<Record<Phase["kind"], string>> = {
  login_apodo: "login 1/3 · apodo o email",
  login_password: "login 2/3 · password",
  login_totp: "login 3/3 · totp",
  register_nombre: "registro 1/10 · nombre",
  register_apellido: "registro 2/10 · apellido",
  register_pais: "registro 3/10 · pais",
  register_idioma: "registro 4/10 · idioma",
  register_apodo: "registro 5/10 · apodo",
  register_email: "registro 6/10 · email",
  register_intereses: "registro 7/10 · intereses",
  register_password: "registro 8/10 · password",
  register_password_confirm: "registro 9/10 · confirmar password",
  terms: "registro 10/10 · terminos",
  welcome: "bienvenida · personalizacion",
  terms_view: "terminos · lectura",
};

const STEP_LABEL_EN: Partial<Record<Phase["kind"], string>> = {
  login_apodo: "login 1/3 · nickname or email",
  login_password: "login 2/3 · password",
  login_totp: "login 3/3 · totp",
  register_nombre: "signup 1/10 · name",
  register_apellido: "signup 2/10 · last name",
  register_pais: "signup 3/10 · country",
  register_idioma: "signup 4/10 · language",
  register_apodo: "signup 5/10 · nickname",
  register_email: "signup 6/10 · email",
  register_intereses: "signup 7/10 · interests",
  register_password: "signup 8/10 · password",
  register_password_confirm: "signup 9/10 · confirm password",
  terms: "signup 10/10 · terms",
  welcome: "welcome · customization",
  terms_view: "terms · reading",
};

function phasePlaceholderEn(phase: Phase): string {
  switch (phase.kind) {
    case "login_apodo":
      return "your nickname...";
    case "login_password":
      return "your password...";
    case "login_totp":
      return "6-digit code...";
    case "register_nombre":
      return "name...";
    case "register_apellido":
      return "last name...";
    case "register_pais":
      return "ISO code: VE, CO, MX, ES...";
    case "register_idioma":
      return "ES or EN";
    case "register_apodo":
      return "lowercase, 3-20: a-z 0-9 _ -";
    case "register_email":
      return "you@email.com";
    case "register_intereses":
      return "e.g. 1,3,5 (up to 5)";
    case "register_password":
      return "min 10 chars, letters and numbers";
    case "register_password_confirm":
      return "repeat the password...";
    case "terms":
      return "type accept to continue...";
    case "welcome":
      return "e.g. 2 3  ·  skip";
    case "terms_view":
      return "type back to return...";
    default:
      return "type a command...";
  }
}

function phasePlaceholder(phase: Phase): string {
  switch (phase.kind) {
    case "login_apodo":
      return "tu apodo...";
    case "login_password":
      return "tu contraseña...";
    case "login_totp":
      return "codigo de 6 digitos...";
    case "register_nombre":
      return "nombre...";
    case "register_apellido":
      return "apellido...";
    case "register_pais":
      return "codigo ISO: VE, CO, MX, ES...";
    case "register_idioma":
      return "ES o EN";
    case "register_apodo":
      return "minusculas, 3-20: a-z 0-9 _ -";
    case "register_email":
      return "tu@email.com";
    case "register_intereses":
      return `ej: 1,3,5 (hasta ${String(MAX_INTERESTS)})`;
    case "register_password":
      return "minimo 10 caracteres, letras y numeros";
    case "register_password_confirm":
      return "repite la contraseña...";
    case "terms":
      return "escribe accept para continuar...";
    case "welcome":
      return "ej: 2 3  ·  skip";
    case "terms_view":
      return "escribe back para volver...";
    default:
      return "escribe un comando...";
  }
}

function isPasswordPhase(phase: Phase): boolean {
  return phase.kind === "login_password" || phase.kind === "register_password" || phase.kind === "register_password_confirm";
}

export function TerminalLogin({ onAuthenticated }: { onAuthenticated: (s: Session) => void }) {
  const { t, locale } = useLocale();
  const [lines, setLines] = useState<Line[]>(() => (locale === "en" ? BOOT_LINES_EN : BOOT_LINES));
  const [input, setInput] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "command" });
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const push = useCallback((text: string, tone?: Line["tone"]) => {
    setLines((prev) => [...prev, { text, tone }]);
  }, []);

  useEffect(() => {
    // el foco se restaura después del render de cada fase
    const id = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => { window.clearTimeout(id); };
  }, [phase, busy]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines, busy]);

  function resetToCommand(message?: string) {
    if (message) push(message, "dim");
    setPhase({ kind: "command" });
    setInput("");
  }

  async function latestTerms() {
    const raw: unknown = await Auth.LatestTerms();
    if (!raw || typeof raw !== "object") return null;
    const t = raw as Record<string, unknown>;
    const versionID = typeof t.id === "string" ? t.id : "";
    const versionRaw = t.version;
    const version = typeof versionRaw === "number" ? versionRaw : typeof versionRaw === "string" ? Number.parseInt(versionRaw, 10) || 0 : 0;
    const body = typeof t.body_md === "string" ? t.body_md : "";
    if (!versionID) return null;
    return { versionID, version, body };
  }

  async function requireTerms(session: Session, next: TermsNext, onReady: () => Promise<void> | void) {
    let info: Awaited<ReturnType<typeof latestTerms>> = null;
    try {
      info = await latestTerms();
    } catch {
      await onReady();
      return;
    }
    if (!info) {
      await onReady();
      return;
    }
    let accepted = false;
    try {
      accepted = await Auth.HasAcceptedTerms(info.versionID);
    } catch {
      accepted = false;
    }
    if (accepted) {
      await onReady();
      return;
    }
    push(t(`Terminos v${String(info.version)}. Lee y escribe "accept" para continuar.`, `Terms v${String(info.version)}. Read and type "accept" to continue.`), "dim");
    setPhase({ kind: "terms", session, versionID: info.versionID, version: info.version, body: info.body, next });
  }

  async function enterWorkspace(session: Session) {
    await requireTerms(session, "workspace", () => { onAuthenticated(session); });
  }

  async function afterLogin(res: Awaited<ReturnType<typeof Auth.Login>>) {
    if (!res) throw new Error("respuesta de login vacia");
    if (res.enrollment_needed) {
      const sess = res.session;
      if (!sess) throw new Error("sesion no disponible");
      push(t("Tu cuenta no tiene TOTP: puedes activarlo desde Ajustes cuando quieras.", "Your account has no TOTP: you can enable it from Settings whenever you want."), "dim");
      await enterWorkspace(sess);
      return;
    }
    if (res.mfa_required) {
      if (!res.factor_id || !res.challenge_id) throw new Error("respuesta MFA incompleta");
      push(t("Ingresa tu codigo TOTP de 6 digitos.", "Enter your 6-digit TOTP code."), "dim");
      setPhase({ kind: "login_totp", factorID: res.factor_id, challengeID: res.challenge_id });
      return;
    }
    if (res.session) {
      push(t("Login correcto.", "Login successful."), "ok");
      await enterWorkspace(res.session);
      return;
    }
    throw new Error("respuesta de login incompleta");
  }

  function beginWelcome(sess: Session) {
    push(t("Bienvenido a SIGCOURSE, operador.", "Welcome to SIGCOURSE, operator."), "ok");
    push(t("Personaliza la interfaz antes de entrar (requiere plan pro):", "Customize the interface before entering (pro plan):"), "dim");
    push(`  ${t("acento:", "accent:")}  ${THEMES.map((th, i) => `${String(i + 1)} ${th.label}`).join("  ")}`, "dim");
    push(`  ${t("fuente:", "font:")}  ${FONTS.map((f, i) => `${String(i + 1)} ${f.label}`).join("  ")}`, "dim");
    push(t('Escribe "acento fuente" (ej: 2 3), o "skip".', 'Type "accent font" (e.g. 2 3), or "skip".'), "dim");
    setPhase({ kind: "welcome", session: sess });
  }

  async function showTermsCommand() {
    try {
      const info = await latestTerms();
      if (!info) {
        push(t("No hay terminos publicados.", "No terms published."), "dim");
        return;
      }
      push(t(`Terminos v${String(info.version)} - usa la rueda para leer; escribe back para volver.`, `Terms v${String(info.version)} - use the wheel to read; type back to return.`), "ok");
      setPhase({ kind: "terms_view", version: info.version, body: info.body });
    } catch (e) {
      push(e instanceof Error ? e.message : String(e), "err");
    }
  }

  async function handle(raw: string) {
    const cmd = raw.trim();
    if (!cmd) return;
    // nunca mostrar contraseñas en el scrollback
    push(`sigcourse@sigkill:~$ ${isPasswordPhase(phase) ? "*".repeat(cmd.length) : cmd}`);
    const lower = cmd.toLowerCase();

    if (lower === "cancelar" || lower === "cancel") {
      try {
        await Auth.ClearSession();
      } catch {
        // la fase local se reinicia igual
      }
      resetToCommand("operacion cancelada.");
      return;
    }

    if (phase.kind === "command") {
      if (lower === "help") {
        (locale === "en" ? HELP_EN : HELP).forEach((l) => { push(l, "dim"); });
        return;
      }
      if (lower === "clear") {
        setLines([]);
        return;
      }
      if (lower === "login") {
        push(t("Apodo o email:", "Nickname or email:"), "dim");
        setPhase({ kind: "login_apodo" });
        return;
      }
      if (lower === "register") {
        push(t("Nombre:", "Name:"), "dim");
        setPhase({ kind: "register_nombre", data: {} });
        return;
      }
      if (lower === "terms") {
        await showTermsCommand();
        return;
      }
      if (lower === "recover") {
        push(t("Recuperacion: pide un reset verificado a un admin SIGKILL.", "Recovery: ask a SIGKILL admin for a verified reset."), "dim");
        push(t("Guarda tu email real: es el unico canal de recuperacion.", "Keep your real email: it is the only recovery channel."), "dim");
        return;
      }
      if (lower.startsWith("reenviar ") || lower.startsWith("resend ")) {
        const email = cmd.slice(cmd.indexOf(" ") + 1).trim();
        setBusy(true);
        try {
          await Auth.ResendConfirmation(email);
          push(t("email de confirmacion reenviado. revisa tambien el spam.", "confirmation email resent. check spam too."), "ok");
        } catch (e) {
          push(e instanceof Error ? e.message : String(e), "err");
        } finally {
          setBusy(false);
        }
        return;
      }
      push(t("Comando no reconocido. Escribe help.", "Unknown command. Type help."), "err");
      return;
    }



    if (phase.kind === "terms_view") {
      if (lower === "back" || lower === "volver" || lower === "q") {
        push(t("volviste al inicio.", "back to the start."), "dim");
        setPhase({ kind: "command" });
      }
      return;
    }

    if (phase.kind === "login_apodo") {
      const parsed = apodoSchema.safeParse(cmd);
      if (!parsed.success) {
        push(parsed.error.issues[0]?.message ?? "apodo invalido", "err");
        return;
      }
      push(`${t("Apodo:", "Nickname:")} ${parsed.data}`, "dim");
      push(t("Contraseña:", "Password:"), "dim");
      setPhase({ kind: "login_password", apodo: parsed.data });
      return;
    }

    if (phase.kind === "login_password") {
      if (cmd.length === 0) {
        push(t("contraseña vacia", "empty password"), "err");
        return;
      }
      setBusy(true);
      try {
        const res = await Auth.Login(phase.apodo, cmd);
        await afterLogin(res);
      } catch (e) {
        push(e instanceof Error ? e.message : String(e), "err");
        resetToCommand("ve a login para reintentar.");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (phase.kind === "login_totp") {
      const parsed = totpSchema.safeParse(cmd);
      if (!parsed.success) {
        push(parsed.error.issues[0]?.message ?? "codigo invalido", "err");
        return;
      }
      setBusy(true);
      try {
        const sess = await Auth.ChallengeAndVerify(phase.factorID, parsed.data);
        if (!sess) throw new Error("codigo TOTP invalido");
        push(t("MFA verificado.", "MFA verified."), "ok");
        await enterWorkspace(sess);
      } catch (e) {
        push(e instanceof Error ? e.message : String(e), "err");
        push(t("Prueba de nuevo con el codigo actual.", "Try again with the current code."), "dim");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (phase.kind === "register_nombre") {
      const parsed = nameSchema.safeParse(cmd);
      if (!parsed.success) {
        push(parsed.error.issues[0]?.message ?? "nombre invalido", "err");
        return;
      }
      setPhase({ kind: "register_apellido", data: { ...phase.data, nombre: parsed.data } });
      push(t("Apellido:", "Last name:"), "dim");
      return;
    }

    if (phase.kind === "register_apellido") {
      const parsed = nameSchema.safeParse(cmd);
      if (!parsed.success) {
        push(parsed.error.issues[0]?.message ?? "apellido invalido", "err");
        return;
      }
      setPhase({ kind: "register_pais", data: { ...phase.data, apellido: parsed.data } });
      push(t("Pais (nombre o codigo ISO, ej: Venezuela, VE):", "Country (name or ISO code, e.g. Venezuela, VE):"), "dim");
      return;
    }

    if (phase.kind === "register_pais") {
      const code = resolveCountry(cmd);
      if (!code) {
        push(t("pais invalido: escribe el nombre o el codigo ISO de 2 letras (ej: Venezuela, VE).", "invalid country: type the name or the 2-letter ISO code (e.g. Venezuela, VE)."), "err");
        return;
      }
      push(`${countryName(code)} (${code})`, "ok");
      setPhase({ kind: "register_idioma", data: { ...phase.data, pais: code } });
      push(t("Idioma de preferencia (ES o EN):", "Preferred language (ES or EN):"), "dim");
      return;
    }

    if (phase.kind === "register_idioma") {
      const v = cmd.trim().toLowerCase();
      const idioma = v.startsWith("es") || v === "spanish" ? "ES" : v.startsWith("en") || v === "english" || v.startsWith("ingl") ? "EN" : "";
      if (!idioma) {
        push(t("idioma invalido: escribe ES o EN.", "invalid language: type ES or EN."), "err");
        return;
      }
      push(`${t("Idioma:", "Language:")} ${idioma}`, "ok");
      setPhase({ kind: "register_apodo", data: { ...phase.data, idioma } });
      push(t("Apodo (minusculas, 3-20: a-z 0-9 _ -):", "Nickname (lowercase, 3-20: a-z 0-9 _ -):"), "dim");
      return;
    }

    if (phase.kind === "register_apodo") {
      const parsed = apodoSchema.safeParse(cmd);
      if (!parsed.success) {
        push(parsed.error.issues[0]?.message ?? "apodo invalido", "err");
        return;
      }
      setBusy(true);
      try {
        const existing = await Auth.ResolveApodo(parsed.data);
        if (existing) {
          push(t("apodo no disponible, elige otro.", "nickname unavailable, pick another."), "err");
          return;
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (!msg.toLowerCase().includes("no encontrado")) {
          push(`${t("no se pudo verificar el apodo:", "could not verify nickname:")} ${msg}`, "err");
          return;
        }
      } finally {
        setBusy(false);
      }
      push(`Apodo: ${parsed.data}`, "ok");
      setPhase({ kind: "register_email", data: { ...phase.data, apodo: parsed.data } });
      push(t("Email real (necesario para recuperar la cuenta si pierdes el TOTP):", "Real email (needed to recover your account if you lose TOTP):"), "dim");
      return;
    }

    if (phase.kind === "register_email") {
      const parsed = emailSchema.safeParse(cmd);
      if (!parsed.success) {
        push(parsed.error.issues[0]?.message ?? "email invalido", "err");
        return;
      }
      push(t("Tus intereses arman tu ruta de estudio:", "Your interests build your study path:"), "dim");
      CATEGORIES.forEach((c, i) => {
        push(`  ${String(i + 1).padStart(2, "0")}. ${categoryLabel(c)}`, "dim");
      });
      push(t(`Elige hasta ${String(MAX_INTERESTS)} (ej: 1,3,5):`, `Pick up to ${String(MAX_INTERESTS)} (e.g. 1,3,5):`), "dim");
      setPhase({ kind: "register_intereses", data: { ...phase.data, email: parsed.data } });
      return;
    }

    if (phase.kind === "register_intereses") {
      const picked = parseInterests(cmd);
      if (!picked) {
        push(t(`seleccion invalida: numeros 1-${String(CATEGORIES.length)} separados por coma, hasta ${String(MAX_INTERESTS)}.`, `invalid selection: numbers 1-${String(CATEGORIES.length)} comma-separated, up to ${String(MAX_INTERESTS)}.`), "err");
        return;
      }
      push(`${t("Intereses:", "Interests:")} ${picked.join(", ")}`, "ok");
      setPhase({ kind: "register_password", data: { ...phase.data, intereses: picked } });
      push(t("Contraseña (minimo 10, con letras y numeros):", "Password (min 10, letters and numbers):"), "dim");
      return;
    }

    if (phase.kind === "register_password") {
      const parsed = passwordSchema.safeParse(cmd);
      if (!parsed.success) {
        push(parsed.error.issues[0]?.message ?? "contraseña invalida", "err");
        push(`${t("fuerza:", "strength:")} ${locale === "en" ? ["very weak", "weak", "ok", "strong", "very strong"][passwordScore(cmd).score] ?? "" : passwordScore(cmd).label}`, "dim");
        return;
      }
      setPhase({ kind: "register_password_confirm", data: phase.data, password: parsed.data });
      push(t("Repite la contraseña:", "Repeat the password:"), "dim");
      return;
    }

    if (phase.kind === "register_password_confirm") {
      if (cmd !== phase.password) {
        push(t("las contraseñas no coinciden. Prueba otra vez:", "passwords do not match. Try again:"), "err");
        return;
      }
      setBusy(true);
      try {
        const sess = await Auth.Register(
          phase.data.nombre ?? "",
          phase.data.apellido ?? "",
          phase.data.pais ?? "",
          phase.data.apodo ?? "",
          phase.data.email ?? "",
          phase.data.idioma ?? "",
          phase.data.intereses ?? [],
          phase.password,
        );
        if (!sess) throw new Error("registro fallido");
        push(t("Cuenta creada.", "Account created."), "ok");
        await requireTerms(sess, "welcome", () => { beginWelcome(sess); });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        push(msg, "err");
        if (msg.toLowerCase().includes("confirma tu email")) {
          push(t("si no llego, escribe: reenviar <email>", "if it did not arrive, type: resend <email>"), "dim");
        }
        resetToCommand("corrige el dato y vuelve a intentar con register.");
      } finally {
        setBusy(false);
      }
      return;
    }




    switch (phase.kind) {
      case "terms": {
      if (lower !== "accept" && lower !== "acepto") {
        push(t('escribe "accept" para aceptar los terminos.', 'type "accept" to accept the terms.'), "err");
        return;
      }
      setBusy(true);
      try {
        try {
          await Auth.AcceptTerms(phase.versionID, "0.1.0");
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          const ignorable = msg.toLowerCase().includes("duplicate") || msg.toLowerCase().includes("already");
          if (!ignorable) throw e;
        }
        push(t("Terminos aceptados.", "Terms accepted."), "ok");
        try {
          await MetricsAPI.SetConsent("analytics", true);
        } catch {
          // el consentimiento no bloquea el login
        }
        if (phase.next === "welcome") {
          beginWelcome(phase.session);
        } else {
          onAuthenticated(phase.session);
        }
      } catch (e) {
        push(e instanceof Error ? e.message : String(e), "err");
      } finally {
        setBusy(false);
      }
      return;
      }
      case "welcome": {
      if (lower === "skip" || lower === "salir") {
        onAuthenticated(phase.session);
        return;
      }
      const nums = cmd.trim().split(/[ ,]+/).map((n) => Number.parseInt(n, 10));
      const accent = THEMES[(nums[0] ?? 0) - 1];
      const font = FONTS[(nums[1] ?? 0) - 1];
      if (!accent || !font) {
        push(t("opcion invalida: dos numeros (acento fuente) o skip.", "invalid option: two numbers (accent font) or skip."), "err");
        return;
      }
      let paid = false;
      try {
        const plan = await PlansAPI.MyPlan();
        paid = plan !== null && plan.slug !== "free";
      } catch {
        paid = false;
      }
      if (!paid) {
        push(t("la personalizacion requiere plan pro. Puedes configurarla desde Planes despues de entrar.", "customization requires the pro plan. You can set it from Plans after entering."), "err");
        return;
      }
      const colors = applyColors({ primary: accent.primary, bg: storedColors().bg });
      applyFont(font.id);
      push(t(`Listo: acento ${accent.label} (${colors.primary}), fuente ${font.label}.`, `Done: accent ${accent.label} (${colors.primary}), font ${font.label}.`), "ok");
      onAuthenticated(phase.session);
      return;
      }
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const value = input;
    setInput("");
    if (phase.kind === "command" && value.trim() !== "") {
      setHistory((prev) => [...prev, value.trim()].slice(-100));
      setHistoryIndex(-1);
    }
    await handle(value);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape" && !busy) {
      e.preventDefault();
      void Auth.ClearSession().catch(() => undefined);
      resetToCommand("entrada cancelada.");
      return;
    }
    if (phase.kind !== "command" || history.length === 0) return;
    if (e.key === "ArrowUp") {
      e.preventDefault();
      const next = Math.min(historyIndex + 1, history.length - 1);
      setHistoryIndex(next);
      setInput(history[history.length - 1 - next] ?? "");
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = historyIndex - 1;
      setHistoryIndex(next);
      setInput(next < 0 ? "" : history[history.length - 1 - next] ?? "");
    }
  }

  async function quickCommand(cmd: string) {
    if (phase.kind !== "command" || busy) return;
    await handle(cmd);
  }

  const label = (locale === "en" ? STEP_LABEL_EN : STEP_LABEL)[phase.kind] ?? t("listo", "ready");
  const bootCount = BOOT_LINES.length;

  return (
    <div
      className="h-full flex flex-col bg-bg text-text font-mono"
      onClick={() => { inputRef.current?.focus(); }}
    >
      <div className="border-b border-dim/60 px-4 py-1.5 text-[11px] text-dim flex justify-between gap-3">
        <span className="truncate">┌─[ SIGCOURSE / {t("acceso", "access")} ]─┐</span>
        <span className={phase.kind === "command" ? "text-dim" : "text-primary"}>{label}</span>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-3 space-y-0.5">
        {lines.map((l, i) => (
          <p
            key={i}
            className={
              (l.tone === "err" ? "text-danger whitespace-pre-wrap" :
              l.tone === "ok" ? "text-primary whitespace-pre-wrap term-glow" :
              l.tone === "dim" ? "text-dim whitespace-pre-wrap" :
              "text-text whitespace-pre-wrap") + " term-line"
            }
            style={i < bootCount ? { animationDelay: `${String(Math.min(i, 24) * 26)}ms` } : undefined}
          >
            {l.text}
          </p>
        ))}

        {phase.kind === "terms_view" ? (
          <div className="my-2 border border-dim/60 bg-black/60 p-2 max-h-[55vh] overflow-y-auto text-[11px]">
            <TermsView body={phase.body} />
          </div>
        ) : null}

        {phase.kind === "terms" && phase.body ? (
          <div className="my-2 border border-dim/60 bg-black/60 p-2 max-h-40 overflow-y-auto text-[11px]">
            <TermsView body={phase.body} />
          </div>
        ) : null}

        {busy ? <p className="text-primary animate-pulse">█ procesando...</p> : null}
      </div>

      {phase.kind === "command" ? (
        <div className="px-4 pb-1 flex flex-wrap items-center gap-2 text-[10px]">
          <span className="text-dim/70">{t("acceso rapido:", "quick access:")}</span>
          <button type="button" className="text-primary hover:underline" onClick={() => { void quickCommand("login"); }}>[ login ]</button>
          <button type="button" className="text-primary hover:underline" onClick={() => { void quickCommand("register"); }}>[ register ]</button>
          <button type="button" className="text-dim hover:text-primary" onClick={() => { void quickCommand("help"); }}>[ help ]</button>
          <button type="button" className="text-dim hover:text-primary" onClick={() => { void quickCommand("terms"); }}>[ terms ]</button>
        </div>
      ) : null}

      <form onSubmit={(e) => { void onSubmit(e); }} className="border-t border-dim/60 px-4 py-2 flex items-center gap-2">
        <span className="text-primary text-xs shrink-0">sigcourse@sigkill:~$</span>
        <input
          ref={inputRef}
          autoFocus
          value={input}
          onChange={(e) => { setInput(e.target.value); }}
          onKeyDown={onKeyDown}
          disabled={busy}
          className="flex-1 min-w-0 bg-transparent outline-none text-xs text-text placeholder:text-dim/50"
          placeholder={locale === "en" ? phasePlaceholderEn(phase) : phasePlaceholder(phase)}
          type={isPasswordPhase(phase) ? "password" : "text"}
          inputMode={phase.kind === "login_totp" ? "numeric" : "text"}
          autoComplete="off"
          spellCheck={false}
        />
        <span className="w-2 h-4 bg-primary term-cursor" />
      </form>
    </div>
  );
}
