import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

/**
 * Loads data whenever the screen gains focus or `reloadKey` changes
 * (pull to refresh). Gives the screen loading / error / retry states.
 */
export function useLoad<T>(loader: () => Promise<T>, reloadKey = 0, onSettled?: () => void) {
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const settledRef = useRef(onSettled);
  settledRef.current = onSettled;

  const [tick, setTick] = useState(0);
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      loaderRef
        .current()
        .then((result) => {
          if (!active) return;
          setData(result);
          setError(null);
        })
        .catch((e) => {
          if (!active) return;
          setError(e?.message ?? 'Something went wrong. Please try again.');
        })
        .finally(() => {
          if (!active) return;
          setLoading(false);
          settledRef.current?.();
        });
      return () => {
        active = false;
      };
    }, [reloadKey, tick])
  );

  const retry = useCallback(() => {
    setLoading(true);
    setError(null);
    setTick((t) => t + 1);
  }, []);

  return { data, loading, error, retry };
}
