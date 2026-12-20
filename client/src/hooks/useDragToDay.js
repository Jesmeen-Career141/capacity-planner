import { useEffect, useRef, useState } from 'react';

const START = 6; // the mouse must move this far, so a click stays a click
const EDGE = 80; // near the top or bottom of the screen the board scrolls along

const dayAt = (x, y) => document.elementFromPoint(x, y)?.closest('[data-drop-day]') || null;
const scrollerOf = (el) => {
  let at = el;
  while (at && !(at.scrollHeight > at.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(at).overflowY))) at = at.parentElement;
  return at || document.scrollingElement;
};

/**
 * Drags an item onto a day of the TA Board (an element with data-drop-day).
 * Returns what is being dragged, the ref of the label that follows the mouse,
 * `take` for the item's onPointerDown, and `wasDragged` to ignore the click that ends a drag.
 */
export function useDragToDay(onDrop) {
  const [item, setItem] = useState(null);
  const label = useRef(null);
  const stop = useRef(null);
  const dragged = useRef(false);
  useEffect(() => () => stop.current?.(), []);

  const take = (event, value) => {
    dragged.current = false;
    if (event.button !== 0 || event.pointerType === 'touch') return;
    const from = { x: event.clientX, y: event.clientY };
    const at = { ...from };
    const scroller = scrollerOf(document.querySelector('[data-drop-day]')?.closest('.taboard-page'));
    let day = null;
    let frame = 0;

    const look = () => {
      const next = dayAt(at.x, at.y);
      if (next === day) return;
      day?.classList.remove('ta-grid-cell--drop');
      next?.classList.add('ta-grid-cell--drop');
      day = next;
    };
    const follow = () => {
      if (label.current) label.current.style.transform = `translate(${at.x + 14}px, ${at.y + 12}px)`;
      const top = Math.max(0, scroller.getBoundingClientRect().top);
      const speed = at.y < top + EDGE ? at.y - top - EDGE : at.y > window.innerHeight - EDGE ? at.y - window.innerHeight + EDGE : 0;
      if (speed) scroller.scrollBy({ top: speed / 5, behavior: 'instant' });
      look();
      frame = requestAnimationFrame(follow);
    };
    const move = (e) => {
      at.x = e.clientX;
      at.y = e.clientY;
      if (dragged.current || Math.hypot(at.x - from.x, at.y - from.y) < START) return;
      dragged.current = true;
      setItem(value);
      frame = requestAnimationFrame(follow);
    };
    const end = () => {
      cancelAnimationFrame(frame);
      day?.classList.remove('ta-grid-cell--drop');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('keydown', escape, true);
      stop.current = null;
      setItem(null);
    };
    const drop = (e) => {
      at.x = e.clientX;
      at.y = e.clientY;
      if (dragged.current) look();
      const target = day;
      end();
      if (target) onDrop(value, target.dataset.dropDay);
    };
    const escape = (e) => { if (e.key === 'Escape') end(); };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', end);
    window.addEventListener('keydown', escape, true);
    stop.current = end;
  };

  return { item, label, take, wasDragged: () => dragged.current };
}
