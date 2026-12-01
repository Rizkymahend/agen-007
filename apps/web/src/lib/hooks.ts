import { useCallback, useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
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

// One Socket.IO connection shared by every subscriber, reference-counted so it closes
// when the last component using it unmounts (previously each hook opened its own).
let sharedSocket: Socket | null = null;
let subscribers = 0;

function acquireSocket(): Socket {
  sharedSocket ??= io({ withCredentials: true, reconnectionDelayMax: 10_000 });
  subscribers += 1;
  return sharedSocket;
}

function releaseSocket(): void {
  subscribers -= 1;
  if (subscribers === 0 && sharedSocket) {
    sharedSocket.disconnect();
    sharedSocket = null;
  }
}

/** Subscribes to one Socket.IO event for the lifetime of the component. */
export function useSocketEvent<T>(event: string, onEvent: (payload: T) => void): boolean {
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    const socket = acquireSocket();
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    setConnected(socket.connected);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on(event, onEvent);
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off(event, onEvent);
      releaseSocket();
    };
  }, [event, onEvent]);
  return connected;
}
