import { useState } from 'react';
import { X } from 'lucide-react';
import { checkSubmissionSet, createSetWithUpload } from '../api/submissionSets';
import { addCvsTo, filesOf, missingIn, newGroup, tasOf } from '../utils/setCvs';
import { todayLocal } from '../utils/weeks';
import DateInput from './DateInput';
import SetCvs from './SetCvs';
import SetWarnings from './SetWarnings';
import './NewSetForm.css';

const idOf = (ta) => String(ta?._id || ta);

// A set as it was sent to the client: its date, its CVs and who found each one
export default function NewSetForm({ position, people, tas, nextNumber, onClose, onCreated }) {
  const [number, setNumber] = useState('');
  const [sentOn, setSentOn] = useState('');
  const [groups, setGroups] = useState(() => [newGroup(people.length === 1 ? idOf(people[0]) : '')]);
  const [leftOut, setLeftOut] = useState([]); // sent before, so not counted again
  const [warnings, setWarnings] = useState(null); // null = not checked yet
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);

  const change = (set) => (next) => {
    set(next);
    setWarnings(null);
    setProblem('');
  };
  const leaveOut = (names) => {
    change(setGroups)(groups.map(g => ({ ...g, files: g.files.filter(f => !names.includes(f.name)) })));
    setLeftOut([...leftOut, ...names.map(n => n.replace(/\.[^.]+$/, ''))]);
  };

  const save = async (event) => {
    event.preventDefault();
    if (!sentOn) return setProblem('Choose the date the set was sent to the client.');
    const missing = missingIn(groups);
    if (missing) return setProblem(missing);

    const sourcingTAs = tasOf(groups);
    setSaving(true);
    setProblem('');
    try {
      if (!warnings) {
        const found = await checkSubmissionSet({ positionId: position._id, sentToClientAt: sentOn, setNumber: number, sourcingTAs, files: filesOf(groups).map(f => f.name) });
        setWarnings(found);
        if (found.length) return setSaving(false);
      }
      const form = new FormData();
      form.append('positionId', position._id);
      form.append('sentToClientAt', sentOn);
      if (number) form.append('setNumber', number);
      form.append('sourcingTAs', JSON.stringify(sourcingTAs));
      if (leftOut.length) form.append('notes', `Sent again: ${leftOut.join(', ')}`);
      addCvsTo(form, groups);
      const { data } = await createSetWithUpload(form);
      await onCreated(data);
    } catch (err) {
      const data = err.response?.data;
      const failed = (data?.failed || []).map(f => `${f.fileName}: ${f.error}`).join(' ');
      setProblem(`${data?.error || 'The set was not saved. Please try again.'} ${failed}`.trim());
      setSaving(false);
    }
  };

  return (
    <div className="cv-submodal-overlay" onClick={e => e.target === e.currentTarget && !saving && onClose()}>
      <form className="cv-submodal new-set" role="dialog" aria-modal="true" aria-label="New set" onSubmit={save}>
        <header>
          <div><h3>New set</h3><p>{[position.client?.clientName, position.position].filter(Boolean).join(', ')}</p></div>
          <button type="button" className="icon-btn" aria-label="Close" disabled={saving} onClick={onClose}><X size={18} /></button>
        </header>
        <div className="new-set-body">
          <div className="new-set-line">
            <label>Sent to client<DateInput value={sentOn} max={todayLocal()} disabled={saving} onChange={e => change(setSentOn)(e.target.value)} /></label>
            <label>Set number<input type="number" min="1" max="999" step="1" value={number} placeholder={String(nextNumber)} disabled={saving} onChange={e => change(setNumber)(e.target.value)} /></label>
          </div>
          <SetCvs groups={groups} onChange={change(setGroups)} people={people} tas={tas} disabled={saving} />
          {problem && <p className="field-problem" role="alert">{problem}</p>}
          <SetWarnings warnings={warnings} onLeaveOut={leaveOut} />
        </div>
        <footer>
          <button type="button" className="btn-secondary" disabled={saving} onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : warnings?.length ? 'Save anyway' : 'Save set'}</button>
        </footer>
      </form>
    </div>
  );
}
