import HoldButton from './HoldButton';

// Asks before deleting something for good
export default function DeleteDialog({ title, children, busy, onConfirm, onCancel }) {
  return (
    <div className="modal-overlay" onClick={() => !busy && onCancel()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <h3>{title}</h3>
        <p>{children}</p>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
          <HoldButton onConfirm={onConfirm} disabled={busy}>{busy ? 'Deleting…' : 'Hold to delete'}</HoldButton>
        </div>
      </div>
    </div>
  );
}
