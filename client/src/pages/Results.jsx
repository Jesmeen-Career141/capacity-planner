import { useMemo, useState } from 'react';
import PositionLink from '../components/PositionLink';
import { useQuery } from '@tanstack/react-query';
import { getPositionProgress, getResults } from '../api/planning';
import { getPositions } from '../api/positions';
import { sharedNotSent } from '../utils/sharedCvs';
import { addDays, mondayOf, showDay, todayLocal } from '../utils/weeks';
import ProgressTags from '../components/ProgressTags';
import Skeleton from '../components/Skeleton';
import TabPill from '../components/TabPill';
import DateInput from '../components/DateInput';
import './Results.css';

const NO_TA = 'none';
const wentToInterview = (cv) => Boolean(cv.heldRound) || cv.interviews.some(i => ['Completed', 'Scheduled', 'Rescheduled'].includes(i.status));

const STEPS = [
  { key: 'shared', label: 'CVs shared', hint: 'by the TA to us' },
  { key: 'int', label: 'Int shortlist', hint: 'sent to the client', test: cv => cv.int },
  { key: 'ext', label: 'Ext shortlist', hint: 'chosen by the client', test: cv => cv.ext },
  { key: 'interviewed', label: 'Interviews', hint: 'people interviewed or booked', test: wentToInterview },
  { key: 'withdrew', label: 'Withdrew', hint: 'left the process', test: cv => cv.withdrew },
  { key: 'placed', label: 'Placed', hint: 'got the job', test: cv => cv.placed },
];

function periods() {
  const today = todayLocal();
  const monday = mondayOf(today);
  const month = `${today.slice(0, 7)}-01`;
  const lastMonthEnd = addDays(month, -1);
  return [
    { label: 'This week', from: monday, to: addDays(monday, 6) },
    { label: 'Last week', from: addDays(monday, -7), to: addDays(monday, -1) },
    { label: 'This month', from: month, to: today },
    { label: 'Last month', from: `${lastMonthEnd.slice(0, 7)}-01`, to: lastMonthEnd },
    { label: 'All time', from: '', to: '' },
  ];
}

const emptyTotals = () => Object.fromEntries(STEPS.map(s => [s.key, 0]));

function addUp(cvs, shares, keyOf, labelOf) {
  const rows = new Map();
  const totalsOf = (item) => {
    const key = keyOf(item);
    if (!rows.has(key)) rows.set(key, { key, ...labelOf(item), totals: emptyTotals() });
    return rows.get(key).totals;
  };
  shares.forEach(s => { totalsOf(s).shared += s.count; });
  cvs.forEach(cv => {
    const totals = totalsOf(cv);
    totals.shared += 1;
    STEPS.forEach(step => { if (step.test?.(cv)) totals[step.key] += 1; });
  });
  return [...rows.values()].sort((a, b) => b.totals.int - a.totals.int || a.name.localeCompare(b.name));
}

function lastStep(cv) {
  if (cv.withdrew) return /^candidate withdrew$/i.test(cv.withdrawReason || 'candidate withdrew') ? 'Withdrew' : `Withdrew: ${cv.withdrawReason}`;
  if (cv.placed) return 'Placed';
  if (cv.outcome && cv.outcome !== 'In Progress') return cv.outcome;
  const round = cv.interviews.at(-1);
  if (round) {
    const decision = round.decision && round.decision !== 'Pending' ? ` (${round.decision})` : '';
    return `${round.round}: ${round.status.toLowerCase()}, ${showDay(round.date)}${decision}`;
  }
  if (cv.ext) return 'Chosen by the client, no interview entered';
  if (cv.rejected) return 'Not chosen by the client';
  return cv.int ? 'Waiting for the client' : 'Not sent';
}

function People({ title, people, onClose }) {
  return (
    <section className="results-panel" aria-label={title}>
      <header>
        <h2>{title} <span>{people.length}</span></h2>
        <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
      </header>
      <div className="results-scroll">
        <table>
          <thead>
            <tr><th className="num">No.</th><th>Candidate</th><th>Position</th><th>TA</th><th>Sent</th><th>Last step</th><th>Feedback</th></tr>
          </thead>
          <tbody>
            {people.map((cv, i) => (
              <tr key={cv._id}>
                <td className="num">{i + 1}</td>
                <td>{cv.name.replace(/\s*career\s?141\s*/i, ' ').trim() || cv.name}</td>
                <td><PositionLink id={cv.positionId}>{cv.position}</PositionLink><small>{cv.client}</small></td>
                <td>{cv.ta || 'Not recorded'}</td>
                <td className="nowrap">{showDay(cv.date, { day: 'numeric', month: 'short', year: '2-digit' })}<small>{cv.set || 'No set'}</small></td>
                <td>{lastStep(cv)}</td>
                <td>{cv.feedback || cv.interviews.map(r => r.feedback).filter(Boolean).at(-1) || '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function InProgress({ client, ta }) {
  const { data: progress = [], isLoading, error } = useQuery({
    queryKey: ['positions', 'progress'], queryFn: getPositionProgress, refetchOnMount: 'always',
  });
  const { data: positions = [] } = useQuery({ queryKey: ['positions', 'all'], queryFn: () => getPositions().then(res => res.data) });
  if (isLoading) return <Skeleton rows={6} />;
  if (error) return <p className="results-note">This could not be loaded. Please refresh the page.</p>;

  const byId = new Map(positions.map(p => [p._id, p]));
  const isTheirs = (info) => ta === NO_TA
    ? !info.assignee
    : [info.assignee, ...(info.parallelAssignees || [])].some(person => person?._id === ta);
  const rows = progress
    .filter(p => p.isMoving && byId.has(p.position))
    .map(p => ({ ...p, info: byId.get(p.position) }))
    .filter(({ info }) => (!client || info.client?._id === client) && (!ta || isTheirs(info)))
    .sort((a, b) => Number(Boolean(b.nextInterview)) - Number(Boolean(a.nextInterview))
      || b.interviewed - a.interviewed || b.inProcess - a.inProcess);

  return (
    <>
      <p className="results-note">
        Open positions with an interview or a candidate the client chose.
      </p>
      {rows.length === 0 ? <p className="results-note">Nothing here for this choice.</p> : (
        <div className="results-scroll">
          <table>
            <thead>
              <tr>
                <th className="num">No.</th><th>Position</th><th>TA</th><th>Next interview</th>
                <th className="num">Interviewed</th><th className="num">Still in process</th><th>To look at</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.position}>
                  <td className="num">{i + 1}</td>
                  <td><PositionLink id={r.position}>{r.info.position}</PositionLink><small>{r.info.client?.clientName}</small></td>
                  <td>{r.info.assignee?.name || 'No TA'}</td>
                  <td>{r.nextInterview ? showDay(r.nextInterview) : '–'}</td>
                  <td className="num">{r.interviewed || '–'}</td>
                  <td className="num">{r.inProcess || '–'}</td>
                  <td><ProgressTags progress={r} max={r.problems.length} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export default function Results() {
  const choices = useMemo(() => periods(), []);
  const [period, setPeriod] = useState(choices[2]);
  const [ta, setTa] = useState('');
  const [client, setClient] = useState('');
  const [view, setView] = useState('ta');
  const [people, setPeople] = useState(null); // { step, key, name }
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['results'], queryFn: getResults, refetchOnMount: 'always' });

  const options = useMemo(() => {
    const all = [...(data?.cvs || []), ...(data?.shares || [])];
    const collect = (id, name) => [...new Map(all.filter(r => r[id]).map(r => [r[id], r[name]]))]
      .sort((a, b) => a[1].localeCompare(b[1]));
    return { tas: collect('taId', 'ta'), clients: collect('clientId', 'client') };
  }, [data]);

  const notSent = useMemo(() => sharedNotSent(data?.cvs || [], data?.shares || []), [data]);
  const { cvs, shares } = useMemo(() => {
    const keep = (r) => {
      const day = String(r.date).slice(0, 10);
      return (!period.from || day >= period.from) && (!period.to || day <= period.to)
        && (!client || r.clientId === client) && (!ta || (ta === NO_TA ? !r.taId : r.taId === ta));
    };
    return { cvs: (data?.cvs || []).filter(keep), shares: notSent.filter(keep) };
  }, [data, notSent, period, client, ta]);

  const total = addUp(cvs, shares, () => 'all', () => ({ name: 'Total' }))[0]?.totals || emptyTotals();
  const rowKey = view === 'ta' ? (r) => r.taId || NO_TA : (r) => r.positionId;
  const rows = addUp(cvs, shares, rowKey, view === 'ta'
    ? (r) => ({ name: r.ta || 'TA not recorded' })
    : (r) => ({ name: r.position, note: r.client, positionId: r.positionId }));

  const step = people && STEPS.find(s => s.key === people.step);
  const shown = people ? cvs.filter(cv => step.test(cv) && (!people.key || rowKey(cv) === people.key)) : [];
  const choose = (change) => { setPeople(null); change(); };
  const showPeople = (next) => {
    setPeople(next);
    document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="app-page-container results">
      <header className="results-head">
        <h1>Results</h1>
        <div className="results-filters">
          <div className="results-switch" role="group" aria-label="Period">
            {choices.map(c => (
              <button key={c.label} type="button" aria-pressed={period.label === c.label} className={period.label === c.label ? 'has-pill' : ''} onClick={() => choose(() => setPeriod(c))}>{period.label === c.label && <TabPill group="period" />}{c.label}</button>
            ))}
          </div>
          <label>From <DateInput value={period.from} max={period.to || undefined} onChange={e => choose(() => setPeriod({ label: '', from: e.target.value, to: period.to }))} /></label>
          <label>To <DateInput value={period.to} min={period.from || undefined} onChange={e => choose(() => setPeriod({ label: '', from: period.from, to: e.target.value }))} /></label>
          <label>TA
            <select value={ta} onChange={e => choose(() => setTa(e.target.value))}>
              <option value="">All</option>
              {options.tas.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              <option value={NO_TA}>Not recorded</option>
            </select>
          </label>
          <label>Client
            <select value={client} onChange={e => choose(() => setClient(e.target.value))}>
              <option value="">All</option>
              {options.clients.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        </div>
      </header>

      {isLoading && <Skeleton tiles={6} />}
      {error && <p className="results-panel">The results could not be loaded. <button type="button" className="btn-secondary" onClick={() => refetch()}>Try again</button></p>}
      {data && (
        <>
          <div className="results-steps">
            {STEPS.map(s => {
              const missing = s.key === 'shared' && !total.shared;
              return (
                <button key={s.key} type="button" disabled={!s.test || !total[s.key]} onClick={() => showPeople({ step: s.key, name: '' })}>
                  <span>{s.label}</span>
                  <strong>{missing ? '–' : total[s.key]}</strong>
                  <small>{missing ? 'not recorded yet' : s.hint}</small>
                </button>
              );
            })}
          </div>

          {people && <People title={`${step.label}${people.name ? `: ${people.name}` : ''}`} people={shown} onClose={() => setPeople(null)} />}

          <section className="results-panel">
            <div className="results-switch" role="group" aria-label="Show">
              {[['ta', 'By TA'], ['position', 'By position'], ['progress', 'In progress now']].map(([key, label]) => (
                <button key={key} type="button" aria-pressed={view === key} className={view === key ? 'has-pill' : ''} onClick={() => choose(() => setView(key))}>{view === key && <TabPill group="results" />}{label}</button>
              ))}
            </div>
            {view === 'progress' ? <InProgress client={client} ta={ta} /> : (
              <>
                <p className="results-note">Counted by the date the CVs were sent to the client. CVs shared = the CVs we sent + the ones a TA shared that we did not send. Click a number to see the people.</p>
                {rows.length === 0 ? <p className="results-note">No CVs in this period.</p> : (
                  <div className="results-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th className="num">No.</th><th>{view === 'ta' ? 'TA' : 'Position'}</th>
                          {STEPS.map(s => <th key={s.key} className="num">{s.label}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r, i) => (
                          <tr key={r.key}>
                            <td className="num">{i + 1}</td>
                            <td>{r.positionId ? <PositionLink id={r.positionId}>{r.name}</PositionLink> : r.name}{r.note && <small>{r.note}</small>}</td>
                            {STEPS.map(s => (
                              <td key={s.key} className="num">
                                {!r.totals[s.key] && '–'}
                                {r.totals[s.key] > 0 && !s.test && r.totals[s.key]}
                                {r.totals[s.key] > 0 && s.test && (
                                  <button type="button" aria-label={`${s.label}, ${r.name}: ${r.totals[s.key]}`} onClick={() => showPeople({ step: s.key, key: r.key, name: r.name })}>
                                    {r.totals[s.key]}
                                  </button>
                                )}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
