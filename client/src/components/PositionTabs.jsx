import { NavLink } from 'react-router-dom';
import TabPill from './TabPill';
import './PositionTabs.css';

const TABS = [
  { to: '/positions', label: 'Positions' },
  { to: '/confident-positions', label: 'Confident' },
  { to: '/positions-overview', label: 'All open' },
  { to: '/archive', label: 'Closed' },
];

export default function PositionTabs() {
  return (
    <nav className="position-tabs" aria-label="Position lists">
      {TABS.map(tab => (
        <NavLink key={tab.to} to={tab.to} end className={({ isActive }) => `position-tab${isActive ? ' position-tab--active has-pill' : ''}`}>
          {({ isActive }) => <>{isActive && <TabPill group="position-lists" />}{tab.label}</>}
        </NavLink>
      ))}
    </nav>
  );
}
