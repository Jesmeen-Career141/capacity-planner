import { useState } from 'react';
import { X } from 'lucide-react';
import DateInput from './DateInput';
import './LeaveWindow.css';

const TYPES = [['leave', 'Leave'], ['holiday', 'Holiday']];

// Marks one or more TAs as away, from one day to another
export default function LeaveWindow({ tas, onClose, onSave, saving }) {
  const [type, setType] = useState('leave');
  const [chosen, setChosen] = useState([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const all = tas.length > 0 && chosen.length === tas.length;
  const toggle = (id) => setChosen(prev => (prev.includes(id) ? prev.filter(other => other !== id) : [...prev, id]));
  const startOn = (day) => {
    setFrom(day);
    if (day && (!to || to < day)) setTo(day); // most leave is a single day
  };
  const ready = chosen.length > 0 && from && to && from <= to;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <form
        className="modal leave-window"
        role="dialog"
        aria-label="Mark leave or holiday"
        onClick={e => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !saving) onSave({ taIds: chosen, startDate: from, endDate: to, leaveType: type });
        }}
      >
        <header>
          <h2>Mark leave or holiday</h2>
          <button type="button" aria-label="Close" onClick={onClose}><X size={19} /></button>
        </header>

        <div className="leave-types" role="group" aria-label="Type">
          {TYPES.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={type === key} onClick={() => setType(key)}>{label}</button>
          ))}
        </div>

        <div>
          <div className="leave-label">
            <span>Who</span>
            <button type="button" onClick={() => setChosen(all ? [] : tas.map(ta => ta._id))}>{all ? 'Clear all' : 'Select all'}</button>
          </div>
          <div className="leave-people">
            {tas.map(ta => (
              <button key={ta._id} type="button" aria-pressed={chosen.includes(ta._id)} onClick={() => toggle(ta._id)}>{ta.name}</button>
            ))}
          </div>
        </div>

        <div className="leave-dates">
          <label><span>From</span><DateInput required value={from} onChange={e => startOn(e.target.value)} /></label>
          <label><span>To</span><DateInput required value={to} min={from || undefined} onChange={e => setTo(e.target.value)} /></label>
        </div>

        <footer>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={!ready || saving}>{saving ? 'Saving…' : 'Save'}</button>
        </footer>
      </form>
    </div>
  );
}
