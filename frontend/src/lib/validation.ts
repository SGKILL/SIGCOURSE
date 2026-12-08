import { z } from "zod";

// ISO 3166-1 alpha-2. Los nombres se resuelven con Intl.DisplayNames.
export const COUNTRY_CODES = [
  "AD", "AE", "AF", "AG", "AI", "AL", "AM", "AO", "AQ", "AR", "AS", "AT", "AU", "AW", "AX", "AZ",
  "BA", "BB", "BD", "BE", "BF", "BG", "BH", "BI", "BJ", "BL", "BM", "BN", "BO", "BQ", "BR", "BS",
  "BT", "BV", "BW", "BY", "BZ", "CA", "CC", "CD", "CF", "CG", "CH", "CI", "CK", "CL", "CM", "CN",
  "CO", "CR", "CU", "CV", "CW", "CX", "CY", "CZ", "DE", "DJ", "DK", "DM", "DO", "DZ", "EC", "EE",
  "EG", "EH", "ER", "ES", "ET", "FI", "FJ", "FK", "FM", "FO", "FR", "GA", "GB", "GD", "GE", "GF",
  "GG", "GH", "GI", "GL", "GM", "GN", "GP", "GQ", "GR", "GS", "GT", "GU", "GW", "GY", "HK", "HM",
  "HN", "HR", "HT", "HU", "ID", "IE", "IL", "IM", "IN", "IO", "IQ", "IR", "IS", "IT", "JE", "JM",
  "JO", "JP", "KE", "KG", "KH", "KI", "KM", "KN", "KP", "KR", "KW", "KY", "KZ", "LA", "LB", "LC",
  "LI", "LK", "LR", "LS", "LT", "LU", "LV", "LY", "MA", "MC", "MD", "ME", "MF", "MG", "MH", "MK",
  "ML", "MM", "MN", "MO", "MP", "MQ", "MR", "MS", "MT", "MU", "MV", "MW", "MX", "MY", "MZ", "NA",
  "NC", "NE", "NF", "NG", "NI", "NL", "NO", "NP", "NR", "NU", "NZ", "OM", "PA", "PE", "PF", "PG",
  "PH", "PK", "PL", "PM", "PN", "PR", "PS", "PT", "PW", "PY", "QA", "RE", "RO", "RS", "RU", "RW",
  "SA", "SB", "SC", "SD", "SE", "SG", "SH", "SI", "SJ", "SK", "SL", "SM", "SN", "SO", "SR", "SS",
  "ST", "SV", "SX", "SY", "SZ", "TC", "TD", "TF", "TG", "TH", "TJ", "TK", "TL", "TM", "TN", "TO",
  "TR", "TT", "TV", "TW", "TZ", "UA", "UG", "UM", "US", "UY", "UZ", "VA", "VC", "VE", "VG", "VI",
  "VN", "VU", "WF", "WS", "YE", "YT", "ZA", "ZM", "ZW",
] as const;

const COUNTRY_SET = new Set<string>(COUNTRY_CODES);

export const nameSchema = z
  .string()
  .trim()
  .min(2, "minimo 2 caracteres")
  .max(60, "maximo 60 caracteres")
  .regex(/^[\p{L}][\p{L} '.-]{1,59}$/u, "solo letras, espacios, apostrofe, punto o guion");

export const apodoSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_-]{3,20}$/, "apodo invalido: 3-20 caracteres, a-z 0-9 _ -");

export const countrySchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine((v) => COUNTRY_SET.has(v), "pais invalido: usa el codigo ISO de 2 letras (ej: VE)");

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "email demasiado largo")
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, "email invalido");

export const totpSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "el codigo TOTP tiene 6 digitos");

export function passwordScore(password: string): { score: number; label: string } {
  let score = 0;
  if (password.length >= 10) score++;
  if (password.length >= 14) score++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;
  const capped = Math.min(score, 4);
  const labels = ["muy debil", "debil", "aceptable", "fuerte", "muy fuerte"];
  return { score: capped, label: labels[capped] ?? "debil" };
}

export const passwordSchema = z
  .string()
  .min(10, "minimo 10 caracteres")
  .max(128, "maximo 128 caracteres")
  .refine((v) => /[A-Za-z]/.test(v), "inclui al menos una letra")
  .refine((v) => /\d/.test(v), "inclui al menos un numero")
  .refine((v) => passwordScore(v).score >= 3, "contraseña demasiado debil: usa mayusculas, numeros o simbolos");

/** Acepta código ISO ("VE") o nombre de país ("Venezuela"). */
export function resolveCountry(raw: string): string | null {
  const value = raw.trim();
  if (/^[a-zA-Z]{2}$/.test(value)) {
    const code = value.toUpperCase();
    return COUNTRY_SET.has(code) ? code : null;
  }
  const target = value.toLowerCase();
  if (target === "") return null;
  for (const code of COUNTRY_CODES) {
    if (countryName(code).toLowerCase() === target) return code;
  }
  return null;
}

export function countryName(code: string): string {
  try {
    const display = new Intl.DisplayNames(["es"], { type: "region" });
    return display.of(code) ?? code;
  } catch {
    return code;
  }
}

export const TOTP_HELP = "codigo de 6 digitos de tu app autenticadora";
export const PASSWORD_HINT = "minimo 10 caracteres, con letras y numeros";
