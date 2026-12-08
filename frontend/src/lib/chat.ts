export interface ChatMsg {
  role: "user" | "assistant";
  content: string;
}

export interface QuickAnswer {
  id: string;
  question: string;
  answer: string;
  question_en?: string;
  answer_en?: string;
}

export function quickText(qa: QuickAnswer, locale: "es" | "en"): { question: string; answer: string } {
  if (locale === "en") {
    return { question: qa.question_en ?? qa.question, answer: qa.answer_en ?? qa.answer };
  }
  return { question: qa.question, answer: qa.answer };
}

/** Respuestas armadas: funcionan siempre, sin modelo ni Ollama. */
export const QUICK_ANSWERS: QuickAnswer[] = [
  {
    id: "inscribir",
    question: "como me inscribo a un curso?",
    answer: "Abre el catalogo, elige un curso y toca inscribirme. Lo vas a encontrar despues en MIS CURSOS. Si te arrepientes puedes darte de baja desde ahi.",
  },
  {
    id: "progreso",
    question: "como veo mi progreso?",
    answer: "Cada curso muestra tu avance en el indice de lecciones. Las lecciones completadas quedan marcadas con un check.",
    answer_en: "Each course shows your progress in the lesson index. Completed lessons are marked with a check.",
  },
  {
    id: "video",
    question: "el video no carga, que hago?",
    answer: "Primero espera unos segundos: el video se descarga desde el origen y puede tardar. Si sigue sin cargar, puede faltar un codec de GStreamer (gst-plugins-good / gst-libav). El resto de la app funciona igual.",
    answer_en: "First wait a few seconds: the video downloads from the origin and can take a while. If it still does not load, a GStreamer codec may be missing (gst-plugins-good / gst-libav). The rest of the app keeps working.",
  },
  {
    id: "tema",
    question: "como cambio los colores?",
    answer: "En AJUSTES eliges acento y fondo; fuentes y efectos estan en PLANES. Se guarda en este equipo.",
    answer_en: "In SETTINGS you pick accent and background; fonts and effects are in PLANS. It is saved on this device.",
  },
  {
    id: "privacidad",
    question: "que datos se guardan?",
    answer: "Solo tus datos de cuenta e interacciones (inscripciones, progreso de lecciones) en tu propio Supabase. No hay telemetria de terceros.",
    answer_en: "Only your account data and interactions (enrollments, lesson progress) in your own Supabase. There is no third-party telemetry.",
  },
  {
    id: "totp",
    question: "perdi mi TOTP, que hago?",
    answer: "La recuperacion es por email: pide un reset a un admin de SIGKILL. Guarda un email real, es el unico canal de recuperacion.",
    answer_en: "Recovery is by email: ask a SIGKILL admin for a reset. Keep a real email, it is the only recovery channel.",
  },
  {
    id: "planes",
    question: "que incluyen los planes?",
    answer: "Gratis: catalogo, progreso y chat general. Pro: fuentes y colores personalizados y todos los canales. Elite: tutorias 1:1. Los detalles estan en PLANES.",
    answer_en: "Free: catalog, progress and general chat. Pro: custom fonts and colors and all channels. Elite: 1:1 tutoring. Details are in PLANS.",
  },
];

export function quickAnswer(id: string): QuickAnswer | null {
  return QUICK_ANSWERS.find((q) => q.id === id) ?? null;
}
