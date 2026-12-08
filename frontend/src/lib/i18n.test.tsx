import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { LocaleProvider } from "./i18n";
import { useLocale } from "./locale";

function Probe() {
  const { locale, setLocale, t } = useLocale();
  return (
    <div>
      <p>{t("hola", "hello")} ({locale})</p>
      <button type="button" onClick={() => { setLocale(locale === "en" ? "es" : "en"); }}>switch</button>
    </div>
  );
}

beforeEach(() => {
  localStorage.clear();
});

describe("LocaleProvider", () => {
  it("cambia el idioma y lo persiste", () => {
    render(<LocaleProvider><Probe /></LocaleProvider>);
    expect(screen.getByText("hola (es)")).toBeInTheDocument();
    fireEvent.click(screen.getByText("switch"));
    expect(screen.getByText("hello (en)")).toBeInTheDocument();
    expect(localStorage.getItem("sigcourse.locale")).toBe("en");
    expect(document.documentElement.lang).toBe("en");
  });
});
