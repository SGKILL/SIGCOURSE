/** Avatar local (iniciales + color estable por apodo). Sin pedidos a terceros. */
export function avatarFor(apodo: string): { initials: string; color: string } {
  const name = apodo.trim() || "?";
  const initials = name.slice(0, 2).toUpperCase();
  let hash = 0;
  for (const ch of name) {
    hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) % 360;
  }
  return { initials, color: `hsl(${String(hash)} 80% 60%)` };
}
