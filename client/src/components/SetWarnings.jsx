import { AlertTriangle } from 'lucide-react';
import './SetWarnings.css';

// What to look at before saving a set. The person can still save it.
export default function SetWarnings({ warnings, onLeaveOut }) {
  if (!warnings?.length) return null;
  const repeated = warnings.flatMap(w => w.files || []);
  return (
    <div className="set-warnings" role="alert">
      <b><AlertTriangle size={15} aria-hidden="true" /> Please check first</b>
      <ul>{warnings.map(w => <li key={w.text}>{w.text}</li>)}</ul>
      {onLeaveOut && repeated.length > 0 && (
        <button type="button" className="btn-secondary" onClick={() => onLeaveOut(repeated)}>
          Leave out {repeated.length === 1 ? 'this CV' : `these ${repeated.length} CVs`}
        </button>
      )}
    </div>
  );
}
