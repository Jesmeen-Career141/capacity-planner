import { Fragment, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { getMyWork } from '../api/auth';
import { useLiveRefresh } from '../hooks/useLiveRefresh';
import { formatSalary } from '../utils/salaryFormatter';
import { useAuth } from '../auth/AuthContext';
import JobDescriptionCard from '../components/JobDescriptionCard';
import Skeleton from '../components/Skeleton';
import { PLEVEL_COLORS, STATUS_COLORS } from '../utils/positionColors';
import { addDays, showDay } from '../utils/weeks';
import './MyWork.css';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const shiftMonth = (month, by) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};
const shortDate = (value) => (value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '–');
const ROLES = { Main: 'Main', Parallel: 'Helping' };
const count = (value) => (value === null || value === undefined || value === '' ? '–' : value);

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  return hour < 17 ? 'Good afternoon' : 'Good evening';
}

function packageText(p) {
  const text = formatSalary(p.salary, p.packageRange);
  if (!text) return 'Not entered';
  const extra = [];
  const hasAmount = p.salary && (p.salary.minAmount != null || p.salary.maxAmount != null);
  if (hasAmount && p.salary.period === 'monthly') extra.push('monthly');
  if (hasAmount && p.salary.basis === 'gross') extra.push('gross');
  return extra.length ? `${text}, ${extra.join(', ')}` : text;
}

function buildCells(month) {
  const [y, m] = month.split('-').map(Number);
  const blanks = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const total = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [
    ...Array.from({ length: blanks }, () => null),
    ...Array.from({ length: total }, (_, i) => `${month}-${pad(i + 1)}`),
  ];
}

export default function MyWork() {
  useLiveRefresh();
  const { user } = useAuth();
  const today = localDate(new Date());
  const [month, setMonth] = useState(today.slice(0, 7));
  const [open, setOpen] = useState(null); // the position whose sets and job description are shown
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['myWork', month],
    queryFn: () => getMyWork(month).then(res => res.data),
  });

  const byId = useMemo(() => new Map((data?.positions || []).map(p => [p._id, p])), [data]);
  const byDate = useMemo(() => new Map((data?.days || []).map(d => [d.date, d])), [data]);
  const cells = useMemo(() => buildCells(month), [month]);
  const boardDays = useMemo(() => {
    const totals = new Map();
    (data?.days || []).forEach(d =>
      new Set([...d.main, ...d.addOns]).forEach(id => totals.set(id, (totals.get(id) || 0) + 1)));
    return totals;
  }, [data]);

  const title = new Date(`${month}-01T00:00:00Z`)
    .toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  const job = (id, isAddOn) => {
    const p = byId.get(id);
    if (!p) return null;
    return (
      <div key={`${id}-${isAddOn}`} className={`mywork-job${isAddOn ? ' mywork-job--addon' : ''}`}>
        <strong>{p.position}</strong>
        <span>{p.client}{isAddOn ? ' · Add-on' : ''}</span>
      </div>
    );
  };

  return (
    <div className="app-page-container mywork">
      <header className="mywork-header">
        <div>
          <h1>My Work</h1>
          <p>{greeting()}, {user.name}</p>
        </div>
        <div className="mywork-month">
          <button type="button" className="btn-secondary" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={16} /></button>
          <strong aria-live="polite">{title}</strong>
          <button type="button" className="btn-secondary" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={16} /></button>
          <button type="button" className="btn-secondary" onClick={() => setMonth(today.slice(0, 7))}>This month</button>
        </div>
      </header>

      {isLoading && <Skeleton rows={10} />}
      {error && (
        <div className="mywork-panel mywork-empty">
          Your work could not be loaded. <button type="button" className="btn-secondary" onClick={() => refetch()}>Try again</button>
        </div>
      )}
      {data && !data.ta && (
        <div className="mywork-panel mywork-empty">Your login is not linked to a TA, so there is no work to show here.</div>
      )}

      {data?.ta && (
        <>
          {data.positions.some(p => p.rank) && (
            <section className="mywork-panel">
              <h2>This week, in this order <small>{showDay(data.rankingWeek)} to {showDay(addDays(data.rankingWeek, 6))}</small></h2>
              <ol className="mywork-ranking">
                {data.positions.filter(p => p.rank).map(p => (
                  <li key={p._id}><b>{p.rank}</b><div><strong>{p.position}</strong><span>{p.client}</span><span>{packageText(p)}</span></div></li>
                ))}
              </ol>
            </section>
          )}

          <section className="mywork-panel">
            <h2>Day by day</h2>
            <div className="mywork-scroll">
              <div className="mywork-calendar">
                {WEEKDAYS.map(d => <div key={d} className="mywork-weekday">{d}</div>)}
                {cells.map((date, i) => {
                  if (!date) return <div key={`blank-${i}`} />;
                  const day = byDate.get(date);
                  return (
                    <div key={date} className={`mywork-day${date === today ? ' mywork-day--today' : ''}`}>
                      <span className="mywork-date">{Number(date.slice(8))}{date === today && ' · Today'}</span>
                      {day?.leave && <div className="mywork-leave">{day.leave === 'holiday' ? 'Holiday' : 'Leave'}</div>}
                      {day?.main.map(id => job(id, false))}
                      {day?.addOns.map(id => job(id, true))}
                    </div>
                  );
                })}
              </div>
            </div>
            {data.days.length === 0 && <p className="mywork-note">Nothing is on the TA Board for you this month yet.</p>}
          </section>

          <section className="mywork-panel">
            <h2>My positions <small>{data.positions.length}</small></h2>
            {data.positions.length === 0 ? <p className="mywork-note">No positions are assigned to you.</p> : (
              <div className="mywork-scroll">
                <table className="mywork-table">
                  <thead>
                    <tr>
                      <th className="num">No.</th><th>Level</th><th>Position</th><th>Client</th><th>Status</th><th>Package</th><th>My role</th>
                      <th className="num" title="Days on the TA Board this month">Days</th><th className="num" title="All CVs sent to the client">Int</th>
                      <th className="num" title="The CVs you found">Mine</th><th className="num" title="Chosen by the client">Ext</th><th>Last set</th><th aria-label="More" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.positions.map((p, index) => {
                      const isOpen = open === p._id;
                      const last = p.sets.at(-1);
                      const mine = p.sets.reduce((sum, s) => sum + (s.foundBy.find(f => f.me)?.count || 0), 0);
                      const level = PLEVEL_COLORS[p.pLevel];
                      const status = STATUS_COLORS[p.status];
                      const pay = packageText(p);
                      const toggle = () => setOpen(isOpen ? null : p._id);
                      return (
                        <Fragment key={p._id}>
                          <tr className={isOpen ? 'mywork-row mywork-row--open' : 'mywork-row'} onClick={() => { if (!window.getSelection().toString()) toggle(); }}>
                            <td className="num mywork-quiet">{index + 1}</td>
                            <td><b className="mywork-level" style={{ background: level?.bg, color: level?.text }}>{p.pLevel}</b></td>
                            <td className="mywork-name" title={`${p.position} (${p.jobOrderId})`}><strong>{p.position}</strong></td>
                            <td className="mywork-client" title={p.client}>{p.client}</td>
                            <td><em style={{ background: status?.bg, color: status?.text }}>{p.status}</em></td>
                            <td className="mywork-package" title={pay}>{pay === 'Not entered' ? <i>Not entered</i> : pay}</td>
                            <td>{ROLES[p.assignedAs] || <i>On the board only</i>}{p.assignedAs && p.dateAssigned && <i> · {shortDate(p.dateAssigned)}</i>}</td>
                            <td className="num">{boardDays.get(p._id) || '–'}</td>
                            <td className="num"><strong>{count(p.intShortlist)}</strong></td>
                            <td className="num">{mine || '–'}</td>
                            <td className="num"><strong>{count(p.extShortlist)}</strong></td>
                            <td>{last ? <>{last.setNumber}<i> · {shortDate(last.sentToClientAt)}</i></> : <i>None yet</i>}</td>
                            <td><button type="button" className="icon-btn" aria-expanded={isOpen} aria-label={`Sets and job description of ${p.position}`} onClick={(e) => { e.stopPropagation(); toggle(); }}><ChevronDown size={16} /></button></td>
                          </tr>
                          {isOpen && (
                            <tr className="mywork-more">
                              <td colSpan={13}>
                                {p.sets.length > 0 && (
                                  <ul>
                                    {p.sets.map(s => (
                                      <li key={s._id} className={s.foundBy.some(f => f.me) ? 'is-mine' : ''}>
                                        <b>{s.setNumber} - {s.cvCount} {s.cvCount === 1 ? 'CV' : 'CVs'}</b>
                                        <span>{shortDate(s.sentToClientAt)}</span>
                                        {s.foundBy.length > 0 && <span>{s.foundBy.map(f => `${f.me ? 'You' : f.name}${s.foundBy.length > 1 ? ` ${f.count}` : ''}`).join(', ')}</span>}
                                      </li>
                                    ))}
                                  </ul>
                                )}
                                {p.hasJd ? <JobDescriptionCard positionId={p._id} /> : <p>No job description yet</p>}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
