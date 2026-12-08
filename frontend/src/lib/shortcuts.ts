export interface KeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

const DEVTOOLS_WITH_SHIFT = ["i", "j", "c", "k"];

/** Atajos de devtools / ver fuente que no queremos dentro del webview. */
export function isBlockedShortcut(e: KeyLike): boolean {
  const key = e.key.toLowerCase();
  if (key === "f12") return true;
  const mod = e.ctrlKey === true || e.metaKey === true;
  if (!mod || e.altKey === true) return false;
  if (e.shiftKey === true) return DEVTOOLS_WITH_SHIFT.includes(key);
  return key === "u" || key === "s" || key === "p";
}
