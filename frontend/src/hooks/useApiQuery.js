import { useCallback, useEffect, useState } from "react";

/**
 * Fetch hook with AbortController cancellation to avoid stale responses racing.
 */
export function useApiQuery(fetcher, deps, enabled = true) {
  const [state, setState] = useState({
    data: null,
    loading: Boolean(enabled),
    error: null,
  });
  const [nonce, setNonce] = useState(0);

  const refetch = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    if (!enabled) {
      setState({ data: null, loading: false, error: null });
      return undefined;
    }

    const controller = new AbortController();
    let active = true;
    setState((prev) => ({ data: prev.data, loading: true, error: null }));

    Promise.resolve(fetcher(controller.signal))
      .then((result) => {
        if (!active) return;
        setState({ data: result, loading: false, error: null });
      })
      .catch((err) => {
        if (!active || err?.name === "AbortError") return;
        setState({ data: null, loading: false, error: err });
      });

    return () => {
      active = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, enabled, nonce]);

  return { ...state, refetch };
}
