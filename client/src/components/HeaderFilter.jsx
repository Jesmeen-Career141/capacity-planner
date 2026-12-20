import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, ListFilter } from 'lucide-react';
import { searchList } from '../utils/search';
import './HeaderFilter.css';

/**
 * A filter button and its list. The list lies above the page, so a table cannot cut it off,
 * and it uses the height of the screen before it starts to scroll.
 * An option with a `color` is shown as a coloured name; those all have the same width.
 */
export default function HeaderFilter({ options, value, onChange, allLabel = 'All', label, showLabel = false, searchable = false }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [place, setPlace] = useState(null);
  const button = useRef(null);
  const list = useRef(null);
  const chosen = options.find(o => o.value === value);
  const shown = searchable && typed ? searchList(options, typed, o => o.label).items : options;

  useLayoutEffect(() => {
    if (!open) return;
    const at = button.current.getBoundingClientRect();
    const top = at.bottom + 5;
    setPlace({ top, left: Math.max(8, Math.min(at.left, window.innerWidth - list.current.offsetWidth - 8)), maxHeight: Math.max(180, window.innerHeight - top - 10) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (event) => { if (!list.current?.contains(event.target) && !button.current?.contains(event.target)) setOpen(false); };
    const escape = (event) => { if (event.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);

  const choose = (next) => {
    onChange(next);
    setOpen(false);
  };
  const row = (key, text, color) => (
    <button key={key || 'all'} type="button" className="header-filter-option" aria-pressed={value === key} onClick={() => choose(key)}>
      <span className="hfo-check">{value === key && <Check size={14} />}</span>
      {color ? <span className="ta-chip" style={{ background: color.bg, color: color.text }}>{text}</span> : <span>{text}</span>}
    </button>
  );

  return (
    <span className="header-filter-wrap">
      <button
        ref={button}
        type="button"
        className={`header-filter-btn${value ? ' header-filter-btn--active' : ''}${showLabel ? ' header-filter-btn--pill' : ''}`}
        aria-expanded={open}
        aria-label={`Filter by ${label}${chosen ? `: ${chosen.label}` : ''}`}
        onClick={() => { setOpen(!open); setTyped(''); setPlace(null); }}
      >
        <ListFilter size={13} aria-hidden="true" />
        {showLabel && <>{label}: <b>{chosen ? chosen.label : allLabel}</b><ChevronDown size={12} aria-hidden="true" /></>}
      </button>
      {open && createPortal(
        <div ref={list} className="header-filter-dropdown" style={place || { visibility: 'hidden', top: 0, left: 0 }}>
          {searchable && (
            <input type="text" className="header-filter-search" placeholder={`Search ${label.toLowerCase()}`} value={typed} autoFocus onChange={e => setTyped(e.target.value)} />
          )}
          <div className="header-filter-options">
            {!typed && row('', allLabel)}
            {shown.map(o => row(o.value, o.label, o.color))}
            {shown.length === 0 && <p>Nothing found</p>}
          </div>
        </div>,
        document.getElementById('root') || document.body
      )}
    </span>
  );
}
