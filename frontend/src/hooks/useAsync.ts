/** Small data-loading hook: runs an async function when its dependencies change. */
import { useCallback, useEffect, useState, type DependencyList } from 'react';

export interface AsyncState<T> {
  data: T | null;
  error: Error | null;
  loading: boolean;
  /** Runs the function again (e.g. after a change). */
  reload: () => void;
}

/**
 * @param load - async function producing the data
 * @param deps - re-run `load` when these change (like useEffect)
 * @returns the latest data, error and loading flag; stale answers of earlier runs are ignored
 */
export function useAsync<T>(load: () => Promise<T>, deps: DependencyList): AsyncState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    load()
      .then((value) => { if (current) { setData(value); setError(null); } })
      .catch((caught: unknown) => { if (current) setError(caught instanceof Error ? caught : new Error(String(caught))); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deps are supplied by the caller
  }, [...deps, version]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  return { data, error, loading, reload };
}
