import { useCallback, useEffect, useState } from 'react';
import CandidateName from './CandidateName';
import CandidateStep from './CandidateStep';
import PositionLink from './PositionLink';
import Skeleton from './Skeleton';
import { useCardClosed } from '../hooks/useCardClosed';
import { getInterviewTodo } from '../api/interviews';
import { errorText } from '../api/planning';
import { personName } from '../utils/interviews';
import { searchList } from '../utils/search';
import './InterviewTodo.css';

const BUCKETS = [
  ['today', 'Today', 'Interviews today.'],
  ['feedback', 'Get feedback', 'The interview is over. Ask the candidate and the client.'],
  ['arrange', 'Waiting for interview slot', 'Shortlisted, or going to the next round. The date and time are still needed.'],
  ['noAnswer', 'Candidate not answering', 'The client chose them, but they do not pick up. Call again.'],
  ['offer', 'Offered', 'Follow the offer until it is signed.'],
  ['coming', 'Coming up', 'Booked interviews. Nothing to do now.']
];
const FIRST = 8;
const DAY = 24 * 60 * 60 * 1000;
const minutes = (time = '') => {
  const [, h, m = 0, half] = time.match(/(\d{1,2})(?:[:.](\d{2}))?\s*([ap]m)?/i) || [0, 99];
  return ((h % 12) + (/pm/i.test(half) || (!half && h >= 12) ? 12 : 0)) * 60 + Number(m);
};
// The soonest interview first; for everything else, whoever has waited longest
const inOrder = (a, b) => new Date(a.since || 0) - new Date(b.since || 0) || minutes(a.step.time) - minutes(b.step.time);
const waited = (row) => {
  const days = row.since ? Math.floor((Date.now() - new Date(row.since)) / DAY) : 0;
  return ['feedback', 'arrange', 'noAnswer', 'offer'].includes(row.bucket) && days > 0 ? `${days} ${days === 1 ? 'day' : 'days'}` : '';
};

// What the team has to do for interviews now, in the order it matters
export default function InterviewTodo({ version, onChanged }) {
  const [rows, setRows] = useState(null);
  const [problem, setProblem] = useState('');
  const [ta, setTa] = useState('');
  const [search, setSearch] = useState('');
  const [full, setFull] = useState({});
  const [again, setAgain] = useState(0);

  useEffect(() => {
    let current = true;
    getInterviewTodo()
      .then(list => { if (current) { setRows(list.map(r => ({ ...r, name: personName(r.name) }))); setProblem(''); } })
      .catch(err => { if (current) setProblem(errorText(err, 'The list could not be loaded. Please refresh the page.')); });
    return () => { current = false; };
  }, [version, again]);
  useCardClosed(useCallback(() => setAgain(n => n + 1), []));

  if (problem) return <p role="alert" className="todo-empty">{problem}</p>;
  if (!rows) return <Skeleton rows={8} />;

  const tas = [...new Set(rows.map(r => r.ta).filter(Boolean))].sort();
  const shown = searchList(rows.filter(r => !ta || r.ta === ta), search, r => `${r.name} ${r.client} ${r.position}`).items;
  const moved = () => {
    setAgain(n => n + 1);
    onChanged?.();
  };

  return (
    <div className="todo">
      <div className="todo-bar">
        <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search a candidate, client or position" aria-label="Search" />
        <select value={ta} onChange={e => setTa(e.target.value)} aria-label="TA">
          <option value="">All TAs</option>
          {tas.map(name => <option key={name}>{name}</option>)}
        </select>
      </div>
      {shown.length === 0 && <p className="todo-empty">{rows.length ? 'Nobody matches this search.' : 'Nothing to do for interviews now.'}</p>}
      {BUCKETS.map(([key, title, help]) => {
        const list = shown.filter(r => r.bucket === key).sort(inOrder);
        if (!list.length) return null;
        return (
          <section key={key} className={`todo-group todo-group--${key}`}>
            <h2>{title} <b>{list.length}</b><small>{help}</small></h2>
            <ul>
              {(full[key] ? list : list.slice(0, FIRST)).map(row => (
                <li key={row.key}>
                  <span className="todo-who"><b><CandidateName cvId={row.cvId}>{row.name}</CandidateName></b>{row.contactNumber && <small>{row.contactNumber}</small>}</span>
                  <span className="todo-job"><PositionLink id={row.positionId}>{row.position}</PositionLink><small>{row.client}</small></span>
                  <CandidateStep step={row.step} name={row.name} cvId={row.cvId} interviewId={row.interviewId} onMoved={moved} />
                  <span className="todo-ta">{row.ta}</span>
                  <span className="todo-waited" title="How long this has been waiting">{waited(row)}</span>
                </li>
              ))}
            </ul>
            {list.length > FIRST && <button type="button" onClick={() => setFull(f => ({ ...f, [key]: !f[key] }))}>{full[key] ? 'Show fewer' : `Show all ${list.length}`}</button>}
          </section>
        );
      })}
    </div>
  );
}
