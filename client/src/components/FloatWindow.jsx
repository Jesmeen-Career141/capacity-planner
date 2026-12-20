import { useEffect, useRef, useState } from 'react';
import { GripHorizontal, X } from 'lucide-react';

const MARGIN = 8;
const SMALLEST = { width: 320, height: 240 };
const SIDES = ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw'];
const limit = (value, low, high) => Math.max(low, Math.min(high, value));

const keepOnScreen = ({ left, top, width, height }) => {
  const w = Math.min(width, window.innerWidth - 2 * MARGIN);
  const h = Math.min(height, window.innerHeight - 2 * MARGIN);
  return {
    width: w,
    height: h,
    left: Math.max(MARGIN, Math.min(left, window.innerWidth - w - MARGIN)),
    top: Math.max(MARGIN, Math.min(top, window.innerHeight - h - MARGIN)),
  };
};
const firstPlace = (placeKey, size) => {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(placeKey)); } catch { /* start at the normal place */ }
  return keepOnScreen(saved || { left: window.innerWidth, top: window.innerHeight, ...size });
};

let front = 900; // the window that was touched last is on top, but always under the cards that open on the page (999)

/**
 * A window that stays open over the page. It can be moved by its top bar and made bigger or smaller
 * at any side or corner; its place is remembered under `placeKey`. `shrinkTo`: the button it closes into.
 * `onPlace` is told where it is, so the page can make room for it.
 */
export default function FloatWindow({ placeKey, size, shrinkTo, label, title, closeLabel, className = '', onPlace, onClose, children }) {
  const [place, setPlace] = useState(() => firstPlace(placeKey, size));
  const [layer, setLayer] = useState(front);
  const held = useRef(null); // where the top bar was taken hold of
  const toFront = () => {
    if (layer === front && front > 900) return;
    front = Math.min(front + 1, 998);
    setLayer(front);
  };

  useEffect(() => {
    const fit = () => setPlace(keepOnScreen);
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  useEffect(() => onPlace?.(place), [place, onPlace]);

  const remember = (next) => {
    const fitted = keepOnScreen(next);
    setPlace(fitted);
    try { localStorage.setItem(placeKey, JSON.stringify(fitted)); } catch { /* it just is not remembered */ }
  };
  // Pulling a side or corner: the opposite side stays where it is
  const pull = (e, side) => {
    e.preventDefault();
    const bar = e.currentTarget;
    const from = { x: e.clientX, y: e.clientY };
    const right = place.left + place.width;
    const bottom = place.top + place.height;
    let next = place;
    const resize = (ev) => {
      const dx = ev.clientX - from.x;
      const dy = ev.clientY - from.y;
      next = { ...place };
      if (side.includes('e')) next.width = limit(place.width + dx, SMALLEST.width, window.innerWidth - MARGIN - place.left);
      if (side.includes('s')) next.height = limit(place.height + dy, SMALLEST.height, window.innerHeight - MARGIN - place.top);
      if (side.includes('w')) { next.left = limit(place.left + dx, MARGIN, right - SMALLEST.width); next.width = right - next.left; }
      if (side.includes('n')) { next.top = limit(place.top + dy, MARGIN, bottom - SMALLEST.height); next.height = bottom - next.top; }
      setPlace(next);
    };
    const done = () => {
      bar.removeEventListener('pointermove', resize);
      bar.removeEventListener('lostpointercapture', done);
      remember(next);
    };
    bar.setPointerCapture(e.pointerId);
    bar.addEventListener('pointermove', resize);
    bar.addEventListener('lostpointercapture', done);
  };
  const take = (e) => {
    if (e.target.closest('button')) return;
    held.current = { x: e.clientX - place.left, y: e.clientY - place.top };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e) => {
    if (held.current) setPlace(keepOnScreen({ ...place, left: e.clientX - held.current.x, top: e.clientY - held.current.y }));
  };
  const letGo = () => {
    if (held.current) remember(place);
    held.current = null;
  };

  return (
    <section data-shrink-to={shrinkTo} className={`float-positions ${className}`} style={{ ...place, zIndex: layer }} aria-label={label} onPointerDownCapture={toFront}>
      <header onPointerDown={take} onPointerMove={move} onPointerUp={letGo} onPointerCancel={letGo}>
        <GripHorizontal size={16} aria-hidden="true" />
        <h2>{title}</h2>
        <button type="button" aria-label={closeLabel} onClick={onClose}><X size={17} /></button>
      </header>
      {children}
      {SIDES.map(side => <div key={side} className={`float-side float-side--${side}`} onPointerDown={e => pull(e, side)} aria-hidden="true" />)}
    </section>
  );
}
