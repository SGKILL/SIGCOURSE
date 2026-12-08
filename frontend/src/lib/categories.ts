import { categoryLabel } from "./labels";

// Categorías del catálogo. Deben coincidir con los valores de courses.category.
export const CATEGORIES = [
  "Blue Team",
  "Cloud",
  "Forensics",
  "General",
  "Linux",
  "Malware",
  "Network Security",
  "Programming",
  "Red Team",
  "Web Security",
] as const;

export type Category = (typeof CATEGORIES)[number];

export const MAX_INTERESTS = 5;

/**
 * Interpreta la selección de intereses escrita en la terminal.
 * Acepta números (1..10), nombres de categoría, separados por coma o espacio,
 * o "todas". Devuelve null si la entrada es inválida.
 */
export function parseInterests(raw: string): string[] | null {
  const value = raw.trim().toLowerCase();
  if (!value) return null;
  if (value === "todas" || value === "all") return [...CATEGORIES];
  const parts = value.split(",").map((p) => p.trim()).filter(Boolean);
  const picked: string[] = [];
  const add = (match: string | undefined): boolean => {
    if (!match) return false;
    if (!picked.includes(match)) picked.push(match);
    return true;
  };
  for (const part of parts) {
    if (/^\d+(\s+\d+)*$/.test(part)) {
      for (const num of part.split(/\s+/)) {
        const n = Number(num);
        if (!Number.isInteger(n) || n < 1 || n > CATEGORIES.length) return null;
        add(CATEGORIES[n - 1]);
      }
      continue;
    }
    if (!add(CATEGORIES.find((c) => c.toLowerCase() === part))) return null;
  }
  if (picked.length === 0 || picked.length > MAX_INTERESTS) return null;
  return picked;
}

export function interestsLabel(interests: string[], locale: "es" | "en" = "es"): string {
  if (interests.length === 0) return locale === "en" ? "no interests" : "sin intereses";
  return interests.map((i) => categoryLabel(i, locale)).join(" + ");
}
