import './Skeleton.css';

// Grey shapes in the place of the content while it loads
export default function Skeleton({ rows = 8, tiles = 0, page = false }) {
  return (
    <div className={page ? 'skeleton app-page-container' : 'skeleton'} role="status">
      <span className="skeleton-label">Loading…</span>
      {page && <i className="skeleton-title" />}
      {tiles > 0 && <div className="skeleton-tiles">{Array.from({ length: tiles }, (_, i) => <i key={i} />)}</div>}
      <div className="skeleton-rows">{Array.from({ length: rows }, (_, i) => <i key={i} />)}</div>
    </div>
  );
}
