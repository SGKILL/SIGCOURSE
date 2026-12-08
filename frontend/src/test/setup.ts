import '@testing-library/jest-dom/vitest';

// jsdom no implementa canvas y xterm lo consulta al cargarse en tests
Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
  configurable: true,
  value: () => null,
});

// jsdom no implementa reproducción de audio/video
if (typeof HTMLMediaElement !== "undefined") {
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    configurable: true,
    value: () => Promise.resolve(),
  });
  Object.defineProperty(HTMLMediaElement.prototype, "pause", {
    configurable: true,
    value: () => undefined,
  });
}

// reduced motion en tests: transiciones instantaneas y menos flakiness
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }),
});
