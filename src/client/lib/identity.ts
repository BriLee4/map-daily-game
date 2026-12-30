// Students have no accounts: a random per-browser key lets them rejoin after a refresh.
import { safeGet, safeSet } from "./storage";

let memoryKey: string | null = null;
export function playerKey(): string {
  let k = safeGet("gg-key") ?? memoryKey;
  if (!k) {
    k = crypto.randomUUID();
    memoryKey = k;
    safeSet("gg-key", k);
  }
  return k;
}
export const lastName = () => safeGet("gg-name") ?? "";
export const rememberName = (n: string) => safeSet("gg-name", n);
export const lastAvatar = () => safeGet("gg-avatar");
export const rememberAvatar = (a: string) => safeSet("gg-avatar", a);
