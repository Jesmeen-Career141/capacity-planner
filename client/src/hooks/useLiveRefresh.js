import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import api from '../api/client';
import { getToken } from '../auth/token';

const RETRY_MS = 3000;

// Listens for "something changed" messages from the server and reloads the data on screen.
// Uses fetch instead of EventSource because EventSource cannot send the sign-in token.
export function useLiveRefresh(enabled = true) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    let retryTimer = null;

    const refreshMyWork = () => queryClient.invalidateQueries({ queryKey: ['myWork'] });
    const refreshPositions = () => {
      queryClient.invalidateQueries({ queryKey: ['positions'] });
      refreshMyWork();
    };
    const refreshAllocations = () => {
      queryClient.invalidateQueries({ queryKey: ['weeklyAllocations'] });
      refreshMyWork();
    };

    // Returns false when the person is signed out, so we stop trying
    const listen = async (isReconnect) => {
      const res = await fetch(`${api.defaults.baseURL}/events/stream`, {
        headers: { Authorization: `Bearer ${getToken()}` },
        signal,
      });
      if (res.status === 401 || res.status === 403) return false;
      if (!res.ok || !res.body) throw new Error('Live updates unavailable');

      // Changes made while disconnected were never announced to us, so catch up
      if (isReconnect) {
        refreshPositions();
        refreshAllocations();
      }

      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return true;
        buffer += value;
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          if (line === 'data: positions') refreshPositions();
          if (line === 'data: weeklyAllocations') refreshAllocations();
        }
      }
    };

    const start = async (isReconnect) => {
      let retry = true;
      try {
        retry = await listen(isReconnect);
      } catch {
        // connection lost: try again below
      }
      if (retry && !signal.aborted) retryTimer = setTimeout(() => start(true), RETRY_MS);
    };
    start(false);

    return () => {
      controller.abort();
      clearTimeout(retryTimer);
    };
  }, [queryClient, enabled]);
}
