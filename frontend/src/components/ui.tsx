import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

export function Panel({ title, children, className = "" }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <div className={`border border-dim/60 bg-panel/40 term-panel ${className}`}>
      {title ? (
        <div className="border-b border-dim/60 px-3 py-1.5 text-primary text-xs tracking-wide">┌─[ {title} ]─┐</div>
      ) : null}
      <div className="p-3">{children}</div>
    </div>
  );
}

export function Button({
  children,
  onClick,
  variant = "ghost",
  type = "button",
  disabled = false,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "ghost" | "danger";
  type?: "button" | "submit";
  disabled?: boolean;
}) {
  const base =
    "font-mono text-xs px-3 py-1.5 border transition-colors duration-100 disabled:opacity-40 disabled:cursor-not-allowed";
  const styles: Record<string, string> = {
    primary: "border-primary text-primary hover:bg-primary/10",
    ghost: "border-dim/70 text-dim hover:border-primary hover:text-primary",
    danger: "border-danger/70 text-danger hover:bg-danger/10",
  };
  const variantClass = styles[variant] ?? "border-dim/70 text-dim hover:border-primary hover:text-primary";
  return (
    <button type={type} className={`${base} ${variantClass}`} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-dim text-[11px] uppercase tracking-wider">{label}</span>
      {children}
    </label>
  );
}

export function Dropdown({
  value,
  onChange,
  options,
  placeholder = "seleccionar",
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    function onDown(ev: MouseEvent) {
      if (ref.current && !ref.current.contains(ev.target as Node)) setOpen(false);
    }
    function onKey(ev: KeyboardEvent) {
      if (ev.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className={`w-full flex items-center justify-between gap-2 bg-black border px-2 py-1.5 text-xs text-left outline-none transition-colors ${
          open ? "border-primary text-primary" : "border-dim/70 text-text hover:border-dim"
        }`}
        onClick={() => { setOpen((v) => !v); }}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className={current ? "text-text" : "text-dim/60"}>{current ? current.label : placeholder}</span>
        <span className="text-primary text-[10px]">{open ? "▴" : "▾"}</span>
      </button>
      {open ? (
        <div
          role="listbox"
          className="absolute z-30 mt-1 w-full max-h-56 overflow-y-auto border border-primary/60 bg-bg shadow-[0_0_0_1px_#00ff4133]"
        >
          {options.map((o) => {
            const active = o.value === value;
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={active}
                className={`block w-full text-left px-2 py-1.5 text-xs transition-colors ${
                  active ? "bg-primary/10 text-primary" : "text-dim hover:bg-primary/5 hover:text-text"
                }`}
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
              >
                <span className="text-dim/70 mr-2">{active ? "▸" : "·"}</span>
                {o.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export function Input({
  value,
  onChange,
  placeholder,
  type = "text",
  tourID,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: "text" | "password";
  tourID?: string;
}) {
  return (
    <input
      data-tour-id={tourID}
      className="w-full bg-black border border-dim/70 px-2 py-1.5 text-xs text-text outline-none focus:border-primary placeholder:text-dim/60"
      value={value}
      onChange={(e) => { onChange(e.target.value); }}
      placeholder={placeholder}
      type={type}
      autoComplete="off"
      spellCheck={false}
    />
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="text-dim text-xs py-8 text-center">{children}</div>;
}
