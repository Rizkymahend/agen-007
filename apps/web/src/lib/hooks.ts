import { useCallback, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { api } from './api';

interface Resource<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

/** Loads one API resource; `reload` refetches. */
export function useResource<T>(path: string): Resource<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api<T>(path)
      .then((result) => {
        if (!active) return;
        setData(result);
        setError(null);
      })
      .catch((err: Error) => active && setError(err.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [path, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload };
}

/** Subscribes to one Socket.IO event for the lifetime of the component. */
export function useSocketEvent<T>(event: string, onEvent: (payload: T) => void): boolean {
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    const socket = io({ withCredentials: true, reconnectionDelayMax: 10_000 });
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on(event, onEvent);
    return () => {
      socket.disconnect();
    };
  }, [event, onEvent]);
  return connected;
}
