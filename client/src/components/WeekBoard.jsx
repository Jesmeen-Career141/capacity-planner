import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { getWeeklyAllocationsBatch } from '../api/weeklyAllocations';
import { roleChipStyle } from '../utils/roleChip';
import { addDays, showDay, todayLocal } from '../utils/weeks';
import FloatWindow from './FloatWindow';
import './FloatingPositions.css';
import './WeekBoard.css';

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const loadWeek = (week, sunday) => getWeeklyAllocationsBatch(week, sunday, Date.now()).then(res => res.data);
const isBusy = (cell) => Boolean(cell && (cell.position || cell.position2 || cell.addOns?.length || cell.leave?.type));

/**
 * The TA Board of one week, in a window beside the Ranking: one card per TA, the days from top to bottom.
 * It follows the week and the TA chosen in the Ranking. Only for looking: a click on a position opens its card.
 */
export default function WeekBoard({ week, taId, size, onPlace, onOpen, onClose }) {
  const sunday = addDays(week, 6);
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['weeklyAllocations', 'week', week],
    queryFn: () => loadWeek(week, sunday),
  });
  const grid = data.find(g => String(g.weekStart).slice(0, 10) === week)?.grid || [];
  const rows = grid.filter(row => (taId ? row.ta._id === taId : DAYS.some(day => isBusy(row.days?.[day]))));
  const today = todayLocal();

  const pill = (position, kind) => position && (
    <button key={`${kind}-${position._id}`} type="button" className={kind === 'addOn' ? 'week-pill week-pill--add-on' : 'week-pill'} style={kind === 'addOn' ? undefined : roleChipStyle(position.position)} onClick={() => onOpen(position)}>
      {kind === 'addOn' && '+ '}{position.client?.clientName || 'No client'} — {position.position}
    </button>
  );

  return createPortal(
    <FloatWindow
      placeKey="ranking-week-side"
      size={size}
      onPlace={onPlace}
      shrinkTo="#show-week-board"
      label="TA Board of this week"
      title={<>TA Board <span>{showDay(week)} to {showDay(sunday)}</span></>}
      closeLabel="Close the TA Board window"
      onClose={onClose}
    >
      <div className="week-board">
        {rows.length > 0 ? (
          rows.map(row => (
            <section key={row.ta._id}>
              <h3>{row.ta.name}</h3>
              <dl>
                {DAYS.filter(day => isBusy(row.days?.[day])).map(day => {
                  const cell = row.days[day];
                  const date = addDays(week, DAYS.indexOf(day));
                  return (
                    <div key={day} className={date === today ? 'week-day week-day--today' : 'week-day'}>
                      <dt>{showDay(date, { weekday: 'short', day: 'numeric' })}</dt>
                      <dd>
                        {cell.leave?.type
                          ? <span className="week-pill week-pill--leave">{cell.leave.type === 'holiday' ? 'Holiday' : 'Leave'}</span>
                          : <>{pill(cell.position, 'main')}{pill(cell.position2, 'second')}{(cell.addOns || []).map(p => pill(p, 'addOn'))}</>}
                      </dd>
                    </div>
                  );
                })}
              </dl>
              {!DAYS.some(day => isBusy(row.days?.[day])) && <p>Nothing on the TA Board this week.</p>}
            </section>
          ))
        ) : (
          <p>{isLoading ? 'Loading…' : error ? 'The TA Board could not be loaded.' : 'Nothing on the TA Board this week.'}</p>
        )}
      </div>
    </FloatWindow>,
    document.getElementById('root') || document.body
  );
}
