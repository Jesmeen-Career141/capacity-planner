import { useEffect } from 'react';

export const CARD_CLOSED = 'position-card-closed';

// Runs when a position card opened over this page is closed, so the page can read its data again
export function useCardClosed(onClosed) {
  useEffect(() => {
    window.addEventListener(CARD_CLOSED, onClosed);
    return () => window.removeEventListener(CARD_CLOSED, onClosed);
  }, [onClosed]);
}
