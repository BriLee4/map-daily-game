// localStorage that never throws (private windows, blocked storage).
export function safeGet(k: string): string | null {
  try { return localStorage.getItem(k); } catch { return null; }
}
export function safeSet(k: string, v: string): void {
  try { localStorage.setItem(k, v); } catch { /* not saved */ }
}
/** Parsed JSON, or null when missing or corrupt. Callers must still check the shape. */
export function getJson(k: string): unknown {
  const v = safeGet(k);
  if (v === null) return null;
  try { return JSON.parse(v); } catch { return null; }
}
export const setJson = (k: string, v: unknown) => safeSet(k, JSON.stringify(v));
