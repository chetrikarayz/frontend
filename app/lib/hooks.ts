"use client";

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { readValidToken, sessionFromToken, subscribeSession, type Session } from "./api";

/**
 * Current admin session. `undefined` while rendering on the server or during
 * hydration (localStorage is not available yet), `null` when signed out or
 * the token has expired.
 */
export function useSession(): Session | null | undefined {
  const token = useSyncExternalStore<string | null | undefined>(
    subscribeSession,
    readValidToken,
    () => undefined,
  );
  return useMemo(() => (token === undefined ? undefined : sessionFromToken(token)), [token]);
}

/**
 * Calls `callback` now and then every `intervalMs`, until unmount or until
 * `key` changes (which restarts it immediately). A tick is skipped while the
 * previous call is still running, so slow responses never pile up, and the
 * in-flight request is aborted on cleanup so a stale response cannot land
 * after the user switched device. Pass `intervalMs = null` to pause.
 */
export function usePolling(
  callback: (signal: AbortSignal) => Promise<void> | void,
  intervalMs: number | null,
  key: unknown = null,
) {
  const saved = useRef(callback);
  useEffect(() => {
    saved.current = callback;
  }, [callback]);

  useEffect(() => {
    if (intervalMs === null) return;
    const controller = new AbortController();
    let running = false;

    const tick = async () => {
      if (running || controller.signal.aborted) return;
      running = true;
      try {
        await saved.current(controller.signal);
      } catch {
        // Callbacks report their own errors; a rejected promise must not
        // become an unhandled rejection.
      } finally {
        running = false;
      }
    };

    const first = setTimeout(tick, 0);
    const id = setInterval(tick, intervalMs);
    return () => {
      clearTimeout(first);
      clearInterval(id);
      controller.abort();
    };
  }, [intervalMs, key]);
}

/** Clears a timeout on unmount; use for "message disappears after N s". */
export function useTimeoutCleanup() {
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    const list = timers.current;
    return () => list.forEach(clearTimeout);
  }, []);
  return (fn: () => void, ms: number) => {
    timers.current.push(setTimeout(fn, ms));
  };
}
