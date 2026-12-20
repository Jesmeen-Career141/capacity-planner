import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Pencil, Plus, Trash2 } from 'lucide-react';
import { createTaShare, deleteTaShare, errorText, getTaShares, updateTaShare } from '../api/planning';
import { offerUndo } from '../api/savedEvent';
import { todayLocal } from '../utils/weeks';
import DateInput from './DateInput';
import './TaShares.css';

const showDate = (value) => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// A count taken from a TA's email keeps the whole subject; only its set number is shown
const shortNote = (note = '') => {
  const set = note.match(/^From the TA email: .*?\bSET[\s-]*0*(\d+)/i);
  return set ? `Email, set ${set[1]}` : note.replace(/^From the TA email: .*/, 'Email');
};

// How many CVs each TA shared with the team, before shortlisting
export default function TaShares({ positionId, tas = [] }) {
  const queryClient = useQueryClient();
  const queryKey = ['taShares', positionId];
  const { data: shares = [], error } = useQuery({ queryKey, queryFn: () => getTaShares(positionId) });
  const [form, setForm] = useState(null); // { id?, ta, sharedOn, count, note }
  const [open, setOpen] = useState(false); // one line until it is needed
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey });
    queryClient.invalidateQueries({ queryKey: ['results'] });
  };
  const run = async (work, fallback) => {
    setSaving(true);
    setProblem('');
    try {
      await work();
      setForm(null);
      refresh();
    } catch (err) {
      setProblem(errorText(err, fallback));
    } finally {
      setSaving(false);
    }
  };
  const save = (event) => {
    event.preventDefault();
    const { id, ...values } = form;
    run(() => (id ? updateTaShare(id, values) : createTaShare({ ...values, position: positionId })), 'This was not saved. Please try again.');
  };
  const remove = (s) => run(async () => {
    await deleteTaShare(s._id);
    // Without its TA the entry could not be added again
    if (s.ta) {
      offerUndo('CVs shared removed', async () => {
        await createTaShare({ position: positionId, ta: s.ta._id, sharedOn: s.sharedOn.slice(0, 10), count: s.count, note: s.note });
        refresh();
      });
    }
  }, 'This was not deleted. Please try again.');
  const set = (field) => (event) => setForm({ ...form, [field]: event.target.value });
  const perTa = new Map();
  for (const s of shares) perTa.set(s.ta?.name || 'TA removed', (perTa.get(s.ta?.name || 'TA removed') || 0) + s.count);
  const names = new Map([...tas, ...shares.map(s => s.ta).filter(Boolean)].map(ta => [ta._id, ta.name]));

  return (
    <section className="shares" aria-label="CVs shared by TAs">
      <header>
        <button type="button" className="shares-line" aria-expanded={open} onClick={() => setOpen(!open)}>
          <b>CVs shared by TAs</b>
          <span>{[...perTa].map(([name, count]) => `${name} ${count}`).join(', ') || 'Not written down yet'}</span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
        {open && !form && (
          <button type="button" className="btn-secondary" onClick={() => setForm({ ta: '', sharedOn: todayLocal(), count: '', note: '' })}>
            <Plus size={14} /> Add
          </button>
        )}
      </header>
      {open && form && (
        <form onSubmit={save}>
          <label>TA
            <select required value={form.ta} onChange={set('ta')}>
              <option value="">Choose</option>
              {[...names].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label>Date shared <DateInput required value={form.sharedOn} onChange={set('sharedOn')} /></label>
          <label>CVs shared <input type="number" required min="1" max="500" step="1" value={form.count} onChange={set('count')} /></label>
          <label className="shares-wide">Note <input maxLength={300} value={form.note} onChange={set('note')} /></label>
          <div className="shares-buttons">
            <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
            <button type="button" className="btn-secondary" disabled={saving} onClick={() => setForm(null)}>Cancel</button>
          </div>
        </form>
      )}
      {(problem || error) && <p role="alert" className="shares-problem">{problem || 'The CVs shared could not be loaded.'}</p>}
      {open && shares.length === 0 && !form && !error && <p>Nothing recorded yet. Add how many CVs the TA sent you, to compare them with the shortlist.</p>}
      {open && shares.length > 0 && (
        <ul>
          {shares.map(s => (
            <li key={s._id}>
              <b>{s.count} {s.count === 1 ? 'CV' : 'CVs'}</b>
              <span>{s.ta?.name || 'TA removed'}</span>
              <span>{showDate(s.sharedOn)}</span>
              <span className="shares-note" title={s.note}>{shortNote(s.note)}</span>
              <span className="shares-buttons">
                <button type="button" className="icon-btn" aria-label="Edit" onClick={() => setForm({ id: s._id, ta: s.ta?._id || '', sharedOn: s.sharedOn.slice(0, 10), count: s.count, note: s.note })}><Pencil size={15} /></button>
                <button type="button" className="icon-btn" aria-label="Delete" onClick={() => remove(s)} disabled={saving}><Trash2 size={15} /></button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
