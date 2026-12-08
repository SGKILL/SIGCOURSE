import { useEffect, useState } from "react";
import type { Session } from "../bindings/github.com/sigkill/sigcourse/internal/auth/models";
import { isBlockedShortcut } from "./lib/shortcuts";
import { LocaleProvider } from "./lib/i18n";
import { ensureRadio } from "./lib/radio";
import { playClick, playKey } from "./lib/sound";
import { TerminalLogin } from "./components/TerminalLogin";
import { Workspace } from "./components/Workspace";

export function App() {
  const [session, setSession] = useState<Session | null>(null);

  // sonidos sintetizados (opt-in desde Ajustes)
  useEffect(() => {
    function onClick() {
      playClick();
      // La radio solo se reintenta después del login: en la pantalla de
      // acceso no debe sonar nada.
      if (session) ensureRadio();
    }
    function onKey(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      playKey();
    }
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [session]);

  // sin menú contextual ni atajos de devtools dentro del webview
  useEffect(() => {
    function onContext(e: MouseEvent) {
      e.preventDefault();
    }
    function onKey(e: KeyboardEvent) {
      if (isBlockedShortcut(e)) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
    document.addEventListener("contextmenu", onContext);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("contextmenu", onContext);
      document.removeEventListener("keydown", onKey, true);
    };
  }, []);

  return (
    <LocaleProvider>
      <div className="h-full bg-bg text-text">
      {session ? (
        <Workspace
          session={session}
          onLogout={() => { setSession(null); }}
          onSessionChange={(s) => { setSession(s); }}
        />
      ) : (
        <TerminalLogin onAuthenticated={(s) => { setSession(s); }} />
      )}
      </div>
    </LocaleProvider>
  );
}
