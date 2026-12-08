import { fireEvent, render } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { VideoPlayer } from "./VideoPlayer";

const playMock = vi.fn().mockResolvedValue(undefined);
const pauseMock = vi.fn();

beforeAll(() => {
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    configurable: true,
    value: playMock,
  });
  Object.defineProperty(HTMLMediaElement.prototype, "pause", {
    configurable: true,
    value: pauseMock,
  });
});

function media(container: HTMLElement): HTMLVideoElement {
  const video = container.querySelector("video");
  if (!video) throw new Error("sin video");
  return video;
}

describe("VideoPlayer", () => {
  it("reporta inicio y avance", () => {
    const onProgress = vi.fn();
    const { container } = render(
      <VideoPlayer src="http://127.0.0.1:1/v/x?t=y" title="Leccion 1" onProgress={onProgress} />,
    );
    const video = media(container);
    Object.defineProperty(video, "duration", { configurable: true, value: 120 });
    fireEvent(video, new Event("loadedmetadata"));
    expect(onProgress).toHaveBeenCalledWith({ kind: "video_started", positionS: 0, durationS: 120 });

    Object.defineProperty(video, "currentTime", { configurable: true, value: 20 });
    fireEvent(video, new Event("timeupdate"));
    expect(onProgress).toHaveBeenCalledWith({ kind: "video_progress", positionS: 20, durationS: 120 });
  });

  it("no spamea eventos por avances menores a 15s", () => {
    const onProgress = vi.fn();
    const { container } = render(
      <VideoPlayer src="http://127.0.0.1:1/v/x?t=y" title="Leccion 1" onProgress={onProgress} />,
    );
    const video = media(container);
    Object.defineProperty(video, "duration", { configurable: true, value: 120 });
    Object.defineProperty(video, "currentTime", { configurable: true, value: 5 });
    fireEvent(video, new Event("timeupdate"));
    expect(onProgress).not.toHaveBeenCalled();
  });

  it("permite adelantar, retroceder y buscar", () => {
    const { container, getByLabelText } = render(
      <VideoPlayer src="http://127.0.0.1:1/v/x?t=y" title="Leccion 1" />,
    );
    const video = media(container);
    let time = 0;
    Object.defineProperty(video, "currentTime", {
      configurable: true,
      get: () => time,
      set: (v: number) => { time = v; },
    });
    Object.defineProperty(video, "duration", { configurable: true, value: 120 });
    fireEvent(video, new Event("loadedmetadata"));

    fireEvent.click(getByLabelText("adelantar 10 segundos"));
    expect(time).toBe(10);
    fireEvent.click(getByLabelText("retroceder 10 segundos"));
    expect(time).toBe(0);
    fireEvent.change(getByLabelText("posicion del video"), { target: { value: "60" } });
    expect(time).toBe(60);
  });

  it("no reinicia el estado cuando el padre re-renderiza", () => {
    const { container, getByLabelText, rerender } = render(
      <VideoPlayer src="http://127.0.0.1:1/v/x?t=y" title="Leccion 1" onProgress={vi.fn()} />,
    );
    const video = media(container);
    fireEvent(video, new Event("playing"));
    expect(getByLabelText("pausar")).toBeInTheDocument();

    rerender(<VideoPlayer src="http://127.0.0.1:1/v/x?t=y" title="Leccion 1" onProgress={vi.fn()} />);
    expect(getByLabelText("pausar")).toBeInTheDocument();
  });

  it("reproduce y pausa", () => {
    playMock.mockClear();
    pauseMock.mockClear();
    const { container, getByLabelText } = render(
      <VideoPlayer src="http://127.0.0.1:1/v/x?t=y" title="Leccion 1" />,
    );
    const video = media(container);
    fireEvent.click(getByLabelText("reproducir video"));
    expect(playMock).toHaveBeenCalled();

    fireEvent(video, new Event("playing"));
    Object.defineProperty(video, "paused", { configurable: true, value: false });
    fireEvent.click(getByLabelText("pausar"));
    expect(pauseMock).toHaveBeenCalled();
    expect(getByLabelText("reproducir")).toBeInTheDocument();
  });
});
