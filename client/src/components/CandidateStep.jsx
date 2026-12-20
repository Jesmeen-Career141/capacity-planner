import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { moveCandidate } from '../api/interviews';
import { offerUndo } from '../api/savedEvent';
import { errorText } from '../api/planning';
import { showDay, todayLocal } from '../utils/weeks';
import DateInput from './DateInput';
import './CandidateStep.css';

const ROUNDS = ['First Round', 'Second Round', 'Third Round', 'Final Round'];
const CLIENT_SAID = 'What the client said (optional)';

// Every change, in the words the team uses. `form` lists what is asked before saving.
const MOVES = {
  shortlisted: { label: 'Shortlisted by the client', tone: 'good' },
  notShortlisted: { label: 'Not shortlisted', tone: 'bad', form: ['note'], note: 'Why? (optional)' },
  onHold: { label: 'Client has it on hold' },
  book: { label: 'Book the interview', again: 'Change the date', tone: 'good', form: ['date', 'mode'] },
  notAnswering: { label: 'Candidate not answering', form: ['note'], note: 'Note, such as "called twice" (optional)' },
  answered: { label: 'Candidate answered' },
  noShow: { label: 'Did not attend', tone: 'bad', form: ['note'], note: 'Note: needs a new date, or dropped out? (optional)' },
  needsDate: { label: 'Needs a new date', form: ['note'], note: 'Why? (optional)' },
  nextRound: { label: 'Goes to the next round', tone: 'good', form: ['note'], note: CLIENT_SAID },
  rejected: { label: 'Rejected', tone: 'bad', form: ['after', 'note'], note: CLIENT_SAID },
  rejectedWhen: { label: 'Change when it happened', form: ['after'] },
  note: { label: 'Write down feedback', form: ['candidateFeedback', 'note'], note: CLIENT_SAID },
  offerSent: { label: 'Offered', tone: 'good', form: ['day'], day: 'Offered on' },
  offerAccepted: { label: 'Signed the offer', tone: 'good', form: ['day'], day: 'Signed on' },
  offerDeclined: { label: 'Said no to the offer', tone: 'bad', form: ['note'], note: 'Why? (optional)' },
  withdrew: { label: 'Candidate withdrew', tone: 'bad', form: ['note'], note: 'Why? (optional)' },
  back: { label: 'Put back in the process' }
};
const labelOf = (move, step) => (move === 'book' && step.key === 'booked' ? MOVES.book.again : MOVES[move].label);

const day = (value) => showDay(value, { weekday: 'short', day: 'numeric', month: 'short' });

const ROUND_NAMES = { 'First Round': '1st interview', 'Second Round': '2nd interview', 'Third Round': '3rd interview', 'Final Round': 'final interview' };
const REACHED = { after: 'After', before: 'Before', noShow: 'Did not attend the' };
const start = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// The note next to the status: which interview, when, and what was said
function stepDetail(step) {
  const round = ROUND_NAMES[step.round] || '';
  const date = step.date ? day(step.date) : '';
  const list = (...parts) => parts.filter(Boolean).join(', ');
  if (step.group === 'out') return [step.reached && list(`${REACHED[step.reached]} ${round}`, date), step.why].filter(Boolean).join(' · ');
  if (step.group === 'noAnswer') return [`Since ${day(todayLocal(step.since))}`, step.why].filter(Boolean).join(' · ');
  if (step.key === 'booked') return start(list(round, date, step.time));
  if (step.key === 'feedback') return [start(list(round, date)), step.why].filter(Boolean).join(' · ');
  if (step.key === 'noShow') return `${start(list(round, date))} · ${step.why || 'needs a new date'}`;
  if (step.key === 'newDate') return step.why || 'Needs a new date';
  if (step.key === 'offered') return date && `Sent ${date}`;
  return step.why || '';
}

// After which interview somebody was rejected. It opens on what the planner knows; the client may have
// held more interviews than are written down here.
const lastHeld = (step) => {
  if (step.key === 'rejected') return step.reached === 'before' ? 'none' : step.round;
  if (step.key === 'arrange') return ROUNDS[ROUNDS.indexOf(step.round) - 1] || 'none';
  return step.round || step.from || 'none';
};

function MoveForm({ move, step, cvId, saving, onSave, onBack }) {
  const { form, note, day: dayLabel } = MOVES[move];
  const [values, setValues] = useState({
    date: move !== 'book' ? todayLocal() : step.date >= todayLocal() ? step.date : '',
    time: step.time || '10:00 AM',
    mode: step.mode || 'Online',
    round: step.round || 'First Round',
    note: '',
    candidateFeedback: step.candidateFeedback || '',
    after: lastHeld(step)
  });
  const set = (field) => (event) => setValues(v => ({ ...v, [field]: event.target.value }));
  const submit = (event) => {
    event.preventDefault();
    onSave(move, values);
  };

  return (
    <form onSubmit={submit}>
      <b>{labelOf(move, step)}</b>
      {form.includes('date') && (
        <>
          {step.key === 'arrange' && (
            <label>Round
              <select value={values.round} onChange={set('round')}>{ROUNDS.slice(ROUNDS.indexOf(step.round)).map(r => <option key={r}>{r}</option>)}</select>
            </label>
          )}
          <div className="step-two">
            <label>Date <DateInput required autoFocus value={values.date} onChange={set('date')} /></label>
            <label>Time <input required value={values.time} onChange={set('time')} /></label>
          </div>
        </>
      )}
      {form.includes('mode') && (
        <label>How
          <select value={values.mode} onChange={set('mode')}>
            {[...new Set(['Online', 'Onsite', 'Telephone', values.mode])].map(m => <option key={m}>{m}</option>)}
          </select>
        </label>
      )}
      {form.includes('after') && cvId && (
        <label>When?
          <select value={values.after} onChange={set('after')}>
            {!step.from && <option value="none">Before the 1st interview</option>}
            {ROUNDS.slice(Math.max(0, ROUNDS.indexOf(step.from))).map(r => <option key={r} value={r}>After the {ROUND_NAMES[r]}</option>)}
          </select>
        </label>
      )}
      {form.includes('day') && <label>{dayLabel} <DateInput required autoFocus max={todayLocal()} value={values.date} onChange={set('date')} /></label>}
      {form.includes('candidateFeedback') && (
        <label>What the candidate said (optional) <textarea rows={2} autoFocus value={values.candidateFeedback} onChange={set('candidateFeedback')} /></label>
      )}
      {form.includes('note') && <label>{note} <textarea rows={2} autoFocus={form[0] === 'note'} value={values.note} onChange={set('note')} /></label>}
      <div className="step-form-buttons">
        <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        <button type="button" className="btn-secondary" disabled={saving} onClick={onBack}>Back</button>
      </div>
    </form>
  );
}

/**
 * Where one candidate stands, as one coloured status. Click it to see only the changes that make sense now.
 * Used everywhere a candidate is shown, so a change made in one place is the same in all.
 */
export default function CandidateStep({ step, name, cvId, interviewId, readOnly = false, detail = true, onMoved }) {
  const [open, setOpen] = useState(false);
  const [move, setMove] = useState(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const [place, setPlace] = useState(null);
  const pill = useRef(null);
  const box = useRef(null);
  // Out only because the position closed: there is nothing to put back, but what really happened can still be recorded
  const choices = step.group === 'out' && !step.closedByPosition ? [...(step.canCorrect && cvId ? ['rejectedWhen'] : []), 'back'] : step.can;
  const canChange = !readOnly && choices.length > 0;

  const close = () => {
    setOpen(false);
    setMove(null);
    setProblem('');
  };

  // Opens under the status, or above it when there is no room
  useLayoutEffect(() => {
    if (!open) return;
    const at = pill.current.getBoundingClientRect();
    const { offsetHeight: height, offsetWidth: width } = box.current;
    const below = at.bottom + 6 + height <= window.innerHeight;
    setPlace({
      top: Math.max(8, below ? at.bottom + 6 : Math.min(at.top - 6, window.innerHeight - 8) - height),
      left: Math.max(8, Math.min(at.left, window.innerWidth - width - 8))
    });
  }, [open, move, problem]);

  useEffect(() => {
    if (!open) return;
    const outside = (event) => {
      if (!box.current?.contains(event.target) && !pill.current?.contains(event.target) && !event.target.closest?.('.date-popup')) close();
    };
    const escape = (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation(); // only this box closes, not the position behind it
      close();
      pill.current?.focus();
    };
    const scrolled = (event) => { if (!box.current?.contains(event.target)) close(); };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape, true);
    window.addEventListener('scroll', scrolled, true);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape, true);
      window.removeEventListener('scroll', scrolled, true);
    };
  }, [open]);

  const save = async (action, values = {}) => {
    setSaving(true);
    setProblem('');
    try {
      const who = { cvId, interviewId };
      const result = await moveCandidate(who, { action, ...values });
      close();
      offerUndo(`${name}: ${result.step.label}`, async () => {
        const undone = await moveCandidate(who, { action: 'undo' });
        onMoved?.(undone.step);
      });
      onMoved?.(result.step);
    } catch (err) {
      setProblem(errorText(err, 'This was not saved. Please try again.'));
    }
    setSaving(false);
  };

  const line = detail && stepDetail(step);
  return (
    <span className="step">
      <button
        ref={pill}
        type="button"
        className={`step-pill step-pill--${step.group}${step.key === 'withdrew' ? ' step-pill--withdrew' : ''}`}
        disabled={!canChange}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span>{step.label}</span>
        {canChange && <ChevronDown size={13} aria-hidden="true" />}
      </button>
      {line && <small className="step-line" title={line}>{line}</small>}
      {open && createPortal(
        <div ref={box} className="step-box" role="dialog" aria-label={`Change status of ${name}`} style={place || { visibility: 'hidden' }} onClick={e => e.stopPropagation()}>
          {move
            ? <MoveForm key={move} move={move} step={step} cvId={cvId} saving={saving} onSave={save} onBack={() => setMove(null)} />
            : (
              <>
                <b>{name}</b>
                {choices.map(choice => (
                  <button key={choice} type="button" disabled={saving} className={`step-choice step-choice--${MOVES[choice].tone || 'plain'}`} onClick={() => (MOVES[choice].form ? setMove(choice) : save(choice))}>
                    {labelOf(choice, step)}
                  </button>
                ))}
              </>
            )}
          {problem && <p role="alert">{problem}</p>}
        </div>,
        document.getElementById('root') || document.body
      )}
    </span>
  );
}
