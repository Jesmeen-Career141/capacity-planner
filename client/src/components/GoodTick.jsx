import { Check } from 'lucide-react';
import './GoodTick.css';

// One click marks a CV as good quality, another click takes it off
export default function GoodTick({ good, name, onChange, disabled, label }) {
  return (
    <button type="button" className="good-tick" aria-pressed={Boolean(good)} disabled={disabled} aria-label={label ? undefined : `Good CV: ${name}`} title={good ? 'Good CV. Click to take the tick off' : 'Mark as a good CV'} onClick={() => onChange(!good)}>
      <i><Check size={14} strokeWidth={3} /></i>{label && 'Good CV'}
    </button>
  );
}
