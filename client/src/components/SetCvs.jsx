import { useState } from 'react';
import { FileUp, Plus, X } from 'lucide-react';
import { filesOf, newGroup } from '../utils/setCvs';
import './SetCvs.css';

const MAX_FILES = 10;
const MAX_MB = 10;
const idOf = (ta) => String(ta?._id || ta);

// One TA and all the CVs they found
function Group({ group, canRemove, people, others, taken, onTa, onAdd, onTakeOut, onRemove }) {
  const [over, setOver] = useState(false);
  const { files } = group;
  const options = (list) => list.map(ta => <option key={idOf(ta)} value={idOf(ta)} disabled={taken.includes(idOf(ta))}>{ta.name}</option>);
  const drop = (event) => {
    event.preventDefault();
    setOver(false);
    onAdd(event.dataTransfer.files);
  };

  return (
    <div className="set-group">
      <div className="set-group-top">
        <select aria-label="Found by" value={group.ta} onChange={e => onTa(e.target.value)}>
          <option value="">Choose the TA</option>
          {people.length > 0 && <optgroup label="On this position">{options(people)}</optgroup>}
          <optgroup label="Other TAs">{options(others)}</optgroup>
        </select>
        {files.length > 0 && <span>{files.length} {files.length === 1 ? 'CV' : 'CVs'}</span>}
        {canRemove && <button type="button" className="icon-btn" aria-label="Remove this TA" title="Remove this TA" onClick={onRemove}><X size={16} /></button>}
      </div>
      {files.length > 0 && (
        <ul>
          {files.map(file => (
            <li key={`${file.name}-${file.size}`}>
              <span title={file.name}>{file.name.replace(/\.[^.]+$/, '')}</span>
              <button type="button" className="icon-btn" aria-label={`Take out ${file.name}`} title="Take out" onClick={() => onTakeOut(file)}><X size={14} /></button>
            </li>
          ))}
        </ul>
      )}
      <label className={`set-drop${over ? ' is-over' : ''}${files.length ? ' is-small' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
        <FileUp size={17} aria-hidden="true" />
        <span><b>{files.length ? 'Add more' : 'Choose CVs'}</b> or drop them here</span>
        <input type="file" multiple accept=".pdf,.doc,.docx" aria-label="Choose CVs" onChange={(e) => { onAdd(e.target.files); e.target.value = ''; }} />
      </label>
    </div>
  );
}

/**
 * The CVs of a set, in one box for each TA, so nobody has to mark the CVs one by one.
 * `people` are the TAs of this position and come first in the list.
 */
export default function SetCvs({ groups, onChange, people, tas, disabled }) {
  const [problems, setProblems] = useState([]);
  const others = tas.filter(ta => !people.some(p => idOf(p) === idOf(ta)));
  const change = (key, changes) => onChange(groups.map(g => (g.key === key ? { ...g, ...changes } : g)));

  const add = (group, list) => {
    const now = filesOf(groups);
    const wrong = [];
    const fine = [...list].filter((file) => {
      if (!/\.(pdf|docx?)$/i.test(file.name)) wrong.push(`${file.name} is not a PDF or Word file.`);
      else if (file.size > MAX_MB * 1024 * 1024) wrong.push(`${file.name} is larger than ${MAX_MB} MB.`);
      else if (now.some(f => f.name === file.name && f.size === file.size)) wrong.push(`${file.name} is already here.`);
      else return true;
      return false;
    });
    const room = MAX_FILES - now.length;
    if (fine.length > room) wrong.push(`Only ${MAX_FILES} CVs at a time. Save these first, then add the others to the same set.`);
    setProblems(wrong);
    if (fine.length && room > 0) change(group.key, { files: [...group.files, ...fine.slice(0, room)] });
  };

  return (
    <fieldset className="set-cvs" disabled={disabled}>
      <legend>Found by</legend>
      {groups.map(group => (
        <Group
          key={group.key}
          group={group}
          canRemove={groups.length > 1}
          people={people}
          others={others}
          taken={groups.filter(g => g !== group).map(g => g.ta)}
          onTa={ta => change(group.key, { ta })}
          onAdd={list => add(group, list)}
          onTakeOut={file => change(group.key, { files: group.files.filter(f => f !== file) })}
          onRemove={() => onChange(groups.filter(g => g !== group))}
        />
      ))}
      {problems.map(text => <p key={text} className="field-problem" role="alert">{text}</p>)}
      <button type="button" className="set-more" onClick={() => onChange([...groups, newGroup()])}><Plus size={15} /> Another TA</button>
    </fieldset>
  );
}
