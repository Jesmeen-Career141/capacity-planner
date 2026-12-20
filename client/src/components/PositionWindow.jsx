import { useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getPosition } from '../api/positions';
import { getActiveTAs } from '../api/tas';
import { errorText } from '../api/planning';
import { CARD_CLOSED } from '../hooks/useCardClosed';
import PositionDetailModal from './PositionDetailModal';

// The position card for links such as /positions/123, shown over the page behind it
export default function PositionWindow() {
  const { id } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const queryKey = ['position', id];
  const { data: position, error } = useQuery({ queryKey, queryFn: () => getPosition(id).then(res => res.data), refetchOnMount: 'always' });
  const { data: tas = [] } = useQuery({ queryKey: ['activeTas'], queryFn: () => getActiveTAs().then(res => res.data) });
  const [tab] = useState(() => new URLSearchParams(window.location.search).get('tab') || undefined);

  const close = () => {
    queryClient.invalidateQueries();
    window.dispatchEvent(new Event(CARD_CLOSED));
    if (state?.behind) navigate(-1);
    else navigate('/positions', { replace: true });
  };

  if (error) {
    return (
      <div className="modal-overlay" onClick={close}>
        <div className="modal" role="alertdialog" aria-label="Position" onClick={e => e.stopPropagation()}>
          <h3>Could not open this position</h3>
          <p>{errorText(error, 'It may have been deleted.')}</p>
          <div className="modal-actions"><button type="button" className="btn-secondary" onClick={close}>Close</button></div>
        </div>
      </div>
    );
  }
  if (!position) return null;
  return (
    <PositionDetailModal
      position={position}
      initialTab={tab}
      tas={tas}
      onClose={close}
      onUpdate={() => queryClient.invalidateQueries({ queryKey })}
    />
  );
}
