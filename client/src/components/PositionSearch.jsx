import { useEffect, useRef, useState } from 'react';
import { Search, Star, X } from 'lucide-react';
import './PositionSearch.css';

const SHOWN = 12;

// The typed words, marked inside the text
function Marked({ text, words }) {
  if (!text || words.length === 0) return text || '';
  const safe = words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return text.split(new RegExp(`(${safe.join('|')})`, 'gi')).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}

// A word that begins with what was typed comes first: "ana" means ANANTA, not "Manager"
const begins = (position, words) => words.every(word => [position.position, position.client?.clientName, position.assignee?.name, position.jobOrderId]
  .some(text => ` ${text || ''}`.toLowerCase().includes(` ${word}`) || `${text || ''}`.toLowerCase().includes(`-${word}`)));

/**
 * The search box of the position lists. Typing filters the table and also suggests positions
 * from every list; choosing one opens its card. Works with the arrow keys, Enter and Esc.
 */
export default function PositionSearch({ value, onChange, matches, similar, statusColors, onOpen }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const box = useRef(null);
  const typed = value.trim();
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  const best = matches.filter(p => begins(p, words));
  const shown = [...best, ...matches.filter(p => !best.includes(p))].slice(0, SHOWN);
  const isOpen = open && typed !== '';

  useEffect(() => {
    const outside = (event) => { if (!box.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, []);

  const type = (text) => {
    onChange(text);
    setActive(-1);
    setOpen(true);
  };
  const choose = (position) => {
    setOpen(false);
    onOpen(position);
  };
  const onKeyDown = (event) => {
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && typed && shown.length > 0) {
      event.preventDefault();
      const down = event.key === 'ArrowDown';
      setActive(isOpen ? (active + (down ? 1 : -1) + shown.length + (active < 0 && !down ? 1 : 0)) % shown.length : 0);
      setOpen(true);
    } else if (event.key === 'Enter') {
      if (isOpen && shown[active]) choose(shown[active]);
      else setOpen(false); // the table below is already filtered
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div className="pos-search" ref={box}>
      <Search size={16} className="pos-search-icon" aria-hidden="true" />
      <input
        type="text"
        name="positions_filter_search"
        role="combobox"
        aria-label="Search positions"
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls="pos-search-list"
        aria-activedescendant={isOpen && shown[active] ? `pos-search-${active}` : undefined}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck="false"
        data-lpignore="true"
        placeholder="Search position, client, JO number or TA"
        value={value}
        onChange={event => type(event.target.value)}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      {value && <button type="button" className="pos-search-clear" aria-label="Clear search" onClick={() => { onChange(''); setOpen(false); }}><X size={15} /></button>}

      {isOpen && (
        <div className="pos-search-panel">
          {similar && <p>Did you mean</p>}
          {shown.length === 0 && <p>No position found</p>}
          <ul id="pos-search-list" role="listbox" aria-label="Positions">
            {shown.map((p, i) => {
              const colour = statusColors[p.status] || { bg: '#f3f4f6', text: '#374151' };
              return (
                <li
                  key={p._id}
                  id={`pos-search-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseMove={() => i !== active && setActive(i)}
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => choose(p)}
                >
                  <span className="pos-search-name">
                    <span title={p.position}><Marked text={p.position} words={words} /></span>
                    {p.isEngaged && <Star size={12} aria-label="Confident" />}
                  </span>
                  <span className="pos-search-client"><Marked text={p.client?.clientName} words={words} /></span>
                  <span className="pos-search-ta"><Marked text={p.assignee?.name} words={words} /></span>
                  <span className="pos-search-status" style={{ background: colour.bg, color: colour.text }}>{p.status}</span>
                </li>
              );
            })}
          </ul>
          {matches.length > SHOWN && <p>{matches.length - SHOWN} more. Keep typing to find the right one.</p>}
        </div>
      )}
    </div>
  );
}
