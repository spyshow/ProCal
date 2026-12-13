"use client";

import { useEffect } from "react";

const LETSREPLAY_SRC = "https://letsreplay.co/tracker.js";
const INTERACTION_EVENTS = ["pointerdown", "keydown", "scroll", "touchstart"] as const;

export function LetsReplayAnalytics() {
  const siteId =
    process.env.NEXT_PUBLIC_LETSREPLAY_SITE_ID !== undefined
      ? process.env.NEXT_PUBLIC_LETSREPLAY_SITE_ID
      : "efe6746d9ec74f9e90f31b94bb6540c3";

  useEffect(() => {
    if (!siteId || typeof window === "undefined" || typeof document === "undefined") {
      return;
    }

    let idleHandle: number | null = null;
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    let triggered = false;

    const inject = () => {
      if (cancelled) return;
      if (document.querySelector(`script[src="${LETSREPLAY_SRC}"]`)) {
        return;
      }
      const script = document.createElement("script");
      script.async = true;
      script.src = LETSREPLAY_SRC;
      script.dataset.siteId = siteId;
      (document.body || document.head).appendChild(script);
    };

    const cleanupListeners = () => {
      for (const evt of INTERACTION_EVENTS) {
        window.removeEventListener(evt, onInteraction);
      }
    };

    const onInteraction = () => {
      if (cancelled || triggered) return;
      triggered = true;
      cleanupListeners();

      const win = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      };
      if (typeof win.requestIdleCallback === "function") {
        idleHandle = win.requestIdleCallback(inject, { timeout: 1500 });
      } else {
        timeoutHandle = setTimeout(inject, 0);
      }
    };

    for (const evt of INTERACTION_EVENTS) {
      window.addEventListener(evt, onInteraction, { once: true, passive: true });
    }

    return () => {
      cancelled = true;
      cleanupListeners();
      const win = window as Window & {
        cancelIdleCallback?: (id: number) => void;
      };
      if (idleHandle !== null && typeof win.cancelIdleCallback === "function") {
        win.cancelIdleCallback(idleHandle);
      }
      if (timeoutHandle !== null) {
        clearTimeout(timeoutHandle);
      }
    };
  }, [siteId]);

  return null;
}
