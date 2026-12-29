import { useEffect } from "react";

/**
 * Runs `refresh` regularly while the page is visible, and at once when someone
 * comes back to it. `refresh` must keep its identity (useCallback).
 */
export function useRefresh(refresh: () => void, everyMs: number) {
  useEffect(() => {
    const run = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const timer = setInterval(run, everyMs);
    document.addEventListener("visibilitychange", run);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", run);
    };
  }, [refresh, everyMs]);
}
