import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';

export function useLiveRefresh() {
  const queryClient = useQueryClient();
  useEffect(() => {
    const rawApiUrl = import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? '' : 'http://localhost:5000');
    const apiUrl = rawApiUrl ? rawApiUrl.replace(/\/+$/, '') : '';
    const streamUrl = apiUrl ? `${apiUrl}/api/events/stream` : '/api/events/stream';

    const refreshPositions = () => queryClient.invalidateQueries({ queryKey: ['positions'] });
    const refreshAllocations = () => queryClient.invalidateQueries({ queryKey: ['weeklyAllocations'] });

    let es = null;
    let wasDisconnected = false;
    try {
      es = new EventSource(streamUrl, { withCredentials: true });

      es.onmessage = (e) => {
        if (e.data === 'positions') refreshPositions();
        if (e.data === 'weeklyAllocations') refreshAllocations();
      };

      es.onerror = () => {
        // EventSource auto-reconnects on its own
        wasDisconnected = true;
      };

      // Changes made while disconnected were never announced to us, so catch up
      es.onopen = () => {
        if (!wasDisconnected) return;
        wasDisconnected = false;
        refreshPositions();
        refreshAllocations();
      };
    } catch (_) {}

    return () => {
      if (es) es.close();
    };
  }, [queryClient]);
}