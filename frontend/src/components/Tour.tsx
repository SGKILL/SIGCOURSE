
const PAD = 4;

/** Oscurece y desenfoca todo menos el ancla del paso actual. */
export function TourOverlay({ rect }: { rect: DOMRect | null }) {
  if (!rect) {
    return <div className="fixed inset-0 z-30 pointer-events-none bg-black/70" />;
  }
  const box = {
    left: rect.left - PAD,
    top: rect.top - PAD,
    width: rect.width + PAD * 2,
    height: rect.height + PAD * 2,
  };
  return (
    <div className="fixed inset-0 z-30 pointer-events-none">
      <div className="absolute left-0 right-0 top-0 bg-black/70" style={{ height: Math.max(0, box.top) }} />
      <div
        className="absolute left-0 right-0 bottom-0 bg-black/70"
        style={{ top: box.top + box.height }}
      />
      <div
        className="absolute bg-black/70"
        style={{ left: 0, top: box.top, width: Math.max(0, box.left), height: box.height }}
      />
      <div
        className="absolute bg-black/70"
        style={{ left: box.left + box.width, top: box.top, right: 0, height: box.height }}
      />
      <div
        className="absolute border border-primary/80 shadow-[0_0_12px_rgb(var(--primary)/0.45)]"
        style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      />
    </div>
  );
}
