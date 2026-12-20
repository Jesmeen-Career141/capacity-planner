import { useEffect, useRef, useState } from 'react';
import './HoldButton.css';

const HOLD_MS = 900;

// A button for things that cannot be taken back: it only acts after being held down.
// Letting go early drains it back.
export default function HoldButton({ onConfirm, disabled, children }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const start = () => {
    if (disabled || timer.current) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      onConfirm();
    }, HOLD_MS);
  };
  const stop = () => {
    clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  const isPressKey = (e) => e.key === 'Enter' || e.key === ' ';

  return (
    <button
      type="button"
      className={`btn-danger hold-button${holding ? ' hold-button--holding' : ''}`}
      style={{ '--hold-time': `${HOLD_MS}ms` }}
      disabled={disabled}
      onPointerDown={e => { if (e.button === 0) start(); }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={e => e.preventDefault()}
      onKeyDown={e => {
        if (!isPressKey(e)) return;
        e.preventDefault();
        if (!e.repeat) start();
      }}
      onKeyUp={e => { if (isPressKey(e)) { e.preventDefault(); stop(); } }}
      onBlur={stop}
      // Screen readers cannot hold a button: they send a click without a pointer
      onClick={e => { if (e.detail === 0 && !disabled) onConfirm(); }}
    >
      <span>{holding ? 'Keep holding…' : children}</span>
    </button>
  );
}
