import './ProgressTags.css';

// Where a position stands, in a few words
export default function ProgressTags({ progress, max = 2 }) {
  if (!progress) return null;
  const reasons = [
    ...progress.problems.map(text => ({ text, tone: 'problem' })),
    ...progress.good.map(text => ({ text, tone: 'good' })),
  ].slice(0, max);
  if (!reasons.length) return null;
  return (
    <span className="progress-tags">
      {reasons.map(r => <span key={r.text} className={`progress-reason--${r.tone}`}>{r.text}</span>)}
    </span>
  );
}
