import { createContext, useContext } from "react";

export type Locale = "es" | "en";

const KEY = "sigcourse.locale";

export function storedLocale(): Locale {
  try {
    return localStorage.getItem(KEY) === "en" ? "en" : "es";
  } catch {
    return "es";
  }
}

export interface LocaleCtx {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (es: string, en: string) => string;
}

export const LocaleContext = createContext<LocaleCtx>({
  locale: "es",
  setLocale: () => undefined,
  t: (es) => es,
});

export function useLocale(): LocaleCtx {
  return useContext(LocaleContext);
}
