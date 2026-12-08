import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { LocaleContext, storedLocale } from "./locale";
import type { Locale } from "./locale";

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(storedLocale);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    try {
      localStorage.setItem("sigcourse.locale", l);
    } catch {
      // persistencia best-effort
    }
  }, []);

  const t = useCallback((es: string, en: string) => (locale === "en" ? en : es), [locale]);
  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}
