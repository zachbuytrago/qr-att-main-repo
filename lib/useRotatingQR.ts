import { useEffect, useState } from 'react';

import { getEventQr } from './events';
import { buildQRPayload } from './qr';

export type RotatingQRSource = {
  eventCode: string;
  title: string;
  start?: string;
  end?: string;
};

export type RotatingQRState = {
  /** QR payload to render, or null while the first token loads. */
  payload: string | null;
  /** Seconds until the QR changes. */
  secondsLeft: number;
  error: string | null;
};

/**
 * Keeps a QR payload fresh: fetches a token from the server, shows it until
 * it expires, then fetches the next one. Pass null to stop.
 * Change `nonce` to force an immediate refetch (e.g. after "Regenerate").
 */
export function useRotatingQR(
  source: RotatingQRSource | null,
  nonce: number = 0
): RotatingQRState {
  const [payload, setPayload] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const code = source?.eventCode ?? null;
  const title = source?.title ?? '';
  const start = source?.start;
  const end = source?.end;

  // Fetch a token, then schedule the next fetch for when it expires.
  useEffect(() => {
    setPayload(null);
    setExpiresAt(null);
    setError(null);
    if (!code) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      const qr = await getEventQr(code);
      if (cancelled) return;

      if (!qr) {
        setError('Could not load the QR code. Retrying...');
        timer = setTimeout(load, 3000);
        return;
      }

      setError(null);
      setPayload(buildQRPayload({ eventId: code, title, token: qr.token, start, end }));
      const expiry = new Date(qr.expiresAt).getTime();
      setExpiresAt(expiry);
      // Small margin so the new token is ready as the old one expires.
      const wait = Math.max(expiry - Date.now() - 300, 1000);
      timer = setTimeout(load, wait);
    };

    load();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [code, title, start, end, nonce]);

  // Countdown display.
  useEffect(() => {
    if (expiresAt === null) {
      setSecondsLeft(0);
      return;
    }
    const tick = () =>
      setSecondsLeft(Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [expiresAt]);

  return { payload, secondsLeft, error };
}
