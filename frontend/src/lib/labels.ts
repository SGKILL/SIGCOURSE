export type Locale = "es" | "en";

const CATEGORY_ES: Record<string, string> = {
  "Blue Team": "Equipo Azul",
  Cloud: "Nube",
  Forensics: "Forense",
  General: "General",
  Linux: "Linux",
  Malware: "Malware",
  "Network Security": "Seguridad de Redes",
  Programming: "Programacion",
  "Red Team": "Equipo Rojo",
  "Web Security": "Seguridad Web",
};

const DIFFICULTY_ES: Record<string, string> = {
  beginner: "principiante",
  intermediate: "intermedio",
  advanced: "avanzado",
};

const LANG_ES: Record<string, string> = { ES: "Español", EN: "Ingles" };
const LANG_EN: Record<string, string> = { ES: "Spanish", EN: "English" };

/** Etiqueta visible de una categoría (el valor en DB sigue en inglés). */
export function categoryLabel(value: string, locale: Locale = "es"): string {
  if (locale === "en") return value;
  return CATEGORY_ES[value] ?? value;
}

export function difficultyLabel(value: string, locale: Locale = "es"): string {
  if (locale === "en") return value;
  return DIFFICULTY_ES[value.toLowerCase()] ?? value;
}

export function langLabel(value: string, locale: Locale = "es"): string {
  const key = value.toUpperCase();
  const dict = locale === "es" ? LANG_ES : LANG_EN;
  return dict[key] ?? value;
}
