import { useCallback, useState } from "react";

/**
 * For data a page cannot work without: `load().catch(showLoadError)` replaces
 * the page with app/dashboard/error.tsx, so a failure never looks like an
 * empty list. React only catches errors thrown while rendering, which is why
 * this throws from inside a state update.
 */
export function useLoadError() {
  const [, setState] = useState(null);
  return useCallback((error: unknown) => {
    setState(() => {
      throw error;
    });
  }, []);
}
