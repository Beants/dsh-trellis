/** Shared hooks: session facts + store subscription. */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { subscribe, getSnapshot, startPolling } from "./store.js";

export function useStore() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Selector hook that never crashes when a kit hook is missing: hook CALL COUNT
 * must stay constant across renders, so a missing hook is swapped for this
 * stable no-op BEFORE any call (never conditionally invoked).
 */
const absentHook = () => null;

/**
 * Extract {cwd, sessionId} from the standard kit the slot renderer hands every
 * session-scoped entry: sessionId is a plain prop, useSession/useSessions are
 * selector hooks (useSyncExternalStoreWithSelector). CRITICAL: those hooks
 * REQUIRE a selector argument — calling them bare passes `undefined`, and the
 * selector then throws during React's subscription commit phase, which escapes
 * every render try/catch, hits the framework's entry boundary and ABDICATES
 * the entry (the "blank trellis workflow tab" failure mode). Every call below
 * passes a defensive selector.
 *
 * cwd sources, in order: the sessions list summary (the shape the official
 * chat entry reads: byId[sessionId].cwd) and the live session snapshot.
 */
export function useSessionFacts(props) {
  const sessionId = props?.sessionId ?? null;
  const useSession = typeof props?.useSession === "function" ? props.useSession : absentHook;
  const useSessions = typeof props?.useSessions === "function" ? props.useSessions : absentHook;

  let fromState = null;
  let fromList = null;
  try {
    fromState = useSession((s) => (s && typeof s.cwd === "string" ? s.cwd : null));
  } catch {
    fromState = null;
  }
  try {
    fromList = useSessions((s) => {
      const record = s?.byId?.[sessionId];
      return record && typeof record.cwd === "string" ? record.cwd : null;
    });
  } catch {
    fromList = null;
  }

  return { sessionId, cwd: fromState ?? fromList ?? null };
}

export function usePolling({ cwd, sessionId }) {
  const startedRef = useRef(false);
  useEffect(() => {
    if (!startedRef.current && cwd) {
      startPolling({
        getCwd: () => cwd,
        getSessionId: () => sessionId ?? "",
      });
      startedRef.current = true;
    }
  }, [cwd, sessionId]);
}
