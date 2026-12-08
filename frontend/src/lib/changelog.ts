/** Notas de versión incluidas en el binario, como respaldo del changelog. */

export interface ChangelogEntry {
  version: string;
  date: string;
  es: string[];
  en: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: "0.2.0",
    date: "2026-12-08",
    es: [
      "menciones @usuario en el chat: aviso dentro de la app, sonido y canal donde te nombraron",
      "sección Anuncios (hackathons, eventos, noticias) publicada por el admin",
      "roles mod/admin: moderación del chat (/mute, /kick, /ban, /aviso, /clear, /del) y avisos globales en pantalla",
      "nombre neon para usuarios PRO con color e intensidad ajustables, y etiqueta pro en acento, fondo y efectos",
      "nuevos fondos: scanlines CRT, aurora, circuito y brasas",
      "instrucciones de pago PRO con asunto, usuario, captura con referencia e ID de Binance",
      "términos v5",
      "certificados con fondo de circuitos y QR verde sobre negro",
      "títulos de curso sin la numeración del origen",
      "el changelog se cierra con x, clic fuera o Esc",
    ],
    en: [
      "@user mentions in chat: in-app notice, sound and the channel where you were named",
      "Announcements section (hackathons, events, news) posted by admins",
      "mod/admin roles: chat moderation (/mute, /kick, /ban, /aviso, /clear, /del) and global on-screen announcements",
      "neon name for PRO users with adjustable color and intensity, and a pro tag on accent, background and effects",
      "new backgrounds: CRT scanlines, aurora, circuit and embers",
      "updated PRO payment instructions with subject, username, screenshot with reference and Binance ID",
      "terms v5",
      "certificates with a circuit background and green-on-black QR",
      "course titles without the source numbering",
      "the changelog closes with x, click outside or Esc",
    ],
  },
  {
    version: "0.1.0",
    date: "2026-12-07",
    es: ["primera versión: catálogo de cursos, progreso, certificados, chat y planes"],
    en: ["first release: course catalog, progress, certificates, chat and plans"],
  },
];

/** Notas locales de una versión (vacío si no está en el changelog). */
export function notesFor(version: string, locale: "es" | "en"): string {
  const v = version.trim().replace(/^v/i, "");
  const entry = CHANGELOG.find((e) => e.version === v);
  if (!entry) return "";
  const lines = (locale === "en" ? entry.en : entry.es).map((line) => `· ${line}`);
  return `${lines.join("\n")}\n\nv${entry.version} · ${entry.date}`;
}
