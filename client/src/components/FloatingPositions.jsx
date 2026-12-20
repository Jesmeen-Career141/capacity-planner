import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Search } from 'lucide-react';
import FloatWindow from './FloatWindow';
import HeaderFilter from './HeaderFilter';
import { PLEVEL_COLORS, STATUS_COLORS } from '../utils/positionColors';
import { taOptions } from '../utils/taColors';
import { positionText, searchList } from '../utils/search';
import { useDragToDay } from '../hooks/useDragToDay';
import './FloatingPositions.css';

const byName = (a, b) => (a.client?.clientName || '').localeCompare(b.client?.clientName || '') || a.position.localeCompare(b.position);

/**
 * All open positions in a window that stays open over the TA Board. It can be moved by its top bar
 * and made bigger or smaller at any side or corner; both are remembered. A position is dragged from it onto a day.
 */
export default function FloatingPositions({ positions, tas, canDrop, onDrop, onOpen, onClose }) {
  const [search, setSearch] = useState('');
  const [ta, setTa] = useState('');
  const { item: dragged, label, take: takePosition, wasDragged } = useDragToDay(onDrop);

  // A helper who is also the main TA is shown once
  const people = (p) => [...new Map([p.assignee, ...(p.parallelAssignees || [])].filter(Boolean).map(person => [person._id, person])).values()];
  const ofTa = positions.filter(p => !ta || (ta === 'unassigned' ? !p.assignee : people(p).some(person => person._id === ta)));
  const shown = searchList(ofTa, search, positionText).items.slice().sort(byName);
  const groups = [['Positions', shown.filter(p => !p.isEngaged)], ['Confident', shown.filter(p => p.isEngaged)]];
  const colors = new Map(taOptions(tas).map(option => [option.value, option.color]));

  return createPortal(
    <>
    <FloatWindow
      placeKey="ta-board-positions-window"
      size={{ width: 640, height: 520 }}
      shrinkTo="#show-positions"
      label="All open positions"
      title={<>All open positions <span>{shown.length}</span></>}
      closeLabel="Close the positions window"
      className={`${dragged ? 'float-positions--dragging ' : ''}${canDrop ? 'float-positions--can-drop' : ''}`}
      onClose={onClose}
    >
      <div className="float-positions-filters">
        <label><Search size={15} aria-hidden="true" /><input type="search" aria-label="Search all open positions" placeholder="Search position, client or TA" value={search} onChange={e => setSearch(e.target.value)} /></label>
        <HeaderFilter options={taOptions(tas)} value={ta} onChange={setTa} label="TA" showLabel />
      </div>
      <div className="float-positions-list">
        {groups.map(([title, list]) => list.length > 0 && (
          <div key={title}>
            <h3>{title} <span>{list.length}</span><i>INT</i><i>EXT</i></h3>
            {list.map(p => {
              const level = PLEVEL_COLORS[p.pLevel];
              const status = STATUS_COLORS[p.status];
              return (
                <button
                  key={p._id}
                  type="button"
                  className="float-position"
                  onPointerDown={e => { if (canDrop) takePosition(e, p); }}
                  onClick={() => { if (!wasDragged()) onOpen(p); }}
                >
                  <b style={{ background: level?.bg, color: level?.text }}>{p.pLevel}</b>
                  <span className="float-position-name">{p.position}<small>{p.client?.clientName || 'No client'}</small></span>
                  <em style={{ background: status?.bg, color: status?.text }}>{p.status}</em>
                  <span className="float-position-tas">
                    {people(p).slice(0, 2).map(person => {
                      const color = colors.get(person._id);
                      return <span key={person._id} className="ta-chip" style={{ background: color?.bg || '#e5e7eb', color: color?.text || '#374151' }}>{person.name}</span>;
                    })}
                  </span>
                  <strong>{p.cvCount ?? '–'}</strong>
                  <strong>{p.extShortlistCount ?? '–'}</strong>
                </button>
              );
            })}
          </div>
        ))}
        {shown.length === 0 && <p>Nothing found</p>}
      </div>
      <footer>{canDrop ? 'Drag a position onto a day to assign it. Click it to open its card.' : 'Click a position to open its card. To assign by dragging, open the Weekly grid.'}</footer>
    </FloatWindow>
    {dragged && <div ref={label} className="dragged-position">{dragged.client?.clientName || 'No client'} — {dragged.position}</div>}
    </>,
    document.getElementById('root') || document.body
  );
}
