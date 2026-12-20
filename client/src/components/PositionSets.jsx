import { useState } from 'react';
import { FilePlus2, Pencil, Plus, Trash2 } from 'lucide-react';
import { checkSubmissionSet, updateSubmissionSet, uploadCvsToSet } from '../api/submissionSets';
import { errorText } from '../api/planning';
import { showDay } from '../utils/weeks';
import { addCvsTo, filesOf, missingIn, newGroup } from '../utils/setCvs';
import SetCvs from './SetCvs';
import SetWarnings from './SetWarnings';
import { todayLocal } from '../utils/weeks';
import DateInput from './DateInput';
import './TaShares.css';
import './PositionSets.css';

const cvs = (n) => `${n} ${n === 1 ? 'CV' : 'CVs'}`;
const idOf = (ta) => String(ta?._id || ta);

function EditSet({ set, tas, onSaved, onCancel }) {
  const [number, setNumber] = useState(set.setSequence);
  const [sentOn, setSentOn] = useState((set.sentToClientAt || '').slice(0, 10));
  const [sourcing, setSourcing] = useState(() => new Set((set.sourcingTAs || []).map(idOf)));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  // Someone who has left can still be the TA of an old set
  const choices = new Map([...tas, ...(set.sourcingTAs || []).filter(ta => ta?.name)].map(ta => [idOf(ta), ta.name]));

  const toggle = (id) => {
    const next = new Set(sourcing);
    if (!next.delete(id)) next.add(id);
    setSourcing(next);
  };
  const save = async (event) => {
    event.preventDefault();
    if (!sourcing.size) return setProblem('Choose the TA who found these CVs.');
    setSaving(true);
    setProblem('');
    try {
      await updateSubmissionSet(set._id, { setNumber: `Set ${number}`, sentToClientAt: sentOn, sourcingTAs: [...sourcing] });
      await onSaved();
    } catch (err) {
      setProblem(errorText(err, 'The set was not saved. Please try again.'));
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save}>
      <label>Set number <input type="number" min="1" step="1" required value={number} onChange={e => setNumber(e.target.value)} /></label>
      <label>Sent to client <DateInput required max={todayLocal()} value={sentOn} onChange={e => setSentOn(e.target.value)} /></label>
      <fieldset>
        <legend>Found by</legend>
        {[...choices].map(([id, name]) => (
          <label key={id} className="shares-check"><input type="checkbox" checked={sourcing.has(id)} onChange={() => toggle(id)} /> {name}</label>
        ))}
      </fieldset>
      {problem && <p role="alert" className="shares-problem">{problem}</p>}
      <div className="shares-buttons">
        <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save set'}</button>
        <button type="button" className="btn-secondary" disabled={saving} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function AddCvs({ set, people, tas, onSaved, onCancel }) {
  const finders = (set.sourcingTAs || []).filter(ta => ta?.name);
  const start = () => [newGroup(finders.length === 1 ? idOf(finders[0]) : '')];
  const [groups, setGroups] = useState(start);
  const [saving, setSaving] = useState(false);
  const [problems, setProblems] = useState([]);
  const [warnings, setWarnings] = useState(null); // null = not checked yet
  const choose = (next) => {
    setGroups(next);
    setWarnings(null);
  };

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setProblems([]);
    if (!warnings) {
      try {
        const found = await checkSubmissionSet({ positionId: idOf(set.position), setId: set._id, files: filesOf(groups).map(f => f.name) });
        setWarnings(found);
        if (found.length) return setSaving(false);
      } catch (err) {
        setProblems([errorText(err, 'The CVs could not be checked. Please try again.')]);
        return setSaving(false);
      }
    }
    const form = new FormData();
    addCvsTo(form, groups);
    const listFailed = (data) => (data?.failed || []).map(f => `${f.fileName}: ${f.error}`);
    try {
      const { data } = await uploadCvsToSet(set._id, form);
      const failed = listFailed(data);
      await onSaved(failed.length > 0);
      setProblems(failed);
      choose(start());
    } catch (err) {
      const failed = listFailed(err.response?.data);
      setProblems(failed.length ? failed : [errorText(err, 'The CVs were not added. Please try again.')]);
    }
    setSaving(false);
  };

  return (
    <form onSubmit={save}>
      <SetCvs groups={groups} onChange={choose} people={[...new Map([...finders, ...people].map(ta => [idOf(ta), ta])).values()]} tas={tas} disabled={saving} />
      <SetWarnings warnings={warnings} />
      {problems.length > 0 && <div role="alert">{problems.map(text => <p key={text} className="shares-problem">{text}</p>)}</div>}
      <div className="shares-buttons">
        <button type="submit" className="btn-primary" disabled={saving || Boolean(missingIn(groups))}>{saving ? 'Adding…' : warnings?.length ? 'Add anyway' : 'Add CVs'}</button>
        <button type="button" className="btn-secondary" disabled={saving} onClick={onCancel}>Close</button>
      </div>
    </form>
  );
}

// The sets of one position in one row. Choosing a set filters the list below and shows its date, TA and buttons.
export default function PositionSets({ sets, tas, people = [], selected, total, canAdd, onSelect, onCreate, onChanged, onDelete }) {
  const [mode, setMode] = useState(null); // 'edit' | 'add'
  const choose = (set) => {
    setMode(null);
    onSelect(set);
  };
  const done = async (keepOpen) => {
    await onChanged();
    if (!keepOpen) setMode(null);
  };

  return (
    <section className="sets" aria-label="Sets sent to the client">
      <div className="sets-row">
        {sets.length > 0 && <button type="button" aria-pressed={!selected} onClick={() => choose(null)}>All sets - {cvs(total)}</button>}
        {[...sets].sort((a, b) => b.setSequence - a.setSequence).map(set => (
          <button key={set._id} type="button" aria-pressed={selected?._id === set._id} onClick={() => choose(selected?._id === set._id ? null : set)}>{set.setNumber} - {cvs(set.cvCount ?? 0)}</button>
        ))}
        {canAdd && <button type="button" className="sets-new" onClick={onCreate}><Plus size={15} /> New set</button>}
      </div>
      {selected && (
        <div className="sets-detail shares">
          <div className="sets-facts">
            <span>Sent <b>{selected.sentToClientAt ? showDay(selected.sentToClientAt, { day: 'numeric', month: 'short', year: 'numeric' }) : 'no date'}</b></span>
            <span>Found by <b>{(selected.sourcingTAs || []).map(ta => ta?.name).filter(Boolean).join(', ') || 'not recorded'}</b></span>
            {selected.notes && <span className="shares-note">{selected.notes}</span>}
            <span className="shares-buttons">
              <button type="button" className="icon-btn" title="Add CVs" aria-label={`Add CVs to ${selected.setNumber}`} onClick={() => setMode(mode === 'add' ? null : 'add')}><FilePlus2 size={16} /></button>
              <button type="button" className="icon-btn" title="Edit set" aria-label={`Edit ${selected.setNumber}`} onClick={() => setMode(mode === 'edit' ? null : 'edit')}><Pencil size={16} /></button>
              <button type="button" className="icon-btn" title="Delete set" aria-label={`Delete ${selected.setNumber}`} onClick={() => onDelete(selected)}><Trash2 size={16} /></button>
            </span>
          </div>
          {mode === 'edit' && <EditSet key={selected._id} set={selected} tas={tas} onSaved={done} onCancel={() => setMode(null)} />}
          {mode === 'add' && <AddCvs key={selected._id} set={selected} people={people} tas={tas} onSaved={done} onCancel={() => setMode(null)} />}
        </div>
      )}
    </section>
  );
}
