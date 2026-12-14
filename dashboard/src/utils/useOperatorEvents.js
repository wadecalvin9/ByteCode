import { useEffect, useRef } from 'react';
import { API_BASE } from './api';

export function useOperatorEvents(onEvent) {
  const callbackRef = useRef(onEvent);
  useEffect(() => {
    callbackRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    const token = localStorage.getItem('bytecode_token');
    if (!token) return;

    const wsUrl = API_BASE.startsWith('http')
      ? `${API_BASE.replace(/^http/, 'ws').replace(/\/api$/, '')}/ws/operator?token=${encodeURIComponent(token)}`
      : `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws/operator?token=${encodeURIComponent(token)}`;

    const ws = new WebSocket(wsUrl);
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'event') {
          callbackRef.current?.(msg);
        }
      } catch {
        // ignore malformed frames
      }
    };

    return () => ws.close();
  }, []);
}
