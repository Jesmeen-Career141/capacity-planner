import './PositionTeam.css';

const day = (date) => (date ? new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

// Which TAs have worked on this position, and why it was passed on
export default function PositionTeam({ position, tas }) {
  const nameOf = (ta) => ta?.name || tas.find(t => String(t._id) === String(ta?._id || ta))?.name || '—';
  const history = [...(position.assignmentHistory || [])].reverse();
  const rounds = (position.allocationRounds || []).filter(round => round.reason);
  if (!history.length && !rounds.length) return null;

  return (
    <section className="pos-team">
      <h3>Who worked on it</h3>
      <ul>
        {history.map((item, index) => (
          <li key={item._id || index}>
            <b>{nameOf(item.ta)}</b>
            <span>{item.role === 'Parallel' ? 'Helper' : 'Main'}</span>
            <span>{day(item.assignedAt)} – {item.unassignedAt ? day(item.unassignedAt) : <strong>now</strong>}</span>
          </li>
        ))}
      </ul>
      {rounds.length > 0 && (
        <details>
          <summary>Why it was given to each TA ({rounds.length})</summary>
          <ul>
            {rounds.map((round, index) => (
              <li key={round._id || index}><b>{nameOf(round.taAssigned)}</b><span>{day(round.dateAssigned)}</span><span>{round.reason}</span></li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
