import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { addDays, mondayOf, showDay, todayLocal } from '../utils/weeks';
import './DateInput.css';

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MOVES = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

// The first day of a month, some months away from the given day
const monthFrom = (day, n = 0) => {
  const [year, month] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + n, 1)).toISOString().slice(0, 10);
};

// Same as typing the date, so every form gets its normal change event
const write = (input, value) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

function Calendar({ input, value, min, max, required, byKeyboard, onClose }) {
  const today = todayLocal();
  const chosen = DAY.test(value) ? value : '';
  const [seen, setSeen] = useState(chosen);
  const [month, setMonth] = useState(monthFrom(chosen || today));
  const [pickMonth, setPickMonth] = useState(false);
  const [active, setActive] = useState(byKeyboard ? chosen || today : null);
  const [place, setPlace] = useState(null);
  const box = useRef(null);

  // Typing another date in the field turns the calendar to that month
  if (chosen !== seen) {
    setSeen(chosen);
    if (chosen) setMonth(monthFrom(chosen));
  }

  useLayoutEffect(() => {
    const at = input.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = box.current;
    const below = at.bottom + 6;
    const fits = below + height <= window.innerHeight - 8;
    setPlace({
      top: Math.max(8, fits ? below : Math.min(at.top - 6 - height, window.innerHeight - height - 8)),
      left: Math.max(8, Math.min(at.left, window.innerWidth - width - 8)),
    });
  }, [input]);

  useEffect(() => {
    // A hidden box cannot take the focus, so this waits until the calendar has its place
    if (active && place) box.current.querySelector(`[data-day="${active}"]`)?.focus();
  }, [active, month, place]);

  useEffect(() => {
    const outside = (e) => { if (!box.current?.contains(e.target) && e.target !== input) onClose(); };
    const key = (e) => {
      if (e.key === 'Tab' && !box.current?.contains(e.target)) onClose();
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation(); // only the calendar closes, not the window it is in
      onClose();
      input.focus();
    };
    window.addEventListener('mousedown', outside, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('scroll', outside, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('mousedown', outside, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('scroll', outside, true);
      window.removeEventListener('resize', onClose);
    };
  }, [input, onClose]);

  const allowed = (day) => (!min || day >= min) && (!max || day <= max);
  const choose = (day) => {
    write(input, day);
    onClose();
    input.focus();
  };
  const turn = (n) => {
    setActive(null);
    setMonth(monthFrom(month, pickMonth ? n * 12 : n));
  };
  const move = (e) => {
    const step = MOVES[e.key];
    const from = e.target.dataset.day;
    if (!step || !from) return;
    e.preventDefault();
    const next = addDays(from, step);
    if (!allowed(next)) return;
    setActive(next);
    setMonth(monthFrom(next));
  };

  const first = mondayOf(month);
  const year = month.slice(0, 4);

  return createPortal(
    <div ref={box} className="date-popup" role="dialog" aria-label="Choose a date" style={place || { visibility: 'hidden', top: 0, left: 0 }} onClick={e => e.stopPropagation()}>
      <div className="date-popup-top">
        <button type="button" className="date-popup-title" aria-expanded={pickMonth} onClick={() => setPickMonth(!pickMonth)}>
          {pickMonth ? year : showDay(month, { month: 'long', year: 'numeric' })}<ChevronDown size={15} aria-hidden="true" />
        </button>
        <button type="button" className="date-popup-arrow" aria-label={pickMonth ? 'Previous year' : 'Previous month'} onClick={() => turn(-1)}><ChevronLeft size={17} /></button>
        <button type="button" className="date-popup-arrow" aria-label={pickMonth ? 'Next year' : 'Next month'} onClick={() => turn(1)}><ChevronRight size={17} /></button>
      </div>
      {pickMonth ? (
        <div className="date-popup-months">
          {MONTHS.map((name, i) => {
            const start = monthFrom(`${year}-01-01`, i);
            return (
              <button key={name} type="button" aria-pressed={chosen.slice(0, 7) === start.slice(0, 7)} onClick={() => { setMonth(start); setPickMonth(false); }}>{name}</button>
            );
          })}
        </div>
      ) : (
        <div className="date-popup-days" onKeyDown={move}>
          {WEEKDAYS.map(name => <span key={name}>{name}</span>)}
          {Array.from({ length: 42 }, (_, i) => addDays(first, i)).map(day => (
            <button
              key={day}
              type="button"
              data-day={day}
              className={`${day.slice(0, 7) === month.slice(0, 7) ? '' : 'is-other '}${day === today ? 'is-today' : ''}`}
              aria-label={showDay(day, { day: 'numeric', month: 'long', year: 'numeric' })}
              aria-pressed={day === chosen}
              disabled={!allowed(day)}
              onClick={() => choose(day)}
            >
              {Number(day.slice(8))}
            </button>
          ))}
        </div>
      )}
      <div className="date-popup-bottom">
        {!required && <button type="button" disabled={!chosen} onClick={() => choose('')}>Clear</button>}
        <button type="button" disabled={!allowed(today)} onClick={() => choose(today)}>Today</button>
      </div>
    </div>,
    document.getElementById('root') || document.body
  );
}

/**
 * A date field with our own calendar. The field itself is the normal one, so typing a date,
 * `required`, `min` and `max` work as always. Phones keep their own date picker.
 */
export default function DateInput({ className = '', ...props }) {
  const [open, setOpen] = useState(null); // the field, and whether it was opened with the keyboard
  const [close] = useState(() => () => setOpen(null));
  const show = (input, byKeyboard) => { if (!props.disabled && !props.readOnly) setOpen({ input, byKeyboard }); };

  return (
    <>
      <input
        {...props}
        type="date"
        className={`date-input ${className}`}
        onClick={(e) => { if (!window.matchMedia('(pointer: coarse)').matches) show(e.currentTarget, false); }}
        onKeyDown={(e) => {
          if (e.key === 'F4' || e.key === ' ' || (e.altKey && e.key === 'ArrowDown')) {
            e.preventDefault();
            show(e.currentTarget, true);
          } else if (e.key === 'Enter') close();
        }}
      />
      {open && <Calendar {...open} value={props.value || ''} min={props.min} max={props.max} required={props.required} onClose={close} />}
    </>
  );
}
