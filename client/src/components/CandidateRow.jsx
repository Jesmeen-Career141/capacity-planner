import { useState } from 'react';
import { ChevronDown, History, Trash2 } from 'lucide-react';
import CandidateStep from './CandidateStep';
import GoodTick from './GoodTick';
import { personName } from '../utils/interviews';
import { showDay } from '../utils/weeks';

const noteOf = (cv) => String(cv.candidateNote ?? (cv.isWithdrawn ? cv.withdrawalExplanation || cv.withdrawalReason : cv.clientFeedback) ?? '').trim();

// One candidate on one line. What is needed less often opens below it.
export default function CandidateRow({ cv, set, number, showSet, people, isReadOnly, onUpdateStatus, onOpenCv, onDelete, onHistory, onMoved }) {
  const [open, setOpen] = useState(false);
  const name = personName(cv.unverifiedLabel || cv.originalFileName) || 'Name not entered';
  const sharedOn = set?.sentToClientAt || cv.sentToClientDate || cv.uploadedAt;
  const sourcedBy = String(cv.sourcedBy?._id || cv.sourcedBy || '');
  const note = noteOf(cv);
  // A set can hold CVs from a TA who is not on the position
  const finders = [...new Map([...people, ...(set?.sourcingTAs || []).filter(ta => ta?.name)].map(ta => [String(ta._id), ta])).values()];
  const foundBy = cv.sourcedBy?.name || (set?.sourcingTAs || []).map(ta => ta?.name).filter(Boolean).join(', ');

  // An empty place anywhere on the line opens the details; the name, status and other controls keep their own click
  const toggleFromLine = (e) => {
    const onControl = !e.currentTarget.contains(e.target) || e.target.closest('button, a, input, select, [role="menu"], [role="listbox"], [role="dialog"]');
    if (!onControl && !window.getSelection().toString()) setOpen(!open);
  };

  return (
    <li className={open ? 'cand cand--open' : 'cand'}>
      <div className="cand-line" onClick={toggleFromLine}>
        <span className="cand-number">{number}</span>
        <GoodTick good={cv.qualityRating === 'Good'} name={name} disabled={isReadOnly} onChange={good => onUpdateStatus(cv._id, { qualityRating: good ? 'Good' : 'Not Rated' })} />
        <span className="cand-name">
          <button type="button" title="See the CV" onClick={() => onOpenCv(cv._id)}>{name}</button>
          {cv.qualityRating === 'Optional' && <i className="cand-tag">Optional</i>}
          {showSet && cv.setNumber && <i className="cand-set">{cv.setNumber}</i>}
        </span>
        <CandidateStep step={cv.step} name={name} cvId={cv._id} readOnly={isReadOnly} onMoved={onMoved} />
        <span className="cand-ta" title={foundBy}>{foundBy}</span>
        <button type="button" className="icon-btn" aria-expanded={open} aria-label={`More about ${name}`} onClick={() => setOpen(!open)}><ChevronDown size={16} /></button>
      </div>
      {open && (
        <div className="cand-more">
          <label>Found by
            <select value={sourcedBy} disabled={isReadOnly} onChange={e => onUpdateStatus(cv._id, { sourcedBy: e.target.value || null })}>
              <option value="">Not recorded</option>
              {finders.map(ta => <option key={ta._id} value={ta._id}>{ta.name}</option>)}
              {sourcedBy && !finders.some(ta => String(ta._id) === sourcedBy) && <option value={sourcedBy}>{cv.sourcedBy?.name || 'TA'}</option>}
            </select>
          </label>
          <label className="cand-note">Note
            <input
              key={note}
              defaultValue={note}
              disabled={isReadOnly}
              placeholder="Write a note"
              onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
              onBlur={e => e.target.value.trim() !== note && onUpdateStatus(cv._id, { candidateNote: e.target.value.trim() })}
            />
          </label>
          <span className="cand-shared">{sharedOn ? `Sent ${showDay(sharedOn, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}</span>
          <span className="cand-buttons">
            <button type="button" className="icon-btn" title="All interviews" aria-label={`All interviews of ${name}`} onClick={() => onHistory(cv._id)}><History size={16} /></button>
            {!isReadOnly && <button type="button" className="icon-btn" title="Delete this CV" aria-label={`Delete the CV of ${name}`} onClick={() => onDelete(cv)}><Trash2 size={16} /></button>}
          </span>
        </div>
      )}
    </li>
  );
}
