import { useCallback, useEffect, useRef, useState } from "react";
import type { Status } from "../../bindings/github.com/sigkill/sigcourse/internal/proxy/models";

export interface ProgressReport {
  kind: string;
  positionS: number;
  durationS: number;
}

const RATES = [1, 1.25, 1.5, 2, 0.75];

function fmt(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const s = Math.floor(sec % 60);
  const m = Math.floor((sec / 60) % 60);
  const h = Math.floor(sec / 3600);
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${String(h)}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function VideoPlayer({
  src,
  title,
  startAt = 0,
  onProgress,
  download,
}: {
  src: string;
  title: string;
  startAt?: number;
  onProgress?: (p: ProgressReport) => void;
  download?: Status | null;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const lastSent = useRef(0);
  const wantPlay = useRef(false);
  const onProgressRef = useRef(onProgress);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [error, setError] = useState<string | null>(null);

  // el callback del padre puede cambiar en cada render; no debe reiniciar el efecto
  useEffect(() => {
    onProgressRef.current = onProgress;
  }, [onProgress]);

  const report = useCallback((kind: string, force = false) => {
    const v = videoRef.current;
    const cb = onProgressRef.current;
    if (!v || !cb) return;
    const pos = Math.max(0, Math.floor(v.currentTime));
    const dur = Math.max(0, Math.floor(Number.isFinite(v.duration) ? v.duration : 0));
    if (!force && Math.abs(pos - lastSent.current) < 15) return;
    lastSent.current = pos;
    cb({ kind, positionS: pos, durationS: dur });
  }, []);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    setError(null);
    setCurrent(0);
    setDuration(0);
    setPlaying(false);
    setWaiting(false);
    lastSent.current = 0;

    // si el webview no puede decodificar el video se queda en readyState 0
    const stall = window.setTimeout(() => {
      if (v.readyState === 0) {
        setError("el video no cargó. pueden faltar codecs de gstreamer (gst-plugins-good / gst-libav).");
      }
    }, 10000);

    function onLoaded() {
      if (!v) return;
      window.clearTimeout(stall);
      setDuration(v.duration);
      if (startAt > 0 && startAt < v.duration - 3) v.currentTime = startAt;
      report("video_started", true);
    }
    function onTime() {
      if (!v) return;
      setCurrent(v.currentTime);
      report("video_progress");
    }
    function onPlaying() { wantPlay.current = false; setPlaying(true); setWaiting(false); }
    function onWaiting() { setWaiting(true); }
    function onPause() { setPlaying(false); setWaiting(false); report("video_paused", true); }
    function onEnded() { setPlaying(false); report("video_completed", true); }
    function onSeeked() { report("video_seeked", true); }
    function onError() { wantPlay.current = false; setError("no se pudo cargar el video"); }
    function onCanPlay() {
      const el = videoRef.current;
      if (wantPlay.current && el) tryPlay(el);
    }

    v.addEventListener("loadedmetadata", onLoaded);
    v.addEventListener("timeupdate", onTime);
    v.addEventListener("playing", onPlaying);
    v.addEventListener("waiting", onWaiting);
    v.addEventListener("pause", onPause);
    v.addEventListener("ended", onEnded);
    v.addEventListener("seeked", onSeeked);
    v.addEventListener("error", onError);
    v.addEventListener("canplay", onCanPlay);
    return () => {
      window.clearTimeout(stall);
      v.removeEventListener("loadedmetadata", onLoaded);
      v.removeEventListener("timeupdate", onTime);
      v.removeEventListener("playing", onPlaying);
      v.removeEventListener("waiting", onWaiting);
      v.removeEventListener("pause", onPause);
      v.removeEventListener("ended", onEnded);
      v.removeEventListener("seeked", onSeeked);
      v.removeEventListener("error", onError);
      v.removeEventListener("canplay", onCanPlay);
    };
  }, [src, startAt, report]);

  function tryPlay(v: HTMLVideoElement) {
    const result = v.play() as Promise<void> | undefined;
    if (!result) {
      setWaiting(false);
      return;
    }
    void result
      .then(() => {
        wantPlay.current = false;
        setWaiting(false);
      })
      .catch((err: unknown) => {
        // si todavía no hay datos suficientes, esperamos canplay y reintentamos
        if (v.readyState < 3) {
          setWaiting(true);
          return;
        }
        wantPlay.current = false;
        setWaiting(false);
        const name =
          typeof err === "object" && err !== null && "name" in err && typeof err.name === "string"
            ? err.name
            : "";
        setError(`no se pudo reproducir${name ? ` (${name})` : ""}`);
      });
  }

  function toggle() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      wantPlay.current = true;
      setWaiting(true);
      tryPlay(v);
    } else {
      wantPlay.current = false;
      v.pause();
      setPlaying(false);
      setWaiting(false);
    }
  }

  // si el video queda esperando datos demasiado tiempo, avisar en vez de colgarse
  useEffect(() => {
    if (!waiting) return;
    const id = window.setTimeout(() => {
      const v = videoRef.current;
      const descargando = download ? !download.done && download.loaded < download.total : false;
      if (v?.currentTime === 0 && v.readyState < 3 && !descargando) {
        setError("el video no avanza. revisa la conexión o los codecs de gstreamer.");
      }
    }, 20000);
    return () => { window.clearTimeout(id); };
  }, [waiting, download]);

  function seek(value: number) {
    const v = videoRef.current;
    if (!v) return;
    const target = Math.min(duration || value, Math.max(0, value));
    v.currentTime = target;
    setCurrent(target);
    setWaiting(true);
  }

  function changeVolume(value: number) {
    const v = videoRef.current;
    if (!v) return;
    v.volume = value;
    v.muted = value === 0;
    setVolume(value);
    setMuted(value === 0);
  }

  function toggleMute() {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  }

  function cycleRate() {
    const v = videoRef.current;
    if (!v) return;
    const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length] ?? 1;
    v.playbackRate = next;
    setRate(next);
  }

  function fullscreen() {
    const el = boxRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void el.requestFullscreen().catch(() => { setError("pantalla completa no disponible"); });
    }
  }

  function onKey(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === " " || e.key === "k") {
      e.preventDefault();
      toggle();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      seek(Math.min(duration, current + 5));
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      seek(Math.max(0, current - 5));
    } else if (e.key === "m") {
      toggleMute();
    }
  }

  const pct = duration > 0 ? (current / duration) * 100 : 0;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-[10px]">
        <span className="text-primary truncate">{title}</span>
        <span className="text-dim shrink-0">{fmt(current)} / {fmt(duration)}</span>
      </div>
      <div
        ref={boxRef}
        tabIndex={0}
        onKeyDown={onKey}
        className="relative aspect-video border border-dim/50 bg-black outline-none focus:border-primary/70"
      >
        <video
          ref={videoRef}
          src={src}
          className="w-full h-full"
          playsInline
          preload="metadata"
        />
        {error ? (
          <div className="absolute inset-0 flex items-center justify-center bg-black/80">
            <p className="text-danger text-xs">{error}</p>
          </div>
        ) : null}
        {waiting && !error ? (
          <div className="absolute inset-0 flex items-center justify-center bg-black/60">
            <div className="text-center space-y-1">
              <p className="text-primary text-xs animate-pulse">cargando video...</p>
              {download && download.total > 0 ? (
                <p className="text-dim text-[10px]">
                  descargando {Math.floor((download.loaded / download.total) * 100)}% (
                  {Math.floor(download.loaded / (1024 * 1024))} / {Math.floor(download.total / (1024 * 1024))} MB)
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
        {!playing && !waiting && !error ? (
          <button
            type="button"
            aria-label="reproducir video"
            className="absolute inset-0 flex items-center justify-center text-primary text-4xl bg-black/30 hover:bg-black/10"
            onClick={toggle}
          >
            ▶
          </button>
        ) : null}
      </div>
      <div className="flex items-center gap-2 text-[10px]">
        <button type="button" className="text-primary w-6 text-center" onClick={toggle} aria-label={playing ? "pausar" : "reproducir"}>
          {waiting ? "…" : playing ? "❚❚" : "▶"}
        </button>
        <button type="button" className="text-dim hover:text-primary" onClick={() => { seek(current - 10); }} aria-label="retroceder 10 segundos">
          -10s
        </button>
        <button type="button" className="text-dim hover:text-primary" onClick={() => { seek(current + 10); }} aria-label="adelantar 10 segundos">
          +10s
        </button>
        <div className="relative flex-1 h-4 flex items-center group">
          <div className="absolute left-0 right-0 h-1 bg-dim/30" />
          <div className="absolute left-0 h-1 bg-primary/60" style={{ width: `${String(pct)}%` }} />
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={1}
            value={current}
            aria-label="posicion del video"
            onChange={(e) => { seek(Number(e.target.value)); }}
            className="term-range relative w-full h-4 cursor-pointer"
          />
        </div>
        <button type="button" className="text-dim hover:text-primary w-10" onClick={cycleRate} aria-label="velocidad">
          {rate}x
        </button>
        <button type="button" className="text-dim hover:text-primary w-8" onClick={toggleMute} aria-label={muted ? "activar sonido" : "silenciar"}>
          {muted ? "mudo" : "vol"}
        </button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={muted ? 0 : volume}
          aria-label="volumen"
          onChange={(e) => { changeVolume(Number(e.target.value)); }}
          className="w-16 accent-[rgb(var(--primary))]"
        />
        <button type="button" className="text-dim hover:text-primary" onClick={fullscreen} aria-label="pantalla completa">
          [ ]
        </button>
      </div>
    </div>
  );
}
