import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getPositions, deletePosition, updatePosition, assignPosition, bulkUpdateEngagement } from '../api/positions';
import { getClients } from '../api/clients';
import { getActiveTAs } from '../api/tas';
import { getColorLegend, updateColorLegend } from '../api/colorLegend';
import FlagBadge from '../components/FlagBadge';
import { useLiveRefresh } from '../hooks/useLiveRefresh';
import { useRowClicks } from '../hooks/useRowClicks';
import { PLEVEL_COLORS, STATUS_COLORS } from '../utils/positionColors';
import { FileText, Star } from 'lucide-react';
import { formatSalary } from '../utils/salaryFormatter';
import { positionText, searchList } from '../utils/search';
import { TA_COLORS, taOptions } from '../utils/taColors';
import HeaderFilter from '../components/HeaderFilter';
import PositionSearch from '../components/PositionSearch';
import { offerUndo } from '../api/savedEvent';
import DeleteDialog from '../components/DeleteDialog';
import Skeleton from '../components/Skeleton';
import TabPill from '../components/TabPill';
import { motion } from 'framer-motion';
import SalaryPackagePicker from '../components/SalaryPackagePicker';
import PositionDetailModal from '../components/PositionDetailModal';
import PositionTabs from '../components/PositionTabs';
import './Positions.css';

// ---- Constants ----
const STATUS_OPTIONS = ['Yet to Activate', 'A&P', 'Fence', 'Hold', 'Paused', 'Placed', 'Lost', 'Focus', 'Client Decision'];
const ALL_STATUS_OPTIONS = [...STATUS_OPTIONS, 'Reactivated'];
const PLEVEL_OPTIONS = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'];
const COLOR_KEYS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'];

const normalizeStatusParam = (status) => {
  if (!status) return '';
  const trimmed = status.trim();
  if (trimmed.toLowerCase() === 'active' || trimmed === 'A&P' || trimmed === 'A & P') {
    return 'A&P';
  }
  const match = ALL_STATUS_OPTIONS.find(s => s.toLowerCase() === trimmed.toLowerCase());
  return match || trimmed;
};

const FLAG_OPTIONS = [
  { value: 'followUp', label: 'Follow Up' },
  { value: 'addOn', label: 'Add-On' },
  { value: 'backup', label: 'Backup' },
  { value: 'goingGood', label: 'Going Good' },
  { value: 'reAssign', label: 'Reassign' }
];

const COLOR_HEX = {
  red: '#ef4444',
  orange: '#f59e0b',
  yellow: '#fde047',
  green: '#22c55e',
  teal: '#14b8a6',
  blue: '#3b82f6',
  purple: '#8b5cf6',
  pink: '#ec4899',
};

// ---- Icons ----
const EditIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
  </svg>
);

const ViewIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" />
  </svg>
);

const DeleteIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
  </svg>
);

const CloseIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

const CheckIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

// ---- View toggle icons ----
const TableViewIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="4" width="18" height="16" rx="2" /><line x1="3" y1="10" x2="21" y2="10" /><line x1="9" y1="4" x2="9" y2="20" />
  </svg>
);

const GridViewIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" />
  </svg>
);

// ---- InlineDropdown ----
function InlineDropdown({ value, options, onChange, disabled, shape = 'pill', minWidth, triggerClassName }) {
  const [isOpen, setIsOpen] = useState(false);
  const [direction, setDirection] = useState('down');
  const containerRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleToggle = () => {
    if (disabled) return;
    const willOpen = !isOpen;
    if (willOpen && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const dropdownHeight = 240;
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      if (spaceBelow >= dropdownHeight) {
        setDirection('down');
      } else if (spaceAbove >= dropdownHeight) {
        setDirection('up');
      } else {
        setDirection(spaceBelow >= spaceAbove ? 'down' : 'up');
      }
    }
    setIsOpen(!isOpen);
  };

  const current = options.find(o => o.value === value);
  const triggerClass = shape === 'circle' ? 'inline-dropdown-circle' : 'inline-dropdown-pill';

  return (
    <div className="inline-dropdown-wrap" ref={containerRef} style={minWidth ? { minWidth } : undefined}>
      <button
        type="button"
        className={`${triggerClass}${triggerClassName ? ` ${triggerClassName}` : ''}`}
        style={current ? { backgroundColor: current.bg, color: current.text } : undefined}
        onClick={handleToggle}
        disabled={disabled}
        title={current ? current.label : ''}
      >
        {current ? current.label : value}
      </button>
      {isOpen && (
        <>
          <div className="popover-backdrop" onClick={() => setIsOpen(false)} />
          <div className={`inline-dropdown-list inline-dropdown-list--${direction}`}>
            {options.map(opt => (
              <button
                key={opt.value}
                type="button"
                className={`inline-dropdown-option ${opt.value === value ? 'selected' : ''}`}
                style={{ backgroundColor: opt.bg, color: opt.text }}
                onClick={() => { onChange(opt.value); setIsOpen(false); }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ---- SingleInlineDropdown (updated to accept triggerStyle) ----
function SingleInlineDropdown({ value, options, onChange, disabled = false, placeholder = 'Assign TA', triggerStyle }) {
  const [isOpen, setIsOpen] = useState(false);
  const [direction, setDirection] = useState('down');
  const containerRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const toggle = () => {
    if (disabled) return;
    if (!isOpen && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const popoverHeight = 200;
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      if (spaceBelow >= popoverHeight) setDirection('down');
      else if (spaceAbove >= popoverHeight) setDirection('up');
      else setDirection(spaceBelow >= spaceAbove ? 'down' : 'up');
    }
    setIsOpen(!isOpen);
  };

  const selectedLabel = options.find(o => o.value === value)?.label || '';

  return (
    <div className="single-dropdown-wrap" ref={containerRef}>
      <button
        className="single-dropdown-trigger"
        style={triggerStyle}   // <-- apply custom style
        onClick={toggle}
        disabled={disabled}
        type="button"
      >
        {selectedLabel || placeholder}
        <span className="single-dropdown-arrow">▾</span>
      </button>
      {isOpen && (
        <>
          <div className="popover-backdrop" onClick={() => setIsOpen(false)} />
          <div className={`single-dropdown-list single-dropdown-list--${direction}`}>
            <button
              className={`single-dropdown-option ${!value ? 'selected' : ''}`}
              onClick={() => { onChange(null); setIsOpen(false); }}
            >
              <span className="sdo-check">{!value && <CheckIcon />}</span>
              <span>— Unassigned —</span>
            </button>
            {options.map(opt => (
              <button
                key={opt.value}
                className={`single-dropdown-option ${value === opt.value ? 'selected' : ''}`}
                onClick={() => { onChange(opt.value); setIsOpen(false); }}
              >
                <span className="sdo-check">{value === opt.value && <CheckIcon />}</span>
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ---- ParallelAssigneesPicker ----
function ParallelAssigneesPicker({ values, options, onChange, disabled = false }) {
  const [isOpen, setIsOpen] = useState(false);
  const [direction, setDirection] = useState('down');
  const containerRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const toggle = () => {
    if (disabled) return;
    if (!isOpen && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const popoverHeight = 200;
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      if (spaceBelow >= popoverHeight) setDirection('down');
      else if (spaceAbove >= popoverHeight) setDirection('up');
      else setDirection(spaceBelow >= spaceAbove ? 'down' : 'up');
    }
    setIsOpen(!isOpen);
  };

  const toggleOption = (val) => {
    if (values.includes(val)) {
      onChange(values.filter(v => v !== val));
    } else {
      onChange([...values, val]);
    }
  };

  const selectedLabels = values
    .map(id => options.find(o => o.value === id)?.label)
    .filter(Boolean);

  return (
    <div className="parallel-picker-wrap" ref={containerRef}>
      <button
        className="parallel-picker-trigger"
        onClick={toggle}
        disabled={disabled}
        type="button"
      >
        {selectedLabels.length > 0 ? `+ ${selectedLabels.length} parallel` : '+ Add parallel'}
        <span className="parallel-picker-arrow">▾</span>
      </button>
      {isOpen && (
        <>
          <div className="popover-backdrop" onClick={() => setIsOpen(false)} />
          <div className={`parallel-picker-list parallel-picker-list--${direction}`}>
            {options.map(opt => (
              <label key={opt.value} className="parallel-picker-option">
                <input
                  type="checkbox"
                  checked={values.includes(opt.value)}
                  onChange={() => toggleOption(opt.value)}
                />
                {opt.label}
              </label>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ---- CompactAssigneesCell (Horizontal chips with popover manager) ----
function CompactAssigneesCell({
  pos,
  tas,
  onPrimaryAssign,
  onParallelAssign,
  disabled = false
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [direction, setDirection] = useState('down');
  const [listHeight, setListHeight] = useState(290);
  const containerRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const handleTogglePopover = () => {
    if (disabled) return;
    if (!isOpen && containerRef.current) {
      // The table cuts off what is outside it, so the list has to fit inside
      const cell = containerRef.current.getBoundingClientRect();
      const table = containerRef.current.closest('.table-wrapper').getBoundingClientRect();
      const header = 45;
      const below = Math.min(table.bottom, window.innerHeight) - cell.bottom;
      const above = cell.top - table.top - header;
      setDirection(below >= 330 || below >= above ? 'down' : 'up');
      setListHeight(Math.max(120, Math.min(290, Math.max(below, above) - 80)));
      setFirstIds(allAssignees.map(a => a.ta._id));
    }
    setIsOpen(!isOpen);
  };

  // Primary TA
  const primaryTA = useMemo(() => {
    if (!pos.assignee) return null;
    if (typeof pos.assignee === 'object' && pos.assignee._id) {
      const match = tas.find(t => t._id === pos.assignee._id);
      return match || pos.assignee;
    }
    return tas.find(t => t._id === pos.assignee) || null;
  }, [pos.assignee, tas]);

  // Current parallel IDs
  const currentParallelIds = useMemo(() => {
    return (pos.parallelAssignees || [])
      .map(pa => (typeof pa === 'object' && pa?._id ? pa._id : pa))
      .filter(Boolean);
  }, [pos.parallelAssignees]);

  // Resolved parallel TAs
  const parallelTAs = useMemo(() => {
    return currentParallelIds
      .map(id => tas.find(t => t._id === id))
      .filter(Boolean);
  }, [currentParallelIds, tas]);

  // All assigned TAs (primary first, then parallel)
  const allAssignees = useMemo(() => {
    const list = [];
    if (primaryTA) {
      list.push({ ta: primaryTA, isPrimary: true });
    }
    parallelTAs.forEach(pTa => {
      if (!primaryTA || pTa._id !== primaryTA._id) {
        list.push({ ta: pTa, isPrimary: false });
      }
    });
    return list;
  }, [primaryTA, parallelTAs]);

  // The people already on it come first. The order stays the same while the list is open.
  const [firstIds, setFirstIds] = useState([]);
  const everyone = primaryTA && !tas.some(t => t._id === primaryTA._id) ? [primaryTA, ...tas] : tas;
  const choices = [...everyone.filter(t => firstIds.includes(t._id)), ...everyone.filter(t => !firstIds.includes(t._id))];

  // The TA who was the main one keeps helping, unless they have left
  const makeMain = async (ta) => {
    const helpers = currentParallelIds.filter(id => id !== ta._id);
    if (tas.some(t => t._id === primaryTA?._id)) helpers.push(primaryTA._id);
    await onPrimaryAssign(pos, ta._id);
    await onParallelAssign(pos, helpers);
  };

  const handleToggle = async (ta, isMain, isChecked) => {
    const helpers = currentParallelIds.filter(id => id !== ta._id);
    if (isMain) {
      // Someone else who is on it takes over as the main one
      const [next = null, ...rest] = helpers;
      await onPrimaryAssign(pos, next);
      await onParallelAssign(pos, rest);
    } else if (isChecked) {
      await onParallelAssign(pos, helpers);
    } else if (!primaryTA) {
      await onPrimaryAssign(pos, ta._id);
    } else {
      await onParallelAssign(pos, [...helpers, ta._id]);
    }
  };

  // Two names fit; +N stands for the rest
  const maxVisible = 2;
  const visibleAssignees = allAssignees.slice(0, maxVisible);
  const hiddenCount = allAssignees.length - maxVisible;
  const hiddenNames = allAssignees.slice(maxVisible).map(a => a.ta.name).join(', ');

  return (
    <div className="compact-assignees-cell" ref={containerRef}>
      {allAssignees.length === 0 ? (
        <button
          type="button"
          className="compact-ta-add-btn"
          onClick={handleTogglePopover}
          disabled={disabled}
          title="Double-click to assign a TA"
        >
          +
        </button>
      ) : (
        <div className="compact-assignees-row">
          {visibleAssignees.map(({ ta, isPrimary }) => {
            const taColor = TA_COLORS[ta.color] || { bg: '#07956c', text: '#ffffff' };
            return (
              <span
                key={ta._id}
                className="ta-chip"
                style={{ backgroundColor: taColor.bg, color: taColor.text }}
                onClick={handleTogglePopover}
                title={`${ta.name}${isPrimary ? ' (main)' : ' (helping)'} — double-click to change`}
              >
                {ta.name}
              </span>
            );
          })}

          {hiddenCount > 0 ? (
            <button
              type="button"
              className="compact-ta-more-btn"
              onClick={handleTogglePopover}
              title={`Additional assigned TAs (${hiddenCount}): ${hiddenNames} — double-click to see all`}
            >
              +{hiddenCount}
            </button>
          ) : allAssignees.length < maxVisible && (
            <button
              type="button"
              className="compact-ta-add-btn"
              onClick={handleTogglePopover}
              title="Double-click to change the TAs"
            >
              +
            </button>
          )}
        </div>
      )}

      {isOpen && (
        <>
          <div className="popover-backdrop" onClick={() => setIsOpen(false)} />
          <div className={`assignees-popover assignees-popover--${direction}`} onKeyDown={e => { if (e.key === 'Escape') setIsOpen(false); }}>
            <b className="assignees-title">Who works on this?</b>
            <ul className="assignees-list" style={{ maxHeight: listHeight }}>
              {choices.map(ta => {
                const isMain = primaryTA?._id === ta._id;
                const isChecked = isMain || currentParallelIds.includes(ta._id);
                const taColor = TA_COLORS[ta.color] || { bg: '#059669', text: '#ffffff' };
                return (
                  <li key={ta._id}>
                    <label>
                      <input type="checkbox" checked={isChecked} disabled={disabled} onChange={() => handleToggle(ta, isMain, isChecked)} />
                      <span className="ta-chip" style={{ backgroundColor: taColor.bg, color: taColor.text }}>{ta.name}</span>
                    </label>
                    {isMain && <span className="assignees-main">Main</span>}
                    {isChecked && !isMain && (
                      <button type="button" disabled={disabled} onClick={() => makeMain(ta)}>Make main</button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}

// ---- PositionDetailModal is now imported from ../components/PositionDetailModal ----

// ---- PositionCard (grid view — Azeem's view) ----
function PositionCard({ pos, number, onView, onDelete, isSelectMode, isSelected, onToggleSelect, onToggleConfidence }) {
  const statusColor = STATUS_COLORS[pos.status] || { bg: '#e5e7eb', text: '#374151' };
  const levelColor = PLEVEL_COLORS[pos.pLevel] || { bg: '#e5e7eb', text: '#374151' };
  const primaryName = pos.assignee?.name || 'Unassigned';
  const parallelCount = pos.parallelAssignees?.length || 0;

  const rawSc = pos.serviceContributionScore;
  const hasSc = rawSc !== null && rawSc !== undefined && rawSc !== '' && !isNaN(Number(rawSc));
  const scNumericVal = hasSc ? Math.max(0, Math.min(100, Number(rawSc))) : 0;
  const scFillClass = !hasSc
    ? ''
    : scNumericVal < 50
    ? 'sc-fill--low'
    : scNumericVal < 70
    ? 'sc-fill--mid'
    : '';

  return (
    <div
      className={`position-card ${isSelected ? 'selected' : ''}`}
      onClick={() => {
        if (isSelectMode) {
          onToggleSelect(pos._id);
        } else {
          onView(pos);
        }
      }}
    >
      {isSelectMode ? (
        <div
          className="position-card-checkbox-wrap"
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelect(pos._id);
          }}
        >
          <input
            type="checkbox"
            checked={Boolean(isSelected)}
            onChange={() => onToggleSelect(pos._id)}
            style={{ cursor: 'pointer', transform: 'scale(1.2)' }}
          />
        </div>
      ) : (
        <button
          className="position-card-delete"
          onClick={(e) => { e.stopPropagation(); onDelete(pos); }}
          title="Delete position"
        >
          <DeleteIcon />
        </button>
      )}

      {/* Top row: enlarged P-Level circle + Star on left, status on right (never overlaps) */}
      <div className="position-card-top">
        <div className="position-card-top-left">
          <span
            className="position-card-level-circle"
            style={{ background: levelColor.bg, color: levelColor.text }}
          >
            {pos.pLevel}
          </span>
          <button
            type="button"
            className={`position-card-star-btn ${pos.isEngaged ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggleConfidence && onToggleConfidence(pos);
            }}
            title={pos.isEngaged ? "Confident Position (Click to remove)" : "Click to mark as Confident Position"}
          >
            <Star
              size={15}
              className={`quick-confidence-star-icon ${pos.isEngaged ? 'star-filled' : 'star-outline'}`}
            />
          </button>
        </div>

        <span className="position-card-status" style={{ background: statusColor.bg, color: statusColor.text }}>
          {pos.status}
        </span>
      </div>

      {/* Position title — large */}
      <h3 className="position-card-title" title={pos.position}>{number}. {pos.position}</h3>

      {/* Client name — distinct color/weight */}
      <div className="position-card-client" title={pos.client?.clientName}>
        {pos.client?.clientName || '—'}
      </div>

      <div className="position-card-facts">
        <span title="Package">{formatSalary(pos.salary, pos.packageRange) || 'No package yet'}</span>
        <span>Int {pos.cvCount ?? '–'} · Ext {pos.extShortlistCount ?? '–'}</span>
      </div>

      {/* Footer: Assignee on left, SC % bar on right */}
      <div className="position-card-footer">
        <div className="position-card-assignee">
          {primaryName}{parallelCount > 0 && <span className="position-card-parallel"> +{parallelCount}</span>}
        </div>

        {SHOW_SC_SCORE && <div className="position-card-sc" title={hasSc ? `Service Contribution: ${scNumericVal}%` : 'SC % not set'}>
          <span className="position-card-sc-label">SC:</span>
          <span className="position-card-sc-track">
            <span
              className={`position-card-sc-fill ${scFillClass}`}
              style={{ width: `${hasSc ? scNumericVal : 0}%` }}
            />
          </span>
          <span className="position-card-sc-val">{hasSc ? `${scNumericVal}%` : '—'}</span>
        </div>}
      </div>
    </div>
  );
}

// ---- PositionGroup (grid view grouping by P-Level) ----
const GLIDE = { type: 'spring', stiffness: 420, damping: 40 };

// The light on a card's edge follows the cursor (see .position-card::after)
function moveSpotlight(e) {
  const card = e.target.closest('.position-card');
  if (!card) return;
  const box = card.getBoundingClientRect();
  card.style.setProperty('--light-x', `${e.clientX - box.left}px`);
  card.style.setProperty('--light-y', `${e.clientY - box.top}px`);
}

function PositionGroup({ pLevel, positions, firstNumber, onView, onDelete, labelOverride, isSelectMode, selectedPositionIds, onToggleSelect, onToggleConfidence }) {
  if (positions.length === 0) return null;
  const label = labelOverride || pLevel;
  const swatch = PLEVEL_COLORS[pLevel] || STATUS_COLORS[pLevel] || { bg: '#e5e7eb', text: '#374151' };
  return (
    <div className="position-group">
      <div className="position-group-header">
        <span
          className="position-group-label"
          style={{ background: swatch.bg, color: swatch.text }}
        >
          {label}
        </span>
        <span className="position-group-count">{positions.length} position{positions.length !== 1 ? 's' : ''}</span>
      </div>
      <div className="positions-grid">
        {positions.map((pos, index) => (
          <motion.div key={pos._id} layout="position" transition={GLIDE} className="position-card-slot">
          <PositionCard
            number={firstNumber + index}
            pos={pos}
            onView={onView}
            onDelete={onDelete}
            isSelectMode={isSelectMode}
            isSelected={selectedPositionIds?.has(pos._id)}
            onToggleSelect={onToggleSelect}
            onToggleConfidence={onToggleConfidence}
          />
          </motion.div>
        ))}
      </div>
    </div>
  );
}

const DEFAULT_STORAGE_KEY = 'positionsPageState';
const LAYOUT_VERSION = 6;

// Hidden because nobody keeps it up to date. The saved values stay: set this to true to show it again.
const SHOW_SC_SCORE = false;

const NUMBER_COL_WIDTH = 64;
const ROW_SIZES = ['Compact', 'Normal', 'Roomy'];
const ROW_SIZE_KEY = 'career141_row_size';

// ---- Column Configuration for Optimised Positions Table ----
const COLUMN_CONFIG = [
  { id: 'client', label: 'Client', defaultWidth: 155, minWidth: 120, maxWidth: 300 },
  { id: 'position', label: 'Position', defaultWidth: 270, minWidth: 170, maxWidth: 450 },
  { id: 'packageRange', label: 'Package Range', defaultWidth: 205, minWidth: 140, maxWidth: 340 },
  { id: 'pLevel', label: 'Level', defaultWidth: 72, minWidth: 58, maxWidth: 100 },
  { id: 'status', label: 'Status', defaultWidth: 105, minWidth: 90, maxWidth: 170 },
  { id: 'assignee', label: 'Assignees', defaultWidth: 255, minWidth: 130, maxWidth: 320 },
  { id: 'flag', label: 'Flags', defaultWidth: 105, minWidth: 85, maxWidth: 220 },
  { id: 'cvCount', label: 'INT', defaultWidth: 58, minWidth: 52, maxWidth: 130 },
  { id: 'extShortlistCount', label: 'EXT', defaultWidth: 58, minWidth: 52, maxWidth: 130 },
  { id: 'serviceContributionScore', label: 'SC %', defaultWidth: 125, minWidth: 110, maxWidth: 180 }
].filter(col => SHOW_SC_SCORE || col.id !== 'serviceContributionScore');

const DEFAULT_COL_WIDTHS = Object.fromEntries(COLUMN_CONFIG.map(col => [col.id, col.defaultWidth]));
const DEFAULT_FILTERS = {
  client: '',
  assignee: '',
  status: '',
  pLevel: '',
  highlightColor: '',
  flag: '',
  search: ''
};

const getStoredPositionsState = (key = DEFAULT_STORAGE_KEY) => {
  try {
    let raw = sessionStorage.getItem(key);
    if (!raw && key === 'confidentPositionsPageState') {
      raw = sessionStorage.getItem('engagedClientsPageState');
    }
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (e) {
    // ignore
  }
  return null;
};

// Choosing one of these in one list of the overview page filters both lists
const SHARED_FILTERS = ['flag', 'assignee', 'client'];

// ---- Main Positions Component ----
// `half`: one of the two lists on the overview page. It shows only a title and the table,
// and takes its filters from the address so both lists always agree.
function Positions({ isEngagedMode = false, half = false }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  useLiveRefresh(!half); // the overview page listens once for both lists

  const pageKey = isEngagedMode ? 'confidentPositionsPageState' : DEFAULT_STORAGE_KEY;
  const storageKey = half ? `${pageKey}Half` : pageKey;
  const positionsQueryKey = useMemo(() => ['positions', isEngagedMode ? 'confident' : 'standard'], [isEngagedMode]);
  const setPositionsCache = (updater) => {
    queryClient.setQueryData(positionsQueryKey, updater);
  };

  const rootRef = useRef(null);
  const tableWrapperRef = useRef(null);
  const isRestoredRef = useRef(false);
  const scrollTimeoutRef = useRef(null);
  const lastScrollTimeRef = useRef(0);

  const [loading, setLoading] = useState(true); // covers clients/tas/legend fetch only
  const [error, setError] = useState(null);
  const [clients, setClients] = useState([]);
  const [tas, setTAs] = useState([]);
  const [legend, setLegend] = useState(COLOR_KEYS.map(key => ({ key, label: '' })));
  const [filters, setFilters] = useState(() => {
    const stored = getStoredPositionsState(storageKey);
    const initialFilters = {
      ...DEFAULT_FILTERS,
      ...((!half && stored?.filters) || {})
    };
    const statusParam = searchParams.get('status');
    if (statusParam !== null && statusParam !== '') {
      initialFilters.status = normalizeStatusParam(statusParam);
    }
    const searchParam = searchParams.get('search');
    if (searchParam !== null && searchParam !== '') {
      initialFilters.search = searchParam;
    }
    if (half) SHARED_FILTERS.forEach(key => { initialFilters[key] = searchParams.get(key) || ''; });
    return initialFilters;
  });
  const [viewMode, setViewMode] = useState(() => {
    const stored = getStoredPositionsState(storageKey);
    return stored?.viewMode === 'grid' || stored?.viewMode === 'table' ? stored.viewMode : 'table';
  });

  // Column width state for Optimised table
  const [colWidths, setColWidths] = useState(() => {
    const stored = getStoredPositionsState(storageKey);
    if (stored?.layoutVersion !== LAYOUT_VERSION) {
      return { ...DEFAULT_COL_WIDTHS };
    }
    return {
      ...DEFAULT_COL_WIDTHS,
      ...(stored?.colWidths || {})
    };
  });

  // Each person keeps their own row height on their device
  const [rowSize, setRowSize] = useState(() => {
    const stored = localStorage.getItem(ROW_SIZE_KEY);
    return ROW_SIZES.includes(stored) ? stored : 'Normal';
  });
  const chooseRowSize = (size) => {
    setRowSize(size);
    localStorage.setItem(ROW_SIZE_KEY, size);
  };

  // Column resizing state ref
  const resizingColRef = useRef(null);

  const handleStartResize = (e, colId) => {
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startWidth = colWidths[colId] || DEFAULT_COL_WIDTHS[colId] || 120;
    const colConfig = COLUMN_CONFIG.find(c => c.id === colId) || { minWidth: 70, maxWidth: 450 };

    resizingColRef.current = { colId, startX, startWidth, minWidth: colConfig.minWidth, maxWidth: colConfig.maxWidth };
    document.body.classList.add('table-resizing-active');

    const handleMouseMove = (moveEvent) => {
      if (!resizingColRef.current) return;
      const deltaX = moveEvent.clientX - resizingColRef.current.startX;
      const nextWidth = Math.max(
        resizingColRef.current.minWidth,
        Math.min(resizingColRef.current.maxWidth, resizingColRef.current.startWidth + deltaX)
      );
      setColWidths(prev => ({
        ...prev,
        [resizingColRef.current.colId]: nextWidth
      }));
    };

    const handleMouseUp = () => {
      resizingColRef.current = null;
      document.body.classList.remove('table-resizing-active');
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [updatingId, setUpdatingId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [savingEdit, setSavingEdit] = useState(false);
  const [activeInlineCell, setActiveInlineCell] = useState(null); // { posId, field }
  const [inlineCellValue, setInlineCellValue] = useState('');
  const [savingInlineCell, setSavingInlineCell] = useState(false);
  const [flagPopoverId, setFlagPopoverId] = useState(null);
  const [selectedPosition, setSelectedPosition] = useState(null);
  const [detailModalTab, setDetailModalTab] = useState('details');

  // ---- Selection and Bulk Move state ----
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedPositionIds, setSelectedPositionIds] = useState(new Set());
  const [showBulkConfirmModal, setShowBulkConfirmModal] = useState(false);
  const [isBulkUpdating, setIsBulkUpdating] = useState(false);
  const [feedbackToast, setFeedbackToast] = useState(null);

  useEffect(() => {
    if (feedbackToast?.type === 'success') {
      const timer = setTimeout(() => setFeedbackToast(null), 4000);
      return () => clearTimeout(timer);
    }
  }, [feedbackToast]);

  const handleOpenDetails = (pos, tab = 'details') => {
    setSelectedPosition(pos);
    setDetailModalTab(tab);
  };

  const handleRowClick = useRowClicks((pos, tab) => (isSelectMode ? handleToggleSelect(pos._id) : handleOpenDetails(pos, tab)));

  const handleCloseDetails = () => {
    setSelectedPosition(null);
    setDetailModalTab('details');
  };
  const [flagPopoverDirection, setFlagPopoverDirection] = useState({});
  const [salaryModalPosition, setSalaryModalPosition] = useState(null);
  const [tempSalaryModalData, setTempSalaryModalData] = useState(null);
  const [savingSalaryModal, setSavingSalaryModal] = useState(false);
  const [localScScores, setLocalScScores] = useState({});

  // ---- Positions now live in the shared TanStack Query cache instead of
  // local state. This is what lets useLiveRefresh() (SSE-driven) and every
  // other page's invalidateQueries(['positions']) actually update what's
  // shown here, instead of sitting stale until a manual reload. ----
  const {
    data: positions = [],
    isLoading: positionsLoading,
    error: positionsError,
  } = useQuery({
    queryKey: positionsQueryKey,
    queryFn: () => getPositions({ engaged: isEngagedMode }).then(res => res.data),
  });

  // Global query across ALL positions for instant cross-tab search dropdown
  const {
    data: allPositions = []
  } = useQuery({
    queryKey: ['positions', 'all'],
    queryFn: () => getPositions().then(res => res.data),
  });

  // ---- Data fetch (clients / TAs — unrelated to live updates) ----
  useEffect(() => {
    const fetchData = async () => {
      try {
        const [clientRes, taRes] = await Promise.all([
          getClients(),
          getActiveTAs()
        ]);
        setClients(clientRes.data);
        setTAs(taRes.data);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  // Persist filters, viewMode and colWidths to sessionStorage
  useEffect(() => {
    try {
      const existing = getStoredPositionsState(storageKey) || {};
      const nextState = {
        ...existing,
        layoutVersion: LAYOUT_VERSION,
        filters,
        viewMode,
        colWidths
      };
      sessionStorage.setItem(storageKey, JSON.stringify(nextState));
    } catch (e) {
      // ignore
    }
  }, [filters, viewMode, colWidths, storageKey]);

  const saveScrollState = (patch) => {
    try {
      const existing = getStoredPositionsState(storageKey) || {};
      const nextState = {
        ...existing,
        ...patch
      };
      sessionStorage.setItem(storageKey, JSON.stringify(nextState));
    } catch (e) {
      // ignore
    }
  };

  const throttledSaveScroll = (patch) => {
    const now = Date.now();
    const remaining = 150 - (now - lastScrollTimeRef.current);
    if (remaining <= 0) {
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
        scrollTimeoutRef.current = null;
      }
      lastScrollTimeRef.current = now;
      saveScrollState(patch);
    } else {
      if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
      scrollTimeoutRef.current = setTimeout(() => {
        lastScrollTimeRef.current = Date.now();
        saveScrollState(patch);
      }, remaining);
    }
  };

  // Track scroll on <main> container
  useEffect(() => {
    const mainEl = rootRef.current?.closest('main');
    if (!mainEl) return;

    const handleMainScroll = () => {
      throttledSaveScroll({
        mainScroll: { top: mainEl.scrollTop, left: mainEl.scrollLeft }
      });
    };

    mainEl.addEventListener('scroll', handleMainScroll, { passive: true });
    return () => {
      mainEl.removeEventListener('scroll', handleMainScroll);
    };
  }, [loading, positionsLoading]);

  // Restore scroll positions after data loads
  useLayoutEffect(() => {
    if (loading || positionsLoading) return;
    if (isRestoredRef.current) return;
    isRestoredRef.current = true;

    const stored = half ? null : getStoredPositionsState();
    if (!stored) return;

    requestAnimationFrame(() => {
      const mainEl = rootRef.current?.closest('main');
      if (mainEl && stored.mainScroll !== undefined) {
        const top = typeof stored.mainScroll === 'object' ? stored.mainScroll.top : stored.mainScroll;
        const left = typeof stored.mainScroll === 'object' ? stored.mainScroll.left : 0;
        mainEl.scrollTop = top || 0;
        if (left) mainEl.scrollLeft = left;
      }

      if (tableWrapperRef.current && stored.tableScroll !== undefined) {
        const top = typeof stored.tableScroll === 'object' ? stored.tableScroll.top : stored.tableScroll;
        const left = typeof stored.tableScroll === 'object' ? stored.tableScroll.left : 0;
        tableWrapperRef.current.scrollTop = top || 0;
        if (left) tableWrapperRef.current.scrollLeft = left;
      }
    });
  }, [loading, positionsLoading]);

  const invalidatePositionsCache = () => {
    queryClient.invalidateQueries({ queryKey: ['positions'] });
    queryClient.invalidateQueries({ queryKey: ['tas'] });
  };

  useEffect(() => {
    if (half) {
      const shared = {
        status: normalizeStatusParam(searchParams.get('status')),
        search: searchParams.get('search') || '',
        ...Object.fromEntries(SHARED_FILTERS.map(key => [key, searchParams.get(key) || '']))
      };
      setFilters(prev => (Object.keys(shared).every(key => prev[key] === shared[key]) ? prev : { ...prev, ...shared }));
      return;
    }
    const statusParam = searchParams.get('status');
    if (statusParam !== null) {
      const normalized = normalizeStatusParam(statusParam);
      setFilters(prev => {
        if (prev.status !== normalized) {
          return { ...prev, status: normalized };
        }
        return prev;
      });
    }
    const searchParam = searchParams.get('search');
    if (searchParam !== null) {
      setFilters(prev => {
        if (prev.search !== searchParam) {
          return { ...prev, search: searchParam };
        }
        return prev;
      });
    }
  }, [searchParams, half]);

  const handleFilterChange = (field, value) => {
    setFilters(prev => ({ ...prev, [field]: value }));
    if (field === 'status') {
      const nextParams = new URLSearchParams(searchParams);
      if (value) {
        nextParams.set('status', value);
      } else {
        nextParams.delete('status');
      }
      setSearchParams(nextParams, { replace: true });
    } else if (field === 'search') {
      const nextParams = new URLSearchParams(searchParams);
      if (value) {
        nextParams.set('search', value);
      } else {
        nextParams.delete('search');
      }
      setSearchParams(nextParams, { replace: true });
    } else if (half && SHARED_FILTERS.includes(field)) {
      const nextParams = new URLSearchParams(searchParams);
      if (value) nextParams.set(field, value);
      else nextParams.delete(field);
      setSearchParams(nextParams, { replace: true });
    }
  };

  const handleClearFilters = () => {
    setFilters({ client: '', assignee: '', status: '', pLevel: '', highlightColor: '', flag: '', search: '' });
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('status');
    nextParams.delete('search');
    setSearchParams(nextParams, { replace: true });
  };

  const computeFlagPopoverDirection = (triggerElement) => {
    if (!triggerElement) return 'down';
    const rect = triggerElement.getBoundingClientRect();
    const wrapperRect = tableWrapperRef.current?.getBoundingClientRect();
    const topBound = wrapperRect ? Math.max(0, wrapperRect.top) : 0;
    const bottomBound = wrapperRect ? Math.min(window.innerHeight, wrapperRect.bottom) : window.innerHeight;
    const popoverHeight = 220;
    const spaceBelow = bottomBound - rect.bottom;
    const spaceAbove = rect.top - topBound;
    if (spaceBelow >= popoverHeight) return 'down';
    else if (spaceAbove >= popoverHeight) return 'up';
    else return spaceBelow >= spaceAbove ? 'down' : 'up';
  };

  // ---- Filtering & Sorting ----
  const ARCHIVE_STATUSES = ['Placed', 'Lost', 'Hold'];

  // Searched in all positions at once, so this list and the search box always agree.
  // Words can be in any order: "Head marketing" finds "Head of Marketing".
  const { items: globalMatches, similar: onlySimilar } = useMemo(
    () => (filters.search.trim() ? searchList(allPositions, filters.search, positionText) : { items: [], similar: false }),
    [allPositions, filters.search]
  );
  const searchedIds = useMemo(
    () => (filters.search.trim() ? new Set(globalMatches.map(p => p._id)) : null),
    [globalMatches, filters.search]
  );

  const filteredPositions = useMemo(() => {
    let filtered = positions.filter(pos => {
      // Base exclusion: archived statuses never appear in main view unless explicitly selected in the status filter
      if (ARCHIVE_STATUSES.includes(pos.status) && filters.status !== pos.status) return false;

      const matchesClient = !filters.client || pos.client?._id === filters.client;

      let matchesAssignee = true;
      if (filters.assignee) {
        if (filters.assignee === 'unassigned') {
          matchesAssignee = !pos.assignee && (!pos.parallelAssignees || pos.parallelAssignees.length === 0);
        } else {
          matchesAssignee =
            pos.assignee?._id === filters.assignee ||
            (pos.parallelAssignees || []).some(pa => pa._id === filters.assignee);
        }
      }

      const matchesStatus = !filters.status || pos.status === filters.status;
      const matchesPLevel = !filters.pLevel || pos.pLevel === filters.pLevel;
      let matchesFlag = true;
      if (filters.flag) {
        const flags = pos.flags || {};
        matchesFlag = flags[filters.flag] !== null && flags[filters.flag] !== undefined;
      }

      const matchesSearch = !searchedIds || searchedIds.has(pos._id);

      return matchesClient && matchesAssignee && matchesStatus &&
             matchesPLevel && matchesFlag && matchesSearch;
    });

    const focus = filtered.filter(p => p.status === 'Focus');
    const clientDecision = filtered.filter(p => p.status === 'Client Decision');
    const others = filtered.filter(p => p.status !== 'Focus' && p.status !== 'Client Decision');

    const sortAlpha = (a, b) => {
      const clientA = (a.client?.clientName || '').toLowerCase();
      const clientB = (b.client?.clientName || '').toLowerCase();
      if (clientA !== clientB) return clientA.localeCompare(clientB);
      return (a.position || '').localeCompare(b.position || '');
    };

    focus.sort(sortAlpha);
    others.sort(sortAlpha);
    clientDecision.sort(sortAlpha);

    return [...focus, ...others, ...clientDecision];
  }, [positions, filters, searchedIds]);

  // ---- CRUD handlers ----

  const handlePrimaryAssign = async (pos, newTaId) => {
    const oldAssignee = pos.assignee?._id || null;
    if (oldAssignee === newTaId) return;

    setUpdatingId(pos._id);
    setPositionsCache(prev =>
      (prev || []).map(p =>
        p._id === pos._id
          ? { ...p, assignee: newTaId ? tas.find(t => t._id === newTaId) : null }
          : p
      )
    );

    try {
      const res = await assignPosition(pos._id, newTaId, newTaId ? 'Primary assignment changed' : 'Unassigned', 'primary');
      setPositionsCache(prev =>
        (prev || []).map(p => {
          if (p._id !== pos._id) return p;
          const merged = { ...p, ...res.data };
          merged.assignee = newTaId ? tas.find(t => t._id === newTaId) : null;
          return merged;
        })
      );
      invalidatePositionsCache();
    } catch (err) {
      setPositionsCache(prev =>
        (prev || []).map(p =>
          p._id === pos._id
            ? { ...p, assignee: oldAssignee ? tas.find(t => t._id === oldAssignee) : null }
            : p
        )
      );
      alert(err.response?.data?.error || 'Failed to assign TA');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleParallelAssign = async (pos, newParallelIds) => {
    const oldParallel = pos.parallelAssignees?.map(a => a._id) || [];
    const sortedOld = [...oldParallel].sort();
    const sortedNew = [...newParallelIds].sort();
    if (sortedOld.join(',') === sortedNew.join(',')) return;

    setUpdatingId(pos._id);
    setPositionsCache(prev =>
      (prev || []).map(p =>
        p._id === pos._id
          ? { ...p, parallelAssignees: newParallelIds.map(id => tas.find(t => t._id === id)).filter(Boolean) }
          : p
      )
    );

    try {
      const res = await updatePosition(pos._id, { parallelAssignees: newParallelIds });
      setPositionsCache(prev =>
        (prev || []).map(p => {
          if (p._id !== pos._id) return p;
          return { ...p, ...res.data };
        })
      );
      invalidatePositionsCache();
    } catch (err) {
      setPositionsCache(prev =>
        (prev || []).map(p =>
          p._id === pos._id
            ? { ...p, parallelAssignees: oldParallel.map(id => tas.find(t => t._id === id)).filter(Boolean) }
            : p
        )
      );
      alert(err.response?.data?.error || 'Failed to update parallel assignees');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDirectUpdate = async (pos, field, value) => {
    if (field === 'assignee') {
      await handlePrimaryAssign(pos, value);
      return;
    }
    const prevValue = pos[field];
    setUpdatingId(pos._id);
    setPositionsCache(prev =>
      (prev || []).map(p =>
        p._id === pos._id ? { ...p, [field]: value } : p
      )
    );
    try {
      const res = await updatePosition(pos._id, { [field]: value });
      setPositionsCache(prev =>
        (prev || []).map(p => {
          if (p._id !== pos._id) return p;
          return { ...p, ...res.data };
        })
      );
      invalidatePositionsCache();
    } catch (err) {
      setPositionsCache(prev =>
        (prev || []).map(p =>
          p._id === pos._id ? { ...p, [field]: prevValue } : p
        )
      );
      alert(err.response?.data?.error || `Failed to update ${field}`);
    } finally {
      setUpdatingId(null);
    }
  };

  // ---- Manual SC % (Service Contribution Score) Handlers ----
  const handleScScoreInputChange = (pos, rawVal) => {
    if (rawVal === '') {
      setLocalScScores(prev => ({ ...prev, [pos._id]: '' }));
      return;
    }
    const parsed = Number(rawVal);
    if (isNaN(parsed)) return;
    if (parsed < 0 || parsed > 100) return;
    setLocalScScores(prev => ({ ...prev, [pos._id]: rawVal }));
  };

  const handleScScoreSave = async (pos, rawVal) => {
    const trimmed = String(rawVal ?? '').trim();
    let finalScore = null;
    if (trimmed !== '') {
      const num = Number(trimmed);
      if (isNaN(num) || num < 0 || num > 100) {
        alert('SC % must be between 0 and 100.');
        setLocalScScores(prev => {
          const next = { ...prev };
          delete next[pos._id];
          return next;
        });
        return;
      }
      finalScore = Math.round(num);
    }

    const existingScore = pos.serviceContributionScore ?? null;
    if (finalScore === existingScore) {
      setLocalScScores(prev => {
        const next = { ...prev };
        delete next[pos._id];
        return next;
      });
      return;
    }

    const prevScore = pos.serviceContributionScore ?? null;
    setPositionsCache(prev =>
      (prev || []).map(p =>
        p._id === pos._id ? { ...p, serviceContributionScore: finalScore } : p
      )
    );

    try {
      const res = await updatePosition(pos._id, { serviceContributionScore: finalScore });
      setPositionsCache(prev =>
        (prev || []).map(p => (p._id === pos._id ? { ...p, ...res.data } : p))
      );
      setLocalScScores(prev => {
        const next = { ...prev };
        delete next[pos._id];
        return next;
      });
      invalidatePositionsCache();
    } catch (err) {
      setPositionsCache(prev =>
        (prev || []).map(p =>
          p._id === pos._id ? { ...p, serviceContributionScore: prevScore } : p
        )
      );
      setLocalScScores(prev => {
        const next = { ...prev };
        delete next[pos._id];
        return next;
      });
      alert(err.response?.data?.error || 'Failed to save SC % score');
    }
  };

  // ---- Direct Inline Cell Editing for Client & Position/Designation ----
  const startInlineCellEdit = (pos, field) => {
    if (savingInlineCell) return;
    if (field === 'client') {
      setActiveInlineCell({ posId: pos._id, field: 'client' });
      setInlineCellValue(pos.client?._id || '');
    } else if (field === 'position') {
      setActiveInlineCell({ posId: pos._id, field: 'position' });
      setInlineCellValue(pos.position || '');
    }
  };

  const cancelInlineCellEdit = () => {
    setActiveInlineCell(null);
    setInlineCellValue('');
  };

  // Saves one changed cell and offers Undo, because clicking away also saves
  const saveInlineCellEdit = async (pos, value) => {
    const { field } = activeInlineCell;
    const before = field === 'client' ? pos.client?._id || '' : pos.position;
    const next = value.trim();
    if (!next || next === before) {
      cancelInlineCellEdit();
      return;
    }
    const write = async (newValue) => {
      const res = await updatePosition(pos._id, { [field]: newValue });
      setPositionsCache(prev => (prev || []).map(p => (p._id === pos._id ? { ...p, ...res.data } : p)));
      invalidatePositionsCache();
    };
    setSavingInlineCell(true);
    try {
      await write(next);
      cancelInlineCellEdit();
      if (before) offerUndo(field === 'client' ? 'Client changed' : 'Name changed', () => write(before));
    } catch (err) {
      alert(err.response?.data?.error || 'The change was not saved. Please try again.');
    } finally {
      setSavingInlineCell(false);
    }
  };

  const startEdit = (pos) => {
    setEditingId(pos._id);
    setEditForm({
      position: pos.position,
      client: pos.client?._id || '',
      packageRange: pos.packageRange || '',
      salary: pos.salary || null,
      cvCount: pos.cvCount ?? '',
      extShortlistCount: pos.extShortlistCount ?? '',
    });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditForm({});
  };

  const handleEditFormChange = (e) => {
    const { name, value } = e.target;
    setEditForm(prev => ({ ...prev, [name]: value }));
  };

  const saveEdit = async (pos) => {
    if (!editForm.position?.trim()) return alert('Position title is required');
    setSavingEdit(true);
    try {
      const payload = {
        position: editForm.position.trim(),
        client: editForm.client || null,
        packageRange: editForm.packageRange ? editForm.packageRange.trim() : '',
        salary: editForm.salary !== undefined ? editForm.salary : (pos.salary || null),
        cvCount: editForm.cvCount === '' ? null : Number(editForm.cvCount),
        extShortlistCount: editForm.extShortlistCount === ''
          ? null
          : editForm.extShortlistCount === 'Client Review'
            ? 'Client Review'
            : Number(editForm.extShortlistCount),
      };
      const res = await updatePosition(pos._id, payload);
      setPositionsCache(prev =>
        (prev || []).map(p => {
          if (p._id !== pos._id) return p;
          return { ...p, ...res.data };
        })
      );
      invalidatePositionsCache();
      setEditingId(null);
      setEditForm({});
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to save changes');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleFlagOverrideChange = async (pos, flagKey, mode) => {
    const prevOverrides = pos.flagOverrides || {};
    if ((prevOverrides[flagKey] || 'auto') === mode) { setFlagPopoverId(null); return; }
    const nextOverrides = { ...prevOverrides, [flagKey]: mode };
    setFlagPopoverId(null);
    setUpdatingId(pos._id);
    try {
      const res = await updatePosition(pos._id, { flagOverrides: nextOverrides });
      setPositionsCache(prev =>
        (prev || []).map(p => (p._id === pos._id ? { ...p, ...res.data } : p))
      );
      invalidatePositionsCache();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to update flag');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDeleteClick = (pos) => {
    setDeleteTarget(pos);
    setShowDeleteModal(true);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deletePosition(deleteTarget._id);
      setPositionsCache(prev => (prev || []).filter(p => p._id !== deleteTarget._id));
      setShowDeleteModal(false);
      setDeleteTarget(null);
      invalidatePositionsCache();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to delete position');
    } finally {
      setDeleting(false);
    }
  };

  const cancelDelete = () => {
    setShowDeleteModal(false);
    setDeleteTarget(null);
  };

  const refreshList = async () => {
    queryClient.invalidateQueries({ queryKey: ['positions'] });
  };

  // ---- Selection and Bulk Actions Handlers ----
  const selectedPositionsList = useMemo(() => {
    return positions.filter(p => selectedPositionIds.has(p._id));
  }, [positions, selectedPositionIds]);

  const selectedUniqueClients = useMemo(() => {
    const clientMap = new Map();
    selectedPositionsList.forEach(pos => {
      const clientId = pos.client?._id;
      if (clientId && !clientMap.has(clientId)) {
        clientMap.set(clientId, pos.client.clientName || 'Unknown Client');
      }
    });
    return Array.from(clientMap.entries()).map(([id, name]) => ({ id, name }));
  }, [selectedPositionsList]);

  const handleToggleSelect = (id) => {
    setSelectedPositionIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAll = () => {
    const visibleIds = filteredPositions.map(p => p._id);
    if (visibleIds.length === 0) return;
    const allSelected = visibleIds.every(id => selectedPositionIds.has(id));
    if (allSelected) {
      setSelectedPositionIds(new Set());
    } else {
      setSelectedPositionIds(new Set(visibleIds));
    }
  };

  const handleCancelSelect = () => {
    setIsSelectMode(false);
    setSelectedPositionIds(new Set());
  };

  const handleInitiateBulkMove = () => {
    if (selectedPositionIds.size === 0) return;
    setShowBulkConfirmModal(true);
  };

  const handleConfirmBulkMove = async () => {
    if (selectedPositionIds.size === 0) return;
    setIsBulkUpdating(true);
    const ids = Array.from(selectedPositionIds);
    const targetEngagement = !isEngagedMode;
    try {
      await bulkUpdateEngagement(ids, targetEngagement);
      queryClient.invalidateQueries({ queryKey: ['positions'] });
      setIsSelectMode(false);
      setSelectedPositionIds(new Set());
      setShowBulkConfirmModal(false);
    } catch (err) {
      setFeedbackToast({
        type: 'error',
        message: err.response?.data?.error || err.message || 'Failed to update engagement'
      });
    } finally {
      setIsBulkUpdating(false);
    }
  };

  const handleQuickToggleConfidence = async (pos) => {
    const targetEngagement = !pos.isEngaged;
    try {
      await bulkUpdateEngagement([pos._id], targetEngagement);
      queryClient.invalidateQueries({ queryKey: ['positions'] });
      offerUndo(targetEngagement ? 'Moved to Confident' : 'Removed from Confident', async () => {
        await bulkUpdateEngagement([pos._id], !targetEngagement);
        queryClient.invalidateQueries({ queryKey: ['positions'] });
      });
    } catch (err) {
      setFeedbackToast({
        type: 'error',
        message: err.response?.data?.error || err.message || 'Failed to update confidence status'
      });
    }
  };

  // ---- Options ----
  const clientOptions = useMemo(() => {
    const activeClientIds = new Set(
      positions.map(p => (p.client?._id || p.client)?.toString()).filter(Boolean)
    );
    return clients
      .filter(c => activeClientIds.has(c._id.toString()))
      .map(c => ({ value: c._id, label: c.clientName }));
  }, [clients, positions]);

  // When one TA is chosen: how many open positions they have in the other list
  const chosenTa = !half && tas.find(ta => ta._id === filters.assignee);
  const inOtherList = chosenTa
    ? allPositions.filter(p => Boolean(p.isEngaged) !== isEngagedMode && !ARCHIVE_STATUSES.includes(p.status) &&
        [p.assignee, ...(p.parallelAssignees || [])].some(ta => ta?._id === chosenTa._id)).length
    : 0;

  const assigneeOptions = taOptions(tas);
  const levelOptions = PLEVEL_OPTIONS.map(p => ({ value: p, label: p }));
  const flagOptions = FLAG_OPTIONS.map(f => ({ value: f.value, label: f.label }));

  // Filter dropdown excludes archived statuses (unless one is currently selected)
  const filterStatusOptions = (
    ARCHIVE_STATUSES.includes(filters.status)
      ? ALL_STATUS_OPTIONS
      : ALL_STATUS_OPTIONS.filter(s => !ARCHIVE_STATUSES.includes(s))
  ).map(s => ({ value: s, label: s }));

  // Inline row status dropdown keeps ALL statuses so users can archive from the row
  const rowStatusOptions = ALL_STATUS_OPTIONS.map(s => {
    const sc = STATUS_COLORS[s] || { bg: '#e5e7eb', text: '#374151' };
    return { value: s, label: s, bg: sc.bg, text: sc.text };
  });
  const rowLevelOptions = PLEVEL_OPTIONS.map(p => ({ value: p, label: p, ...PLEVEL_COLORS[p] }));

  if (loading || positionsLoading) return <Skeleton page rows={12} />;
  if (error || positionsError) return <div className="positions-error">Error: {error || positionsError?.message}</div>;

  // ---- Grid view grouping: Fence positions pinned to the top regardless
  // of P-Level, everything else grouped by P-Level as before. ----
  const fencePositions = filteredPositions.filter(p => p.status === 'Fence');
  const nonFenceByLevel = (pl) => filteredPositions.filter(p => p.pLevel === pl && p.status !== 'Fence');
  // The numbers run on from one group to the next, so the last one is the total
  const firstNumberOf = (pl) => PLEVEL_OPTIONS
    .slice(0, PLEVEL_OPTIONS.indexOf(pl))
    .reduce((next, level) => next + nonFenceByLevel(level).length, fencePositions.length + 1);

  return (
    <div ref={rootRef} className={half ? 'positions positions--half' : 'positions'}>
      {half ? (
        <h2 className="positions-half-title">
          {isEngagedMode ? 'Confident' : 'Positions'}
          <span className="positions-total">{filteredPositions.length}</span>
        </h2>
      ) : (
      <div className="positions-header">
        <div>
          <PositionTabs />
          <h1>
            {isEngagedMode ? 'Confident Positions' : 'Positions'}
            <span className="positions-total">{filteredPositions.length}</span>
          </h1>
        </div>
        <div className="header-actions">
          {viewMode === 'table' && (
            <div className="row-sizes" role="group" aria-label="Row height">
              {ROW_SIZES.map(size => (
                <button key={size} type="button" aria-pressed={rowSize === size} className={rowSize === size ? 'has-pill' : ''} onClick={() => chooseRowSize(size)}>
                  {rowSize === size && <TabPill group="rows" />}
                  {size}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            className={`btn-select-toggle ${isSelectMode ? 'active' : ''}`}
            onClick={() => {
              if (isSelectMode) {
                handleCancelSelect();
              } else {
                setIsSelectMode(true);
              }
            }}
          >
            {isSelectMode ? 'Cancel Selection' : 'Select'}
          </button>
          <div className="view-toggle">
            <button
              type="button"
              className={`view-toggle-btn ${viewMode === 'table' ? 'active has-pill' : ''}`}
              onClick={() => setViewMode('table')}
              title="Table view"
            >
              {viewMode === 'table' && <TabPill group="position-view" />}
              <TableViewIcon /> Table
            </button>
            <button
              type="button"
              className={`view-toggle-btn ${viewMode === 'grid' ? 'active has-pill' : ''}`}
              onClick={() => setViewMode('grid')}
              title="Grid view"
            >
              {viewMode === 'grid' && <TabPill group="position-view" />}
              <GridViewIcon /> Grid
            </button>
          </div>
          {!isEngagedMode && (
            <button className="btn-primary" onClick={() => navigate('/positions/new')}>+ New Position</button>
          )}
        </div>
      </div>
      )}

      {feedbackToast && (
        <div className={`engagement-toast ${feedbackToast.type}`}>
          <span>{feedbackToast.type === 'success' ? '✓' : '⚠'} {feedbackToast.message}</span>
          <button type="button" onClick={() => setFeedbackToast(null)}>×</button>
        </div>
      )}

      {isSelectMode && (
        <div className="selection-action-bar">
          <div className="selection-info">
            <span className="selection-count">
              <strong>{selectedPositionIds.size}</strong> of {filteredPositions.length} position{filteredPositions.length !== 1 ? 's' : ''} selected
            </span>
            <button
              type="button"
              className="btn-select-all-toggle"
              onClick={handleSelectAll}
            >
              {filteredPositions.length > 0 && selectedPositionIds.size === filteredPositions.length ? 'Deselect All' : 'Select All Visible'}
            </button>
          </div>

          <div className="selection-actions">
            <button
              type="button"
              className="btn-bulk-move"
              style={{
                background: isEngagedMode ? '#0284c7' : '#059669'
              }}
              disabled={selectedPositionIds.size === 0 || isBulkUpdating}
              onClick={handleInitiateBulkMove}
            >
              {isEngagedMode ? 'Move Back to Positions' : 'Move to Confident Positions'}
            </button>

            <button
              type="button"
              className="btn-cancel-select"
              disabled={isBulkUpdating}
              onClick={handleCancelSelect}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {!half && (
      <div className="filters-bar">
        <PositionSearch
          value={filters.search}
          onChange={text => handleFilterChange('search', text)}
          matches={globalMatches}
          similar={onlySimilar}
          statusColors={STATUS_COLORS}
          onOpen={p => handleOpenDetails(p, 'details')}
        />
        <div className="filters-group">
          <HeaderFilter options={clientOptions} value={filters.client} onChange={(v) => handleFilterChange('client', v)} allLabel="All" label="Client" showLabel searchable />
          <HeaderFilter options={filterStatusOptions} value={filters.status} onChange={(v) => handleFilterChange('status', v)} allLabel="All" label="Status" showLabel />
          <HeaderFilter options={assigneeOptions} value={filters.assignee} onChange={(v) => handleFilterChange('assignee', v)} allLabel="All" label="TA" showLabel />
          <HeaderFilter options={flagOptions} value={filters.flag} onChange={(v) => handleFilterChange('flag', v)} allLabel="All" label="Flag" showLabel />
          {(filters.client || filters.pLevel || filters.status || filters.assignee || filters.flag || filters.search) && (
            <button
              type="button"
              className="clear-filters-btn"
              onClick={handleClearFilters}
            >
              Clear filters
            </button>
          )}
        </div>
      </div>
      )}

      {inOtherList > 0 && (
        <p className="also-in" role="status">
          {chosenTa.name} also has <b>{inOtherList}</b> {isEngagedMode ? '' : 'confident '}{inOtherList === 1 ? 'position' : 'positions'}{isEngagedMode ? ' in Positions' : ''}.
          <Link to={`/positions-overview?assignee=${chosenTa._id}`}>Show both lists</Link>
        </p>
      )}

      {onlySimilar && filteredPositions.length > 0 && (
        <p className="search-hint" role="status">Nothing is spelled &quot;{filters.search.trim()}&quot;. These look similar.</p>
      )}

      {viewMode === 'table' ? (
        <div className="positions-table-panel" data-rows={half ? 'Compact' : rowSize}>
          <div
            ref={tableWrapperRef}
            className="table-wrapper"
            onScroll={(e) => {
              throttledSaveScroll({
                tableScroll: { top: e.currentTarget.scrollTop, left: e.currentTarget.scrollLeft }
              });
            }}
          >
            <table className="positions-table">
              <colgroup>
                {isSelectMode && <col style={{ width: '48px' }} />}
                <col style={{ width: `${NUMBER_COL_WIDTH}px` }} />
                {COLUMN_CONFIG.map(col => {
                  const width = colWidths[col.id] || col.defaultWidth;
                  return <col key={col.id} style={{ width: `${width}px` }} />;
                })}
              </colgroup>
              <thead>
                <tr>
                  {isSelectMode && (
                    <th className="th-sticky-select">
                      <input
                        type="checkbox"
                        checked={filteredPositions.length > 0 && selectedPositionIds.size === filteredPositions.length}
                        ref={el => {
                          if (el) {
                            el.indeterminate = selectedPositionIds.size > 0 && selectedPositionIds.size < filteredPositions.length;
                          }
                        }}
                        onChange={handleSelectAll}
                        title="Select all"
                        style={{ cursor: 'pointer', transform: 'scale(1.15)' }}
                      />
                    </th>
                  )}

                  <th className="th-sticky-1 row-number" style={{ left: isSelectMode ? '48px' : '0px' }}>
                    <span className="th-content">No.</span>
                  </th>

                  <th
                    className="th-sticky-2 th-with-filter"
                    style={{
                      left: `${(isSelectMode ? 48 : 0) + NUMBER_COL_WIDTH}px`
                    }}
                  >
                    <div className="th-content">
                      <span>Client</span>
                      <HeaderFilter options={clientOptions} value={filters.client} onChange={(v) => handleFilterChange('client', v)} allLabel="All" label="Client" />
                    </div>
                    <div
                      className="col-resizer"
                      onMouseDown={(e) => handleStartResize(e, 'client')}
                      title="Drag to resize"
                    />
                  </th>

                  <th
                    className="th-sticky-3"
                    style={{
                      left: `${
                        (isSelectMode ? 48 : 0) +
                        NUMBER_COL_WIDTH +
                        (colWidths.client || 155)
                      }px`
                    }}
                  >
                    <span className="th-content">Position</span>
                    <div
                      className="col-resizer"
                      onMouseDown={(e) => handleStartResize(e, 'position')}
                      title="Drag to resize"
                    />
                  </th>

                  <th>
                    <span className="th-content">Package Range</span>
                    <div
                      className="col-resizer"
                      onMouseDown={(e) => handleStartResize(e, 'packageRange')}
                      title="Drag to resize"
                    />
                  </th>

                  <th className="th-with-filter">
                    <div className="th-content">
                      <span>Level</span>
                      <HeaderFilter options={levelOptions} value={filters.pLevel} onChange={(v) => handleFilterChange('pLevel', v)} allLabel="All" label="Level" />
                    </div>
                    <div
                      className="col-resizer"
                      onMouseDown={(e) => handleStartResize(e, 'pLevel')}
                      title="Drag to resize"
                    />
                  </th>

                  <th className="th-with-filter">
                    <div className="th-content">
                      <span>Status</span>
                      <HeaderFilter options={filterStatusOptions} value={filters.status} onChange={(v) => handleFilterChange('status', v)} allLabel="All" label="Status" />
                    </div>
                    <div
                      className="col-resizer"
                      onMouseDown={(e) => handleStartResize(e, 'status')}
                      title="Drag to resize"
                    />
                  </th>

                  <th className="th-with-filter">
                    <div className="th-content">
                      <span>Assignees</span>
                      <HeaderFilter options={assigneeOptions} value={filters.assignee} onChange={(v) => handleFilterChange('assignee', v)} allLabel="All" label="TA" />
                    </div>
                    <div
                      className="col-resizer"
                      onMouseDown={(e) => handleStartResize(e, 'assignee')}
                      title="Drag to resize"
                    />
                  </th>

                  <th className="th-with-filter">
                    <div className="th-content">
                      <span>Flags</span>
                      <HeaderFilter options={flagOptions} value={filters.flag} onChange={(v) => handleFilterChange('flag', v)} allLabel="All" label="Flag" />
                    </div>
                    <div
                      className="col-resizer"
                      onMouseDown={(e) => handleStartResize(e, 'flag')}
                      title="Drag to resize"
                    />
                  </th>

                  <th className="th-number">
                    <span className="th-content">INT</span>
                    <div
                      className="col-resizer"
                      onMouseDown={(e) => handleStartResize(e, 'cvCount')}
                      title="Drag to resize"
                    />
                  </th>

                  <th className="th-number">
                    <span className="th-content">EXT</span>
                    <div
                      className="col-resizer"
                      onMouseDown={(e) => handleStartResize(e, 'extShortlistCount')}
                      title="Drag to resize"
                    />
                  </th>

                  {SHOW_SC_SCORE && (
                    <th
                      title="Manual Service Contribution score. Enter a percentage based on how well the team has served this client."
                    >
                      <span className="th-content">SC %</span>
                      <div
                        className="col-resizer"
                        onMouseDown={(e) => handleStartResize(e, 'serviceContributionScore')}
                        title="Drag to resize"
                      />
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {filteredPositions.length === 0 ? (
                  <tr>
                    <td colSpan={(isSelectMode ? 2 : 1) + COLUMN_CONFIG.length} className="no-rows">
                      No positions found
                    </td>
                  </tr>
                ) : (
                  filteredPositions.map((pos, index) => {
                    const flagEntries = pos.flags ? Object.entries(pos.flags).filter(([, f]) => f !== null) : [];
                    const isUpdating = updatingId === pos._id;
                    const isEditingClient = activeInlineCell?.posId === pos._id && activeInlineCell?.field === 'client';
                    const isEditingPosition = activeInlineCell?.posId === pos._id && activeInlineCell?.field === 'position';

                    const numberLeft = isSelectMode ? 48 : 0;
                    const stickyClientLeft = numberLeft + NUMBER_COL_WIDTH;
                    const stickyPosLeft = stickyClientLeft + (colWidths.client || 155);

                    const formattedPkg = formatSalary(pos.salary, pos.packageRange) || '—';
                    const rawScInput = localScScores[pos._id] !== undefined
                      ? localScScores[pos._id]
                      : (pos.serviceContributionScore !== null && pos.serviceContributionScore !== undefined ? String(pos.serviceContributionScore) : '');
                    const scNumericVal = rawScInput !== '' && !isNaN(Number(rawScInput))
                      ? Math.max(0, Math.min(100, Number(rawScInput)))
                      : 0;
                    const scFillClass = rawScInput === ''
                      ? ''
                      : scNumericVal < 50
                      ? 'sc-fill--low'
                      : scNumericVal < 70
                      ? 'sc-fill--mid'
                      : '';

                    const setSummaryTooltip = Array.isArray(pos.submissionSets) && pos.submissionSets.length > 0
                      ? ` (${pos.submissionSets.map(s => `${s.setNumber}: ${s.cvCount ?? 0}`).join(', ')})`
                      : '';

                    return (
                      <tr key={pos._id} className={selectedPositionIds.has(pos._id) ? 'row-selected' : ''} onClickCapture={e => handleRowClick(e, pos)}>
                        {isSelectMode && (
                          <td className="td-sticky-select" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={selectedPositionIds.has(pos._id)}
                              onChange={() => handleToggleSelect(pos._id)}
                              style={{ cursor: 'pointer', transform: 'scale(1.15)' }}
                            />
                          </td>
                        )}

                        <td className="td-sticky-1 row-number" style={{ left: `${numberLeft}px` }}>
                          <div className="row-number-content">
                          <button
                            type="button"
                            className={`quick-confidence-star-btn ${pos.isEngaged ? 'active' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleQuickToggleConfidence(pos);
                            }}
                            title={pos.isEngaged ? "Confident Position (Click to remove)" : "Click to mark as Confident Position"}
                          >
                            <Star
                              size={14}
                              className={`quick-confidence-star-icon ${pos.isEngaged ? 'star-filled' : 'star-outline'}`}
                            />
                          </button>
                            {index + 1}
                          </div>
                        </td>

                        <td
                          className="td-sticky-2 td-inline-editable"
                          style={{ left: `${stickyClientLeft}px` }}
                        >
                          {isEditingClient ? (
                            <select
                              className="inline-edit-input client-name-text"
                              aria-label="Client"
                              value={inlineCellValue}
                              autoFocus
                              disabled={savingInlineCell}
                              onFocus={(e) => { try { e.currentTarget.showPicker(); } catch { /* the list opens on the next click */ } }}
                              onChange={(e) => { setInlineCellValue(e.target.value); saveInlineCellEdit(pos, e.target.value); }}
                              onKeyDown={(e) => { if (e.key === 'Escape') cancelInlineCellEdit(); }}
                              onBlur={() => { if (!savingInlineCell) cancelInlineCellEdit(); }}
                            >
                              {!inlineCellValue && <option value="">Choose a client</option>}
                              {clients.map(c => (
                                <option key={c._id} value={c._id}>{c.clientName}</option>
                              ))}
                            </select>
                          ) : (
                            <button
                              type="button"
                              className="inline-cell-trigger client-name-trigger"
                              onClick={() => startInlineCellEdit(pos, 'client')}
                              title={`${pos.client?.clientName || '—'} — double-click to edit`}
                            >
                              <span className="text-ellipsis client-name-text">{pos.client?.clientName || '—'}</span>
                            </button>
                          )}
                        </td>

                        <td
                          className="td-sticky-3 td-inline-editable"
                          style={{ left: `${stickyPosLeft}px` }}
                        >
                          {isEditingPosition ? (
                            <input
                              type="text"
                              className="inline-edit-input position-name-text"
                              aria-label="Position name"
                              value={inlineCellValue}
                              autoFocus
                              readOnly={savingInlineCell}
                              onChange={(e) => setInlineCellValue(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') e.currentTarget.blur(); // leaving the cell saves it
                                if (e.key === 'Escape') {
                                  e.currentTarget.dataset.cancelled = 'yes';
                                  cancelInlineCellEdit();
                                }
                              }}
                              onBlur={(e) => { if (!e.currentTarget.dataset.cancelled) saveInlineCellEdit(pos, inlineCellValue); }}
                            />
                          ) : (
                            <button
                              type="button"
                              className="inline-cell-trigger position-name-trigger"
                              onClick={() => startInlineCellEdit(pos, 'position')}
                              title={`${pos.position} — double-click to edit`}
                            >
                              <span className="text-ellipsis position-name-text">{pos.position}</span>
                            </button>
                          )}
                          <div className="position-jo">
                            <span className="jo-link">{pos.jobOrderId}</span>
                            {(pos.isReactivated || pos.status === 'Reactivated') && (
                              <span className="reactivated-tag" title="Reactivated Requirement">↻</span>
                            )}
                          </div>
                        </td>

                        <td className="td-package-range">
                          <button
                            type="button"
                            className="salary-cell-view-btn"
                            onClick={() => {
                              setTempSalaryModalData({
                                salary: pos.salary,
                                packageRange: pos.packageRange
                              });
                              setSalaryModalPosition(pos);
                            }}
                            title={formattedPkg !== '—' ? `${formattedPkg} — double-click to edit` : 'Double-click to add the package'}
                          >
                            <span className="package-range-value">{formattedPkg}</span>
                          </button>
                        </td>

                        <td className="td-dropdown">
                          <InlineDropdown value={pos.pLevel} options={rowLevelOptions} onChange={(v) => handleDirectUpdate(pos, 'pLevel', v)} disabled={isUpdating} shape="circle" />
                        </td>

                        <td className="td-dropdown">
                          <InlineDropdown value={pos.status} options={rowStatusOptions} onChange={(v) => handleDirectUpdate(pos, 'status', v)} disabled={isUpdating} shape="pill" />
                        </td>

                        <td className="td-dropdown">
                          <CompactAssigneesCell
                            pos={pos}
                            tas={tas}
                            onPrimaryAssign={(p, newId) => handlePrimaryAssign(p, newId)}
                            onParallelAssign={(p, newIds) => handleParallelAssign(p, newIds)}
                            disabled={isUpdating}
                          />
                        </td>

                        <td className="td-dropdown">
                          <div className="flags-cell">
                            {flagEntries.slice(0, 1).map(([flagKey, flag]) => {
                              const popoverKey = `${pos._id}:${flagKey}`;
                              const currentMode = pos.flagOverrides?.[flagKey] || 'auto';
                              const isOpen = flagPopoverId === popoverKey;
                              const direction = flagPopoverDirection[popoverKey] || 'down';
                              return (
                                <div className="flag-badge-wrap" key={flagKey}>
                                  <button type="button" className="flag-badge-btn" onClick={(e) => {
                                    if (flagPopoverId === popoverKey) setFlagPopoverId(null);
                                    else {
                                      const dir = computeFlagPopoverDirection(e.currentTarget);
                                      setFlagPopoverDirection(prev => ({ ...prev, [popoverKey]: dir }));
                                      setFlagPopoverId(popoverKey);
                                    }
                                  }} title={`${flag.label} — double-click to change`}>
                                    <FlagBadge flag={flag} />
                                  </button>
                                  {isOpen && (
                                    <>
                                      <div className="popover-backdrop" onClick={() => setFlagPopoverId(null)} />
                                      <div className={`flag-popover flag-popover--${direction}`}>
                                        <div className="flag-popover-title">{flag.label}</div>
                                        {['auto', 'on', 'off'].map(mode => (
                                          <button key={mode} className={`flag-popover-option ${currentMode === mode ? 'selected' : ''}`} onClick={() => handleFlagOverrideChange(pos, flagKey, mode)}>
                                            {mode === 'auto' ? 'Auto (default)' : mode === 'on' ? 'Force On' : 'Turn Off'}
                                          </button>
                                        ))}
                                      </div>
                                    </>
                                  )}
                                </div>
                              );
                            })}
                            {flagEntries.length > 1 && (
                              <button
                                type="button"
                                className="flags-more-btn"
                                onClick={(e) => {
                                  const manageKey = `${pos._id}:manage`;
                                  if (flagPopoverId === manageKey) setFlagPopoverId(null);
                                  else {
                                    const dir = computeFlagPopoverDirection(e.currentTarget);
                                    setFlagPopoverDirection(prev => ({ ...prev, [manageKey]: dir }));
                                    setFlagPopoverId(manageKey);
                                  }
                                }}
                                title={`${flagEntries.length - 1} more flag${flagEntries.length - 1 > 1 ? 's' : ''} (${flagEntries.slice(1).map(([, f]) => f.label).join(', ')}) — double-click to see all`}
                              >
                                +{flagEntries.length - 1}
                              </button>
                            )}
                            <div className="flag-badge-wrap">
                              <button type="button" className="flag-add-btn" onClick={(e) => {
                                const manageKey = `${pos._id}:manage`;
                                if (flagPopoverId === manageKey) setFlagPopoverId(null);
                                else {
                                  const dir = computeFlagPopoverDirection(e.currentTarget);
                                  setFlagPopoverDirection(prev => ({ ...prev, [manageKey]: dir }));
                                  setFlagPopoverId(manageKey);
                                }
                              }} title="Double-click to change flags">+</button>
                              {flagPopoverId === `${pos._id}:manage` && (
                                <>
                                  <div className="popover-backdrop" onClick={() => setFlagPopoverId(null)} />
                                  <div className={`flag-popover flag-popover--manage flag-popover--${flagPopoverDirection[`${pos._id}:manage`] || 'down'}`}>
                                    <div className="flag-popover-title">Manage Flags</div>
                                    {FLAG_OPTIONS.map(({ value: flagKey, label }) => {
                                      const currentMode = pos.flagOverrides?.[flagKey] || 'auto';
                                      return (
                                        <div className="flag-manage-row" key={flagKey}>
                                          <span className="flag-manage-label">{label}</span>
                                          <div className="flag-manage-btns">
                                            {['auto', 'on', 'off'].map(mode => (
                                              <button key={mode} className={`flag-mode-btn ${currentMode === mode ? 'active' : ''}`} onClick={() => handleFlagOverrideChange(pos, flagKey, mode)}>
                                                {mode === 'auto' ? 'Auto' : mode === 'on' ? 'On' : 'Off'}
                                              </button>
                                            ))}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        </td>

                        <td
                          className="count-cell count-cell--clickable"
                          data-tab="cvTracking"
                          title={`Internal Shortlist: ${pos.cvCount ?? '—'}${setSummaryTooltip} — click to open the CVs`}
                        >
                          {pos.cvCount ?? '—'}
                        </td>

                        <td
                          className="count-cell count-cell--clickable"
                          data-tab="cvTracking"
                          title={`External Shortlist: ${pos.extShortlistCount ?? '—'} — click to open the CVs`}
                        >
                          {pos.extShortlistCount === 'Client Review' ? (
                            <span className="ext-shortlist-badge ext-shortlist-badge--review">Review</span>
                          ) : (pos.extShortlistCount ?? '—')}
                        </td>

                        {SHOW_SC_SCORE && (
                          <td className="td-sc-score">
                            <div className="sc-satisfaction">
                              <input
                                className="sc-score-input"
                                type="number"
                                min="0"
                                max="100"
                                placeholder="—"
                                aria-label="Manual SC percentage"
                                value={rawScInput}
                                onChange={(e) => handleScScoreInputChange(pos, e.target.value)}
                                onBlur={(e) => handleScScoreSave(pos, e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.currentTarget.blur();
                                  }
                                }}
                              />
                              <span className="sc-percent-sign">%</span>
                              <span className="sc-track">
                                <span
                                  className={`sc-fill ${scFillClass}`}
                                  style={{ width: `${scNumericVal}%` }}
                                />
                              </span>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="positions-table-legend">
            <span>Click a row to open it · Double-click a cell to edit it</span>
            {SHOW_SC_SCORE && <span>SC % is entered and maintained manually by the team.</span>}
          </div>
        </div>
      ) : (
        <motion.div layoutScroll className="positions-grouped" onPointerMove={moveSpotlight}>
          {filteredPositions.length === 0 ? (
            <div className="no-rows">No positions found</div>
          ) : (
            <>
              <PositionGroup
                pLevel="Fence"
                labelOverride="Fence"
                positions={fencePositions}
                firstNumber={1}
                onView={(p) => handleOpenDetails(p, 'details')}
                onDelete={handleDeleteClick}
                isSelectMode={isSelectMode}
                selectedPositionIds={selectedPositionIds}
                onToggleSelect={handleToggleSelect}
                onToggleConfidence={handleQuickToggleConfidence}
              />
              {PLEVEL_OPTIONS.map(pl => (
                <PositionGroup
                  key={pl}
                  pLevel={pl}
                  positions={nonFenceByLevel(pl)}
                  firstNumber={firstNumberOf(pl)}
                  onView={(p) => handleOpenDetails(p, 'details')}
                  onDelete={handleDeleteClick}
                  isSelectMode={isSelectMode}
                  selectedPositionIds={selectedPositionIds}
                  onToggleSelect={handleToggleSelect}
                  onToggleConfidence={handleQuickToggleConfidence}
                />
              ))}
            </>
          )}
        </motion.div>
      )}

      {showBulkConfirmModal && (
        <div className="modal-overlay" onClick={() => !isBulkUpdating && setShowBulkConfirmModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h2 style={{ margin: '0 0 12px', fontSize: '18px', fontWeight: '700', color: '#0f3d24' }}>
              {isEngagedMode ? 'Move Back to Positions' : 'Move to Confident Positions'}
            </h2>
            <p style={{ margin: '0 0 16px', fontSize: '14px', color: '#4b5563', lineHeight: '1.5' }}>
              {isEngagedMode ? (
                <>
                  Are you sure you want to move <strong>{selectedPositionIds.size}</strong> selected position{selectedPositionIds.size > 1 ? 's' : ''} back to normal Positions?
                </>
              ) : (
                <>
                  Are you sure you want to move <strong>{selectedPositionIds.size}</strong> selected position{selectedPositionIds.size > 1 ? 's' : ''} to <strong>Confident Positions</strong>?
                </>
              )}
            </p>
            {selectedPositionsList.length > 0 && (
              <div style={{
                maxHeight: '140px',
                overflowY: 'auto',
                background: '#f9fafb',
                padding: '8px 12px',
                borderRadius: '6px',
                border: '1px solid #e5e7eb',
                marginBottom: '16px',
                fontSize: '13px',
                color: '#374151'
              }}>
                <ul style={{ margin: 0, paddingLeft: '18px' }}>
                  {selectedPositionsList.slice(0, 8).map(p => (
                    <li key={p._id} style={{ margin: '4px 0' }}>
                      <strong>{p.jobOrderId}</strong>: {p.position} {p.client?.clientName ? `(${p.client.clientName})` : ''}
                    </li>
                  ))}
                  {selectedPositionsList.length > 8 && (
                    <li style={{ color: '#6b7280', fontStyle: 'italic' }}>
                      ...and {selectedPositionsList.length - 8} more
                    </li>
                  )}
                </ul>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                className="btn-cancel-select"
                disabled={isBulkUpdating}
                onClick={() => setShowBulkConfirmModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{
                  background: isEngagedMode ? '#0284c7' : '#059669',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
                disabled={isBulkUpdating}
                onClick={handleConfirmBulkMove}
              >
                {isBulkUpdating
                  ? 'Moving...'
                  : (isEngagedMode ? 'Move Back to Positions' : 'Move to Confident Positions')}
              </button>
            </div>
          </div>
        </div>
      )}

      {showDeleteModal && deleteTarget && (
        <DeleteDialog title="Delete position" busy={deleting} onConfirm={confirmDelete} onCancel={cancelDelete}>
          <strong>{deleteTarget.jobOrderId}: {deleteTarget.position}</strong> will be deleted for good. This cannot be undone.
        </DeleteDialog>
      )}

      {selectedPosition && (
        <PositionDetailModal
          position={allPositions.find(p => p._id === selectedPosition._id) || selectedPosition}
          initialTab={detailModalTab}
          onClose={handleCloseDetails}
          onUpdate={refreshList}
          tas={tas}
          clients={clients}
        />
      )}

      {salaryModalPosition && (
        <div className="modal-overlay" onClick={() => { setSalaryModalPosition(null); setTempSalaryModalData(null); }}>
          <div className="modal modal-md salary-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Salary Package — {salaryModalPosition.jobOrderId}</h2>
              <button className="modal-close-btn" onClick={() => { setSalaryModalPosition(null); setTempSalaryModalData(null); }}>
                <CloseIcon />
              </button>
            </div>
            <div className="modal-body">
              <p className="salary-modal-subtitle">{salaryModalPosition.position} ({salaryModalPosition.client?.clientName || '—'})</p>
              <SalaryPackagePicker
                value={
                  editingId === salaryModalPosition._id
                    ? (editForm.salary !== undefined ? editForm.salary : salaryModalPosition.salary)
                    : (tempSalaryModalData?.salary !== undefined ? tempSalaryModalData.salary : salaryModalPosition.salary)
                }
                legacyText={
                  editingId === salaryModalPosition._id
                    ? (editForm.packageRange !== undefined ? editForm.packageRange : salaryModalPosition.packageRange)
                    : (tempSalaryModalData?.packageRange !== undefined ? tempSalaryModalData.packageRange : salaryModalPosition.packageRange)
                }
                onChange={(updatedSalary, formattedString) => {
                  if (editingId === salaryModalPosition._id) {
                    setEditForm(prev => ({
                      ...prev,
                      salary: updatedSalary,
                      packageRange: formattedString
                    }));
                  }
                  setTempSalaryModalData({
                    salary: updatedSalary,
                    packageRange: formattedString
                  });
                }}
              />
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setSalaryModalPosition(null);
                  setTempSalaryModalData(null);
                }}
              >
                {editingId === salaryModalPosition._id ? 'Done' : 'Cancel'}
              </button>
              {editingId !== salaryModalPosition._id && (
                <button
                  type="button"
                  className="btn-primary"
                  disabled={savingSalaryModal}
                  onClick={async () => {
                    if (tempSalaryModalData) {
                      setSavingSalaryModal(true);
                      try {
                        const payload = {
                          salary: tempSalaryModalData.salary || null,
                          packageRange: tempSalaryModalData.packageRange || ''
                        };
                        const res = await updatePosition(salaryModalPosition._id, payload);
                        setPositionsCache(prev =>
                          (prev || []).map(p => {
                            if (p._id !== salaryModalPosition._id) return p;
                            return { ...p, ...res.data };
                          })
                        );
                        invalidatePositionsCache();
                        setSalaryModalPosition(null);
                        setTempSalaryModalData(null);
                      } catch (err) {
                        alert(err.response?.data?.error || 'Failed to update salary');
                      } finally {
                        setSavingSalaryModal(false);
                      }
                    } else {
                      setSalaryModalPosition(null);
                    }
                  }}
                >
                  {savingSalaryModal ? 'Saving...' : 'Save Salary'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Positions;