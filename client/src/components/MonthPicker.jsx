import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import './DateInput.css'; // looks the same as the calendar of the date fields
import './MonthPicker.css';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * Goes from month to month with the arrows, or opens a year to choose from.
 * @param months   [{ year, monthIndex }] in order, the months that can be chosen
 * @param current  the place of this month in that list
 */
export default function MonthPicker({ months, value, current, onChange }) {
  const [year, setYear] = useState(null); // the year on show; null = closed
  const [place, setPlace] = useState(null);
  const button = useRef(null);
  const box = useRef(null);
  const open = year !== null;
  const chosen = months[value];
  const last = months.length - 1;

  useLayoutEffect(() => {
    if (!open) return;
    const at = button.current.getBoundingClientRect();
    const width = box.current.offsetWidth;
    setPlace({ top: at.bottom + 8, left: Math.max(8, Math.min(at.left + at.width / 2 - width / 2, window.innerWidth - width - 8)) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (e) => { if (!box.current?.contains(e.target) && !button.current?.contains(e.target)) setYear(null); };
    const escape = (e) => { if (e.key === 'Escape') { setYear(null); button.current?.focus(); } };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    window.addEventListener('scroll', outside, true);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('scroll', outside, true);
    };
  }, [open]);

  const choose = (index) => {
    onChange(index);
    setYear(null);
  };

  return (
    <div className="month-picker" role="group" aria-label="Month">
      <button type="button" aria-label="Previous month" disabled={value <= 0} onClick={() => choose(value - 1)}><ChevronLeft size={17} /></button>
      <button ref={button} type="button" className="month-picker-name" aria-haspopup="dialog" aria-expanded={open} onClick={() => { setPlace(null); setYear(open ? null : chosen.year); }}>
        <CalendarDays size={15} aria-hidden="true" />{MONTHS[chosen.monthIndex]} {chosen.year}<ChevronDown size={14} aria-hidden="true" />
      </button>
      <button type="button" aria-label="Next month" disabled={value >= last} onClick={() => choose(value + 1)}><ChevronRight size={17} /></button>

      {open && createPortal(
        <div ref={box} className="date-popup" role="dialog" aria-label="Choose a month" style={place || { visibility: 'hidden', top: 0, left: 0 }}>
          <div className="date-popup-top">
            <span className="month-picker-year">{year}</span>
            <button type="button" className="date-popup-arrow" aria-label="Previous year" disabled={year <= months[0].year} onClick={() => setYear(year - 1)}><ChevronLeft size={17} /></button>
            <button type="button" className="date-popup-arrow" aria-label="Next year" disabled={year >= months[last].year} onClick={() => setYear(year + 1)}><ChevronRight size={17} /></button>
          </div>
          <div className="date-popup-months">
            {MONTHS.map((name, monthIndex) => {
              const index = months.findIndex(m => m.year === year && m.monthIndex === monthIndex);
              return (
                <button key={name} type="button" className={index === current ? 'is-today' : ''} aria-label={`${name} ${year}`} aria-pressed={index === value} disabled={index < 0} onClick={() => choose(index)}>
                  {name.slice(0, 3)}
                </button>
              );
            })}
          </div>
          <div className="date-popup-bottom">
            <button type="button" disabled={value === current} onClick={() => choose(current)}>This month</button>
          </div>
        </div>,
        document.getElementById('root') || document.body
      )}
    </div>
  );
}
