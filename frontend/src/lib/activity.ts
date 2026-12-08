/** Un usuario cuenta como activo si interactuó en los últimos `idleMs`. */
export function isActive(lastActivityMs: number, nowMs: number, idleMs = 120000): boolean {
  if (!Number.isFinite(lastActivityMs) || !Number.isFinite(nowMs)) return false;
  const elapsed = nowMs - lastActivityMs;
  return elapsed >= 0 && elapsed <= idleMs;
}
