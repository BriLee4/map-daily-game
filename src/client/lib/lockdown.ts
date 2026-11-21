import { useEffect, useRef, useState } from "react";
import type { AwayReason, ClientMessage } from "../../shared/protocol";

/**
 * Lockdown quizzes. A web page can't stop a student leaving, but it can notice: switching tab or
 * app, minimising, or leaving full screen. Each time, the server is told (the teacher's board flags
 * it) and told again when the student is back.
 */

export const fullscreenSupported = () => typeof document !== "undefined" && !!document.fullscreenEnabled;
const isFullscreen = () => !!document.fullscreenElement;

/** Must be called from a click/tap: browsers only allow full screen in response to one. */
export function enterFullscreen() {
  if (!fullscreenSupported() || isFullscreen()) return;
  document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
}

export function useLockdown(active: boolean, send: (m: ClientMessage) => void, connected: boolean) {
  const [fullscreen, setFullscreen] = useState(isFullscreen);
  const [hidden, setHidden] = useState(() => document.visibilityState === "hidden");
  const [focused, setFocused] = useState(() => document.hasFocus());
  // Not being full screen only counts once the student has been full screen in this page, so the
  // first load (and devices without full screen, like iPhones) isn't flagged.
  const armed = useRef(false);
  if (fullscreen) armed.current = true;

  useEffect(() => {
    const onFs = () => setFullscreen(isFullscreen());
    const onVis = () => setHidden(document.visibilityState === "hidden");
    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  const needsFullscreen = active && fullscreenSupported() && !fullscreen;
  const reason: AwayReason | null = hidden ? "tab" : !focused ? "focus" : needsFullscreen && armed.current ? "fullscreen" : null;

  // Tell the server about changes, ignoring blips shorter than a quarter second (focus can flicker
  // while the browser switches in and out of full screen).
  const sent = useRef<"away" | "back" | null>(null);
  // A message sent while the socket was down is lost, so say it again after reconnecting.
  useEffect(() => {
    if (!connected) sent.current = null;
  }, [connected]);
  useEffect(() => {
    if (!active || !connected) return;
    const want = reason ? "away" : "back";
    if (sent.current === want) return;
    const t = setTimeout(() => {
      sent.current = want;
      send(reason ? { t: "away", reason } : { t: "back" });
    }, reason === "tab" ? 0 : 250);
    return () => clearTimeout(t);
  }, [active, connected, reason, send]);

  return { needsFullscreen };
}
