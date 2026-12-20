import { useState, useCallback, useRef, useLayoutEffect, useMemo, useEffect } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronUp, ChevronDown, EyeOff, GripVertical } from 'lucide-react';
import { getPositions } from '../api/positions';
import { getActiveTAs, reorderTAs } from '../api/tas';
import { getWeeklyAllocationsBatch, updateWeeklyAllocationCell, updateWeeklyAllocationAddOns, setLeaveBulk } from '../api/weeklyAllocations';
import './TABoard.css';
import { useLiveRefresh } from '../hooks/useLiveRefresh';
import { formatSalary } from '../utils/salaryFormatter';
import PositionDetailModal from '../components/PositionDetailModal';
import RankingBoard from '../components/RankingBoard';
import { roleChipStyle } from '../utils/roleChip';
import { ProgressContext } from '../components/ProgressContext';
import Skeleton from '../components/Skeleton';
import TabPill from '../components/TabPill';
import { getPositionProgress } from '../api/planning';
import { offerUndo } from '../api/savedEvent';
import { positionText, searchList } from '../utils/search';
import LeaveWindow from '../components/LeaveWindow';
import MonthPicker from '../components/MonthPicker';
import FloatingPositions from '../components/FloatingPositions';

// ---- CONSTANTS ----
const CARD_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const ARCHIVE_STATUSES = ['Placed', 'Lost', 'Hold'];
const MAX_ADD_ONS_PER_DAY = 2;
const WORK_VIEWS = [
  { key: 'both', label: 'Both' },
  { key: 'main', label: '100% only' },
  { key: 'addOn', label: 'Add-ons only' },
];
const DAY_LABELS = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };


// ---- HELPERS ----

// ===== UTC DATE HELPERS =====
const DAY_OFFSETS = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 };

function getMondayOfWeek(date) {
  const d = new Date(date);
  const day = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + (day === 0 ? -6 : 1 - day));
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

function addDays(date, n) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + n);
  return d;
}

function toISODate(date) {
  return date.toISOString().split('T')[0];
}

function getDayUTCDate(weekStartISO, dayKey) {
  const offset = DAY_OFFSETS[dayKey] ?? 0;
  return addDays(new Date(weekStartISO), offset);
}

function isDateInSelectedMonth(dateObj, year, monthIndex) {
  return dateObj.getUTCFullYear() === year && dateObj.getUTCMonth() === monthIndex;
}

function formatUTCShortDate(dateObj) {
  return dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function getWeekDateRangeForMonth(weekStartISO, year, monthIndex) {
  const inMonthDates = [];
  for (const dayKey of CARD_DAYS) {
    const dt = getDayUTCDate(weekStartISO, dayKey);
    if (isDateInSelectedMonth(dt, year, monthIndex)) {
      inMonthDates.push(dt);
    }
  }
  if (inMonthDates.length === 0) return '';
  if (inMonthDates.length === 1) return formatUTCShortDate(inMonthDates[0]);
  return `${formatUTCShortDate(inMonthDates[0])} – ${formatUTCShortDate(inMonthDates[inMonthDates.length - 1])}`;
}

function getMonthWeeks(year, monthIndex) {
  const firstOfMonth = new Date(Date.UTC(year, monthIndex, 1));
  const lastOfMonth = new Date(Date.UTC(year, monthIndex + 1, 0));
  let cursor = getMondayOfWeek(firstOfMonth);
  const weeks = [];
  while (cursor <= lastOfMonth) {
    const weekEnd = addDays(cursor, 6);
    const weekStartISO = toISODate(cursor);
    weeks.push({
      weekStart: weekStartISO,
      weekEnd: toISODate(weekEnd),
      dateRangeLabel: getWeekDateRangeForMonth(weekStartISO, year, monthIndex)
    });
    cursor = addDays(cursor, 7);
  }
  return weeks;
}

function buildMonthOptions() {
  const now = new Date();
  const options = [];
  for (let i = -12; i <= 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    options.push({
      year: d.getFullYear(),
      monthIndex: d.getMonth(),
      label: d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) + (i === 0 ? ' · Current' : ''),
    });
  }
  return options;
}

const MONTH_OPTIONS = buildMonthOptions();
const CURRENT_MONTH_IDX = 12;

const TABLE_CHOICES_KEY = 'taBoardTables';
const readTableChoices = () => {
  try { return JSON.parse(localStorage.getItem(TABLE_CHOICES_KEY)) || {}; } catch { return {}; }
};

const TODAY = new Date();
const TODAY_ISO = toISODate(TODAY);

// ---- SUB-COMPONENTS ----

function LeafCorner() {
  return (
    <svg viewBox="0 0 100 100" className="tb-stat-corner tb-stat-corner--leaf" fill="currentColor">
      <path d="M10 10c15 5 25 15 28 30-15-3-25-13-30-28-1-1 1-3 2-2z" />
      <path d="M14 55c20-2 35 8 42 25-20 2-35-8-42-25z" />
    </svg>
  );
}

function GoldCorner() {
  const squares = [];
  const size = 7;
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      if ((row + col) % 2 === 0) {
        squares.push(<rect key={`${row}-${col}`} x={col * size} y={row * size} width={size} height={size} />);
      }
    }
  }
  return (
    <svg viewBox="0 0 28 28" className="tb-stat-corner tb-stat-corner--gold" fill="currentColor">
      {squares}
    </svg>
  );
}

function StatCard({ label, value, accent, corner = 'leaf', onClick }) {
  const isClickable = typeof onClick === 'function';
  return (
    <div
      className={`tb-stat-card${accent ? ` tb-stat-card--${accent}` : ''} tb-stat-card--corner-${corner}${isClickable ? ' tb-stat-card--clickable' : ''}`}
      onClick={onClick}
      role={isClickable ? 'button' : undefined}
      tabIndex={isClickable ? 0 : undefined}
      onKeyDown={
        isClickable
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick(e);
              }
            }
          : undefined
      }
    >
      <div className="tb-stat-glow" />
      {corner === 'gold' ? <GoldCorner /> : <LeafCorner />}
      <span className="tb-stat-label">{label}</span>
      <span className="tb-stat-value">{value}</span>
    </div>
  );
}

function CheckIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M13.5 4.5L6 12L2.5 8.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// ---- Popover (portal) ----
function Popover({ anchorRef, isOpen, onClose, children, width = 420 }) {
  const [style, setStyle] = useState(null);
  const popoverRef = useRef(null);

  useLayoutEffect(() => {
    if (!isOpen || !anchorRef.current) return;

    const updatePosition = () => {
      if (!anchorRef.current) return;
      const rect = anchorRef.current.getBoundingClientRect();
      const margin = 12;
      const viewportW = window.innerWidth;
      const viewportH = window.innerHeight;

      // Responsive width: target 380-440px (default 420px), clamped so it never overflows the viewport
      const effectiveWidth = Math.min(width, Math.max(260, viewportW - margin * 2));

      let left = rect.left;
      const maxLeft = viewportW - effectiveWidth - margin;
      if (left > maxLeft) left = maxLeft;
      if (left < margin) left = margin;

      const gap = 6;
      const spaceBelow = viewportH - rect.bottom - margin - gap;
      const spaceAbove = rect.top - margin - gap;
      const desiredMaxHeight = 380;
      const minComfortHeight = 220;

      let top;
      let maxHeight;

      if (spaceBelow >= minComfortHeight || spaceBelow >= spaceAbove) {
        top = rect.bottom + gap;
        maxHeight = Math.min(desiredMaxHeight, Math.max(180, viewportH - top - margin));
      } else {
        maxHeight = Math.min(desiredMaxHeight, Math.max(180, spaceAbove));
        top = Math.max(margin, rect.top - maxHeight - gap);
      }

      setStyle({
        position: 'fixed',
        left,
        top,
        transformOrigin: `${rect.left + rect.width / 2 - left}px ${top > rect.top ? '0%' : '100%'}`, // grows from the clicked cell
        width: effectiveWidth,
        maxWidth: `calc(100vw - ${margin * 2}px)`,
        minHeight: width >= 350 ? Math.min(220, maxHeight) : undefined,
        maxHeight,
      });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen, anchorRef, width]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e) => {
      if (popoverRef.current?.contains(e.target)) return;
      if (anchorRef.current?.contains(e.target)) return;
      onClose();
    };
    document.addEventListener('mousedown', handleClickOutside, true);
    return () => document.removeEventListener('mousedown', handleClickOutside, true);
  }, [isOpen, onClose, anchorRef]);

  if (!isOpen || !style) return null;

  return createPortal(
    <div className="cell-popover" style={style} ref={popoverRef} onClick={e => e.stopPropagation()}>
      {children}
    </div>,
    document.body
  );
}

// ---- PositionDetailModal is imported from ../components/PositionDetailModal ----

// ---- PackageTooltip (portal-based, hover + focus, auto-flip) ----
function PackageTooltip({ anchorRef, visible, position }) {
  const [style, setStyle] = useState(null);
  const [placement, setPlacement] = useState('top');
  const tooltipRef = useRef(null);

  useLayoutEffect(() => {
    if (!visible || !anchorRef.current) { setStyle(null); return; }
    const rect = anchorRef.current.getBoundingClientRect();
    const TOOLTIP_HEIGHT = 140; // allows for a title on two lines
    const ARROW_SIZE = 7;
    const GAP = 6;
    const spaceAbove = rect.top;
    const spaceBelow = window.innerHeight - rect.bottom;
    const placeAbove = spaceAbove >= TOOLTIP_HEIGHT + ARROW_SIZE + GAP || spaceAbove > spaceBelow;

    // Horizontal centering, clamped to viewport
    const centreX = rect.left + rect.width / 2;
    const TOOLTIP_W = 280;
    let left = centreX - TOOLTIP_W / 2;
    const MARGIN = 8;
    if (left < MARGIN) left = MARGIN;
    if (left + TOOLTIP_W > window.innerWidth - MARGIN) left = window.innerWidth - TOOLTIP_W - MARGIN;

    // Arrow offset relative to tooltip
    const arrowLeft = Math.max(12, Math.min(centreX - left - 6, TOOLTIP_W - 24));

    setPlacement(placeAbove ? 'top' : 'bottom');
    setStyle({
      position: 'fixed',
      left,
      width: TOOLTIP_W,
      '--pkg-arrow-left': `${arrowLeft}px`,
      ...(placeAbove
        ? { top: rect.top - GAP - ARROW_SIZE }      // CSS translateY(-100%) lifts it above
        : { top: rect.bottom + GAP + ARROW_SIZE }),
    });
  }, [visible, anchorRef]);

  if (!visible || !style) return null;

  const formatted = formatSalary(position.salary, position.packageRange);
  const pkg = formatted?.trim();

  return createPortal(
    <div
      ref={tooltipRef}
      className={`pkg-tooltip pkg-tooltip--${placement}`}
      style={style}
      role="tooltip"
    >
      <div className="pkg-tooltip-top">
        <span className="pkg-tooltip-client">{position.client?.clientName || '—'}</span>
        {position.pLevel && <span className={`pkg-tooltip-level pkg-tooltip-level--${position.pLevel}`}>{position.pLevel}</span>}
      </div>
      <div className="pkg-tooltip-title">{position.position || '—'}</div>
      <div className={`pkg-tooltip-package${pkg ? '' : ' pkg-tooltip-package--none'}`}>{pkg || 'No package added yet'}</div>
    </div>,
    document.body
  );
}

// ---- AddOnChip: slim red-bordered chip for light extra sourcing on a position ----
function AddOnChip({ position, moreCount = 0, onClick, isCellOpen }) {
  const chipRef = useRef(null);
  const timerRef = useRef(null);
  const [tooltipVisible, setTooltipVisible] = useState(false);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const showTooltip = () => {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setTooltipVisible(true), 220);
  };
  const hideTooltip = () => {
    clearTimeout(timerRef.current);
    setTooltipVisible(false);
  };

  const name = `${position.client?.clientName || '—'} — ${position.position}`;

  return (
    <>
      <button
        ref={chipRef}
        type="button"
        data-position-id={position._id}
        className="addon-chip"
        onClick={onClick}
        onMouseEnter={showTooltip}
        onMouseLeave={hideTooltip}
        onFocus={showTooltip}
        onBlur={hideTooltip}
        aria-label={`Add-on: ${name}${moreCount > 0 ? `, and ${moreCount} more` : ''}`}
      >
        <span className="addon-chip-text">+ {name}</span>
        {moreCount > 0 && <span className="addon-chip-more">+{moreCount} more</span>}
      </button>
      <PackageTooltip
        anchorRef={chipRef}
        visible={tooltipVisible && !isCellOpen}
        position={position}
      />
    </>
  );
}

// Slides a position into its slot, with a short green glow to show where it landed
function slideIntoSlot(el) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  el.animate(
    [
      { opacity: 0, transform: 'translateY(-16px) scale(0.96)' },
      { opacity: 1, transform: 'none' },
    ],
    { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' }
  );
  el.animate(
    [
      { boxShadow: '0 0 0 3px rgba(47, 138, 90, 0.5)' },
      { boxShadow: '0 0 0 3px rgba(47, 138, 90, 0)' },
    ],
    { duration: 700, easing: 'ease-out' }
  );
}

// A TA's board only takes positions that have this TA in Positions, as the main or a helping TA
const isUnderTA = (position, taId) =>
  [position.assignee, ...(position.parallelAssignees || [])].some(ta => String(ta?._id || ta) === String(taId));

// ---- GridCell (with hover state + leave/holiday + dual position slot + calendar date support) ----
function GridCell({ ta, dayCell, positions, isOpen, onToggle, onSelect, onSetLeave, dateShort, inMonth = true, workView = 'both', recentPositionIds = [] }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [activeSlot, setActiveSlot] = useState(1);
  const [tooltip1Visible, setTooltip1Visible] = useState(false);
  const [tooltip2Visible, setTooltip2Visible] = useState(false);
  const triggerRef = useRef(null);
  const half1Ref = useRef(null);
  const half2Ref = useRef(null);
  const tooltip1TimerRef = useRef(null);
  const tooltip2TimerRef = useRef(null);
  const justPickedRef = useRef(null); // position chosen here a moment ago, not on screen yet

  const pickPosition = (positionId, slot, action) => {
    justPickedRef.current = action === 'add' ? positionId : null;
    onSelect(positionId, slot, action);
  };

  // Only a position picked in this cell moves; loading or changing month does not
  useLayoutEffect(() => {
    const pickedId = justPickedRef.current;
    if (!pickedId) return;
    justPickedRef.current = null;
    const pills = triggerRef.current?.querySelectorAll('[data-position-id]') || [];
    const pill = [...pills].find(el => el.dataset.positionId === pickedId);
    if (pill) slideIntoSlot(pill);
  }, [dayCell]);

  const position = inMonth ? (dayCell?.position || null) : null;
  const position2 = inMonth ? (dayCell?.position2 || null) : null;
  const addOns = inMonth ? (dayCell?.addOns || []) : [];
  const leave = inMonth && dayCell?.leave?.type ? dayCell.leave : null;

  const isAddOnTab = activeSlot === 'addOn';
  const showMain = workView !== 'addOn';
  const visibleAddOns = workView === 'main' ? [] : addOns;

  const openOnSlot = (slot) => {
    setActiveSlot(slot);
    onToggle();
  };

  // Reset activeSlot & search when popover closes or when position 1 becomes empty
  useEffect(() => {
    if (!isOpen) {
      setActiveSlot(1);
      setSearchTerm('');
    } else {
      if (!position) {
        setActiveSlot(slot => (slot === 2 ? 1 : slot));
      }
    }
  }, [isOpen, position]);

  const showTooltip1 = useCallback(() => {
    clearTimeout(tooltip1TimerRef.current);
    tooltip1TimerRef.current = setTimeout(() => setTooltip1Visible(true), 220);
  }, []);

  const hideTooltip1 = useCallback(() => {
    clearTimeout(tooltip1TimerRef.current);
    setTooltip1Visible(false);
  }, []);

  const showTooltip2 = useCallback(() => {
    clearTimeout(tooltip2TimerRef.current);
    tooltip2TimerRef.current = setTimeout(() => setTooltip2Visible(true), 220);
  }, []);

  const hideTooltip2 = useCallback(() => {
    clearTimeout(tooltip2TimerRef.current);
    setTooltip2Visible(false);
  }, []);

  // Clean up timers on unmount
  useEffect(() => () => {
    clearTimeout(tooltip1TimerRef.current);
    clearTimeout(tooltip2TimerRef.current);
  }, []);

  const currentSlotPos = activeSlot === 1 ? position : position2;
  const addOnIds = addOns.map(p => p._id);
  const noneSelected = isAddOnTab ? addOnIds.length === 0 : !currentSlotPos;
  const addOnLimitReached = addOnIds.length >= MAX_ADD_ONS_PER_DAY;

  // A position can only be used once per day, so hide the ones used in the other tabs
  const usedElsewhereKey = [
    activeSlot !== 1 && position?._id,
    activeSlot !== 2 && position2?._id,
    ...(isAddOnTab ? [] : addOnIds),
  ].filter(Boolean).join(',');

  const selectedKey = [
    !isAddOnTab && currentSlotPos?._id,
    ...(isAddOnTab ? addOnIds : []),
  ].filter(Boolean).join(',');

  // Archived positions and other TAs' positions are hidden, unless already set on this day (so they can still be seen and removed)
  const availablePositions = useMemo(() => {
    if (!isOpen) return [];
    const used = new Set(usedElsewhereKey.split(','));
    const selected = new Set(selectedKey.split(','));
    return positions.filter(p =>
      !used.has(p._id) && (selected.has(p._id) || (!ARCHIVE_STATUSES.includes(p.status) && isUnderTA(p, ta._id)))
    );
  }, [isOpen, positions, ta._id, usedElsewhereKey, selectedKey]);

  const sorted = useMemo(() => {
    if (!isOpen) return [];
    const filtered = searchList(availablePositions, searchTerm, positionText).items;
    return filtered.slice().sort((a, b) => {
      const clientA = (a.client?.clientName || '').toLowerCase();
      const clientB = (b.client?.clientName || '').toLowerCase();
      if (clientA !== clientB) return clientA.localeCompare(clientB);
      return (a.position || '').localeCompare(b.position || '');
    });
  }, [isOpen, searchTerm, availablePositions]);

  // Add-on tab lists positions this TA recently worked on at 100% first
  const recentOptions = isAddOnTab
    ? recentPositionIds.map(id => sorted.find(p => p._id === id)).filter(Boolean)
    : [];
  const otherOptions = recentOptions.length > 0
    ? sorted.filter(p => !recentPositionIds.includes(p._id))
    : sorted;

  const renderOption = (p) => {
    const selected = isAddOnTab ? addOnIds.includes(p._id) : currentSlotPos?._id === p._id;
    return (
      <button
        type="button"
        className={`cell-popover-option cpo-row${selected ? ' cell-popover-option--selected' : ''}`}
        title={`${p.client?.clientName || ''} ${p.position}`}
        key={p._id}
        disabled={isAddOnTab && addOnLimitReached && !selected}
        onClick={() => pickPosition(p._id, activeSlot, isAddOnTab && selected ? 'remove' : 'add')}
      >
        <span className={`cpo-level cpo-level--${p.pLevel}`}>{p.pLevel}</span>
        <span className="cpo-line"><b>{p.client?.clientName || '—'}</b> {p.position}</span>
        {selected && <span className="cpo-check"><CheckIcon /></span>}
      </button>
    );
  };

  // Out-of-month boundary cell: render muted non-editable cell so adjacent month assignments never bleed across months
  if (!inMonth) {
    return (
      <div className="grid-cell-wrap grid-cell-wrap--out-of-month" title={`${dateShort} (outside selected month)`}>
        <span className="grid-cell-date-badge grid-cell-date-badge--muted">{dateShort}</span>
      </div>
    );
  }

  // ---- On leave / holiday: show badge, no assignment allowed ----
  if (leave) {
    return (
      <div className="grid-cell-wrap">
        <span className="grid-cell-date-badge">{dateShort}</span>
        <button
          ref={triggerRef}
          className={`grid-pill grid-pill-leave grid-pill-leave--${leave.type}`}
          onClick={onToggle}
        >
          {leave.type === 'holiday' ? 'Holiday' : 'Leave'}
        </button>
        {isOpen && (
          <Popover anchorRef={triggerRef} isOpen={isOpen} onClose={onToggle} width={200}>
            <p className="popover-heading">{leave.type === 'holiday' ? 'Holiday' : 'On leave'} · {dateShort}</p>
            <button
              className="cell-popover-option cell-popover-option--simple cell-popover-danger"
              onClick={() => { onSetLeave(null); onToggle(); }}
            >
              <span className="cpo-text">Clear {leave.type === 'holiday' ? 'holiday' : 'leave'}</span>
            </button>
          </Popover>
        )}
      </div>
    );
  }

  return (
    <div className="grid-cell-wrap">
      <span className="grid-cell-date-badge">{dateShort}</span>
      <div className="grid-cell-stack" ref={triggerRef}>
        {showMain && position && position2 ? (
          <div className="grid-pill-split">
            <button
              ref={half1Ref}
              data-position-id={position._id}
              className="grid-pill"
              style={roleChipStyle(position.position)}
              onClick={onToggle}
              onMouseEnter={showTooltip1}
              onMouseLeave={hideTooltip1}
              onFocus={showTooltip1}
              onBlur={hideTooltip1}
            >
              {position.client?.clientName || '—'} — {position.position}
            </button>
            <PackageTooltip
              anchorRef={half1Ref}
              visible={tooltip1Visible && !isOpen}
              position={position}
            />
            <button
              ref={half2Ref}
              data-position-id={position2._id}
              className="grid-pill"
              style={roleChipStyle(position2.position)}
              onClick={onToggle}
              onMouseEnter={showTooltip2}
              onMouseLeave={hideTooltip2}
              onFocus={showTooltip2}
              onBlur={hideTooltip2}
            >
              {position2.client?.clientName || '—'} — {position2.position}
            </button>
            <PackageTooltip
              anchorRef={half2Ref}
              visible={tooltip2Visible && !isOpen}
              position={position2}
            />
          </div>
        ) : showMain && position ? (
          <>
            <button
              ref={half1Ref}
              data-position-id={position._id}
              className="grid-pill"
              style={roleChipStyle(position.position)}
              onClick={onToggle}
              onMouseEnter={showTooltip1}
              onMouseLeave={hideTooltip1}
              onFocus={showTooltip1}
              onBlur={hideTooltip1}
              aria-describedby="pkg-tooltip"
            >
              {position.client?.clientName || '—'} — {position.position}
            </button>
            <PackageTooltip
              anchorRef={half1Ref}
              visible={tooltip1Visible && !isOpen}
              position={position}
            />
          </>
        ) : visibleAddOns.length === 0 ? (
          <button
            className="grid-pill grid-pill-empty"
            onClick={() => openOnSlot(workView === 'addOn' ? 'addOn' : 1)}
          >
            + Assign
          </button>
        ) : null}
        {visibleAddOns.length > 0 && (
          workView === 'addOn' ? visibleAddOns : visibleAddOns.slice(0, 1)
        ).map(p => (
          <AddOnChip
            key={p._id}
            position={p}
            moreCount={workView === 'addOn' ? 0 : visibleAddOns.length - 1}
            onClick={() => openOnSlot('addOn')}
            isCellOpen={isOpen}
          />
        ))}
      </div>
      {isOpen && (
        <Popover anchorRef={triggerRef} isOpen={isOpen} onClose={onToggle}>
          <div className="popover-sticky-top">
            <div className="slot-tabs">
              <button
                type="button"
                className={`slot-tab${activeSlot === 1 ? ' slot-tab--active' : ''}`}
                onClick={() => setActiveSlot(1)}
              >
                Position 1
              </button>
              <button
                type="button"
                className={`slot-tab${activeSlot === 2 ? ' slot-tab--active' : ''}`}
                onClick={() => setActiveSlot(2)}
                disabled={!position}
              >
                Position 2
              </button>
              <button
                type="button"
                className={`slot-tab slot-tab--addon${isAddOnTab ? ' slot-tab--active' : ''}`}
                onClick={() => setActiveSlot('addOn')}
              >
                Add-on{addOns.length > 0 ? ` (${addOns.length})` : ''}
              </button>
            </div>
            <div className="popover-search">
              <input
                type="text"
                placeholder="Search by Job ID, client, or position..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                onClick={e => e.stopPropagation()}
              />
            </div>
          </div>
          <div className="popover-scroll-list">
            {isAddOnTab && addOnLimitReached && (
              <div className="popover-hint">Up to {MAX_ADD_ONS_PER_DAY} add-ons per day. Click a selected one to remove it.</div>
            )}
            <button
              type="button"
              className={`cell-popover-option cpo-row cell-popover-option--none${noneSelected ? ' cell-popover-option--selected' : ''}`}
              onClick={() => onSelect(null, activeSlot, 'clear')}
            >
              <span className="cpo-line cpo-text--muted">None</span>
              {noneSelected && <span className="cpo-check"><CheckIcon /></span>}
            </button>
            {recentOptions.length > 0 && (
              <>
                <div className="popover-group-label">Recently worked on at 100%</div>
                {recentOptions.map(renderOption)}
              </>
            )}
            {recentOptions.length > 0 && otherOptions.length > 0 && <div className="popover-group-label">Other positions</div>}
            {otherOptions.map(renderOption)}
            {sorted.length === 0 && (
              <div className="popover-empty">{searchTerm ? `No match under ${ta.name}` : `Nothing more under ${ta.name}`}</div>
            )}
            <div className="popover-hint">Only positions under {ta.name}. For another one, add {ta.name} to it in Positions first.</div>
            <div className="popover-divider" />
            <button type="button" className="cell-popover-option cell-popover-option--simple" onClick={() => onSetLeave('leave')}>
              <span className="cpo-text">Mark as Leave</span>
            </button>
            <button type="button" className="cell-popover-option cell-popover-option--simple" onClick={() => onSetLeave('holiday')}>
              <span className="cpo-text">Mark as Holiday</span>
            </button>
          </div>
        </Popover>
      )}
    </div>
  );
}

// ---- TACard (passes weekStart, dayCell, onSetLeave, selectedMonth) ----
function TACard({
  ta,
  displayWeeks,
  selectedMonth,
  activeColumnIndex,
  getCell,
  positions,
  openCellKey,
  onCellToggle,
  onSelectCell,
  onSetCellLeave,
  workView,
  onWorkViewChange,
  workloadCount,
  onHide,
  onMoveUp,
  onMoveDown,
  isFirst,
  isLast,
  isReorderPending,
  isDragging,
  isDropTarget,
  dropPosition,
  onDragStart,
  onDragOver,
  onDragEnter,
  onDragLeave,
  onDrop,
  onDragEnd,
  onTouchStart,
  cardRef
}) {
  const initials = ta.name?.[0]?.toUpperCase() || '?';

  // 100% positions this TA had on or before a date in the loaded month, most recent first
  const getRecentPositionIds = (beforeDate) => {
    const ids = new Set();
    [...displayWeeks].reverse().forEach(w => {
      [...CARD_DAYS].reverse().forEach(d => {
        if (getDayUTCDate(w.weekStart, d) > beforeDate) return;
        const cell = getCell(ta._id, w.weekStart, d);
        if (cell?.position?._id) ids.add(cell.position._id);
        if (cell?.position2?._id) ids.add(cell.position2._id);
      });
    });
    return [...ids];
  };

  const cardClassName = [
    'ta-card',
    isDragging ? 'ta-card--dragging' : '',
    isDropTarget && dropPosition === 'before' ? 'ta-card--drop-before' : '',
    isDropTarget && dropPosition === 'after' ? 'ta-card--drop-after' : '',
  ].filter(Boolean).join(' ');

  return (
    <section
      ref={cardRef}
      className={cardClassName}
      data-ta-id={String(ta._id)}
      onDragOver={onDragOver}
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <header className="ta-card-header">
        <div
          className={`ta-drag-handle ${isReorderPending ? 'ta-drag-handle--disabled' : ''}`}
          draggable={!isReorderPending}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onTouchStart={onTouchStart}
          title={isReorderPending ? 'Reordering in progress...' : `Drag to reorder ${ta.name}'s board`}
          aria-label={`Drag to reorder ${ta.name}'s board`}
          tabIndex={isReorderPending ? -1 : 0}
          role="button"
        >
          <GripVertical size={16} />
        </div>
        <div className="ta-card-reorder-actions" aria-label={`Reorder ${ta.name}'s board`}>
          <button
            type="button"
            className="ta-reorder-btn"
            onClick={onMoveUp}
            disabled={isFirst || isReorderPending}
            title={isFirst ? 'Already at the top' : `Move ${ta.name} up`}
            aria-label={`Move ${ta.name} up`}
          >
            <ChevronUp size={15} />
          </button>
          <button
            type="button"
            className="ta-reorder-btn"
            onClick={onMoveDown}
            disabled={isLast || isReorderPending}
            title={isLast ? 'Already at the bottom' : `Move ${ta.name} down`}
            aria-label={`Move ${ta.name} down`}
          >
            <ChevronDown size={15} />
          </button>
        </div>
        <div className="ta-avatar">{initials}</div>
        <p className="ta-name">{ta.name}</p>
        <div className="work-view-switch" role="group" aria-label="Work shown on all boards">
          {WORK_VIEWS.map(v => (
            <button
              key={v.key}
              type="button"
              className={`work-view-btn${workView === v.key ? ' work-view-btn--active' : ''}`}
              aria-pressed={workView === v.key}
              onClick={e => onWorkViewChange(v.key, e.currentTarget)}
            >
              {v.label}
            </button>
          ))}
        </div>
        <span className="ta-workload-badge" title="Currently assigned open positions">
          {workloadCount} active
        </span>
        <button type="button" className="icon-btn ta-hide" title="Hide this table for this month" aria-label={`Hide the table of ${ta.name}`} onClick={onHide}><EyeOff size={17} /></button>
      </header>
      <div className="ta-grid-scroll">
        <div className="ta-grid" style={{ gridTemplateColumns: `62px repeat(${displayWeeks.length}, minmax(165px, 1fr))` }}>
          <div className="ta-grid-row ta-grid-header-row" style={{ gridTemplateColumns: `62px repeat(${displayWeeks.length}, minmax(165px, 1fr))` }}>
            <div className="ta-day-col" />
            {displayWeeks.map((w, idx) => (
              <div key={w.weekStart} className={`ta-week-label${idx === activeColumnIndex ? ' ta-week-label--active' : ''}`}>
                <span className="ta-week-title">{`WEEK ${idx + 1}`}{idx === activeColumnIndex ? ' · NOW' : ''}</span>
                {w.dateRangeLabel && (
                  <span className="ta-week-dates">{w.dateRangeLabel}</span>
                )}
              </div>
            ))}
          </div>

          {CARD_DAYS.map(day => (
            <div
              className={`ta-grid-row${day === 'sat' || day === 'sun' ? ' ta-grid-row--weekend' : ''}`}
              key={day}
              style={{ gridTemplateColumns: `62px repeat(${displayWeeks.length}, minmax(165px, 1fr))` }}
            >
              <div className="ta-day-col">{DAY_LABELS[day].toUpperCase()}</div>
              {displayWeeks.map((w, idx) => {
                const cellDate = getDayUTCDate(w.weekStart, day);
                const inMonth = selectedMonth
                  ? isDateInSelectedMonth(cellDate, selectedMonth.year, selectedMonth.monthIndex)
                  : true;
                const dateShort = formatUTCShortDate(cellDate);
                const dayCell = inMonth ? getCell(ta._id, w.weekStart, day) : null;
                const isCurrentWeek = idx === activeColumnIndex && inMonth;
                const cellKey = `${String(ta._id)}|${w.weekStart}|${day}`;

                return (
                  <div
                    key={cellKey}
                    className={`ta-grid-cell ${isCurrentWeek ? 'ta-grid-cell--active' : ''} ${!inMonth ? 'ta-grid-cell--out-of-month' : ''}`}
                    data-drop-day={inMonth && !dayCell?.leave?.type ? cellKey : undefined}
                  >
                    <GridCell
                      ta={ta}
                      dayCell={dayCell}
                      positions={positions}
                      isOpen={inMonth && openCellKey === cellKey}
                      onToggle={() => {
                        if (inMonth) onCellToggle(cellKey);
                      }}
                      onSelect={(newId, slot, addOnAction) => onSelectCell(ta._id, w.weekStart, day, newId, slot, addOnAction)}
                      workView={workView}
                      recentPositionIds={openCellKey === cellKey ? getRecentPositionIds(cellDate) : undefined}
                      onSetLeave={(leaveType) => onSetCellLeave(ta._id, w.weekStart, day, leaveType)}
                      weekStart={w.weekStart}
                      taId={ta._id}
                      day={day}
                      dateShort={dateShort}
                      inMonth={inMonth}
                    />
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}


// ---- MAIN TABoard COMPONENT ----
function TABoard() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  useLiveRefresh();

  const [activeView, setActiveView] = useState('grid');
  const [selectedMonthIdx, setSelectedMonthIdx] = useState(CURRENT_MONTH_IDX);
  const [openCellKey, setOpenCellKey] = useState(null);
  const [openPosition, setOpenPosition] = useState(null);
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [workView, setWorkView] = useState('both'); // shared by every TA card
  const [listOpen, setListOpen] = useState(() => sessionStorage.getItem('ta-board-list') === 'open');
  const showList = (open) => {
    setListOpen(open);
    sessionStorage.setItem('ta-board-list', open ? 'open' : '');
  };

  const selectedMonth = MONTH_OPTIONS[selectedMonthIdx];
  const displayWeeks = getMonthWeeks(selectedMonth.year, selectedMonth.monthIndex);
  const activeColumnIndex = displayWeeks.findIndex(w => TODAY_ISO >= w.weekStart && TODAY_ISO <= w.weekEnd);
  const isActiveVisible = activeColumnIndex !== -1;

  // ---- Queries ----
  const {
    data: positions = [],
    isLoading: positionsLoading,
    error: positionsError,
  } = useQuery({
    queryKey: ['positions'],
    queryFn: () => getPositions().then(res => res.data),
    staleTime: 5 * 60 * 1000,
    refetchOnMount: 'always', // live updates are missed while on other pages
  });

  const {
    data: tas = [],
    isLoading: tasLoading,
    error: tasError,
  } = useQuery({
    queryKey: ['activeTAs'],
    queryFn: () => getActiveTAs().then(res => res.data),
    staleTime: 2 * 60 * 1000,
  });

  const { data: progressList = [] } = useQuery({
    queryKey: ['positions', 'progress'],
    queryFn: getPositionProgress,
    refetchOnMount: 'always',
  });
  const progress = useMemo(() => new Map(progressList.map(p => [p.position, p])), [progressList]);

  const batchStart = displayWeeks.length > 0 ? displayWeeks[0].weekStart : null;
  const batchEnd = displayWeeks.length > 0 ? displayWeeks[displayWeeks.length - 1].weekEnd : null;

  const {
    data: batchGrids = [],
    isLoading: gridLoading,
    error: gridError,
  } = useQuery({
    queryKey: ['weeklyAllocations', selectedMonthIdx, batchStart, batchEnd],
    queryFn: () => getWeeklyAllocationsBatch(batchStart, batchEnd, Date.now()).then(res => res.data),
    enabled: !!positions.length && !!tas.length && displayWeeks.length > 0,
    staleTime: 2 * 60 * 1000,
  });

  const gridsByWeek = useMemo(() => {
    const map = {};
    batchGrids.forEach(({ weekStart, grid }) => {
      map[weekStart] = grid;
    });
    return map;
  }, [batchGrids]);

  // ---- Mutations ----
  const updateCellMutation = useMutation({
    mutationFn: ({ taId, weekStart, day, positionId, slot, leaveType, addOnAction, undo }) =>
      slot === 'addOn'
        ? updateWeeklyAllocationAddOns(taId, weekStart, { day, positionId, addOnAction, undo })
        : updateWeeklyAllocationCell(taId, weekStart, { day, positionId, slot, leaveType, undo }),
    onSuccess: () => {
      queryClient.invalidateQueries(['weeklyAllocations', selectedMonthIdx]);
    },
  });

  const leaveBulkMutation = useMutation({
    mutationFn: ({ taIds, startDate, endDate, leaveType }) =>
      setLeaveBulk(taIds, startDate, endDate, leaveType),
    onSuccess: () => {
      queryClient.invalidateQueries(['weeklyAllocations']);
      setLeaveModalOpen(false);
    },
  });

  // ---- Derived data ----
  const byId = useMemo(() => Object.fromEntries(positions.map(p => [p._id, p])), [positions]);

  // workloadByTA: count primary + parallel open positions
  const workloadByTA = useMemo(() => {
    const acc = {};
    tas.forEach(ta => {
      const primary = positions.filter(
        p => p.assignee?._id === ta._id && !ARCHIVE_STATUSES.includes(p.status)
      ).length;
      const parallel = positions.filter(
        p =>
          p.parallelAssignees?.some(pa => pa._id === ta._id) &&
          !ARCHIVE_STATUSES.includes(p.status)
      ).length;
      acc[ta._id] = primary + parallel;
    });
    return acc;
  }, [tas, positions]);

  const getCell = useCallback(
    (taId, weekStart, day) => {
      const weekGrid = gridsByWeek[weekStart];
      if (!weekGrid) return null;
      const row = weekGrid.find(r => String(r.ta._id) === String(taId));
      return row?.days?.[day] || null;
    },
    [gridsByWeek]
  );

  // ---- Handlers ----
  // Puts one day back as it was. The server saves one slot at a time, so this can take a few steps.
  const offerCellUndo = (text, taId, weekStart, day, steps) => offerUndo(text, async () => {
    try {
      for (const step of steps) await updateCellMutation.mutateAsync({ taId, weekStart, day, undo: true, ...step });
    } finally {
      queryClient.invalidateQueries({ queryKey: ['weeklyAllocations'] });
    }
  });

  const handleCellSelect = async (taId, weekStart, day, newPositionId, slot = 1, addOnAction) => {
    const newPosObj = newPositionId ? byId[newPositionId] : null;
    const before = getCell(taId, weekStart, day) || {};

    // Drop any in-flight refetch so its older data cannot overwrite this edit
    queryClient.cancelQueries({ queryKey: ['weeklyAllocations', selectedMonthIdx] });

    // Optimistic update – use matching query key for instant UI update
    queryClient.setQueriesData({ queryKey: ['weeklyAllocations', selectedMonthIdx] }, old => {
      if (!old) return old;
      return old.map(week => {
        if (week.weekStart !== weekStart) return week;
        const updatedGrid = week.grid.map(row => {
          if (String(row.ta._id) !== String(taId)) return row;
          const currentDayCell = row.days?.[day] || {};
          let nextPosition = currentDayCell.position || null;
          let nextPosition2 = currentDayCell.position2 || null;
          let nextAddOns = currentDayCell.addOns || [];

          if (slot === 'addOn') {
            if (addOnAction === 'clear') nextAddOns = [];
            else if (addOnAction === 'remove') nextAddOns = nextAddOns.filter(p => p._id !== newPositionId);
            else if (newPosObj) nextAddOns = [...nextAddOns, newPosObj];
          } else if (slot === 2) {
            nextPosition2 = newPosObj;
          } else {
            // slot 1
            if (!newPosObj && nextPosition2) {
              // promotion rule: clearing slot 1 promotes slot 2
              nextPosition = nextPosition2;
              nextPosition2 = null;
            } else {
              nextPosition = newPosObj;
            }
          }

          return {
            ...row,
            days: {
              ...row.days,
              [day]: {
                ...currentDayCell,
                position: nextPosition,
                position2: nextPosition2,
                addOns: nextAddOns,
              },
            },
          };
        });
        return { ...week, grid: updatedGrid };
      });
    });

    setOpenCellKey(null);
    try {
      await updateCellMutation.mutateAsync({
        taId,
        weekStart,
        day,
        positionId: newPositionId || null,
        slot,
        addOnAction: slot === 'addOn' ? addOnAction : undefined,
      });
      const addOnStep = (positionId, action) => ({ positionId, slot: 'addOn', addOnAction: action });
      const steps = {
        add: () => [addOnStep(newPositionId, 'remove')],
        remove: () => [addOnStep(newPositionId, 'add')],
        clear: () => (before.addOns || []).map(p => addOnStep(p._id, 'add')),
      };
      const slotStep = (number) => ({ positionId: (number === 2 ? before.position2 : before.position)?._id || null, slot: number });
      const undoSteps = slot === 'addOn'
        ? steps[addOnAction || 'add']()
        // Clearing position 1 moved position 2 up, so both go back
        : slot === 1 && before.position2 ? [slotStep(1), slotStep(2)] : [slotStep(slot)];
      const removed = slot === 'addOn' ? (addOnAction || 'add') !== 'add' : !newPositionId;
      if (undoSteps.length) offerCellUndo(removed ? 'Removed from the board' : 'Board saved', taId, weekStart, day, undoSteps);
    } catch (err) {
      queryClient.invalidateQueries(['weeklyAllocations']);
      alert(
        err.response?.data?.error ||
        (slot === 'addOn' && err.response?.status === 404
          ? 'Add-on not saved: the server needs to be restarted or updated first.'
          : 'Failed to update cell')
      );
    }
  };

  // A position dropped on a day takes the first free place: position 1, position 2, then add-on
  const handleDropPosition = ({ _id: positionId }, cellKey) => {
    const [taId, weekStart, day] = cellKey.split('|');
    const cell = getCell(taId, weekStart, day) || {};
    const addOns = cell.addOns || [];
    if (!byId[positionId] || [cell.position, cell.position2, ...addOns].some(p => p?._id === positionId)) return;
    if (!isUnderTA(byId[positionId], taId)) {
      const name = tas.find(ta => String(ta._id) === taId)?.name || 'this TA';
      alert(`${byId[positionId].position} is not under ${name}. Add ${name} to it in Positions first.`);
      return;
    }
    if (workView !== 'addOn' && !cell.position) handleCellSelect(taId, weekStart, day, positionId, 1);
    else if (workView !== 'addOn' && !cell.position2) handleCellSelect(taId, weekStart, day, positionId, 2);
    else if (addOns.length < MAX_ADD_ONS_PER_DAY) handleCellSelect(taId, weekStart, day, positionId, 'addOn', 'add');
    else alert('This day is full. Take something out first.');
  };

  const handleCellSetLeave = async (taId, weekStart, day, leaveType) => {
    const before = getCell(taId, weekStart, day) || {};
    // Optimistic update
    queryClient.setQueriesData({ queryKey: ['weeklyAllocations', selectedMonthIdx] }, old => {
      if (!old) return old;
      return old.map(week => {
        if (week.weekStart !== weekStart) return week;
        const updatedGrid = week.grid.map(row => {
          if (String(row.ta._id) !== String(taId)) return row;
          const currentDayCell = row.days?.[day] || {};
          return {
            ...row,
            days: {
              ...row.days,
              [day]: {
                ...currentDayCell,
                leave: leaveType ? { type: leaveType } : null,
                position: leaveType ? null : currentDayCell.position,
                position2: leaveType ? null : currentDayCell.position2,
                addOns: leaveType ? [] : currentDayCell.addOns,
              },
            },
          };
        });
        return { ...week, grid: updatedGrid };
      });
    });

    setOpenCellKey(null);
    try {
      await updateCellMutation.mutateAsync({ taId, weekStart, day, leaveType });
      if (leaveType) {
        // Marking leave empties the day, so Undo also puts its positions back
        const slots = [[before.position, 1], [before.position2, 2], ...(before.addOns || []).map(p => [p, 'addOn'])];
        offerCellUndo(leaveType === 'holiday' ? 'Marked as holiday' : 'Marked as leave', taId, weekStart, day, [
          { leaveType: before.leave?.type || null },
          ...slots.filter(([p]) => p).map(([p, slot]) => ({ positionId: p._id, slot, addOnAction: slot === 'addOn' ? 'add' : undefined })),
        ]);
      } else if (before.leave) {
        offerCellUndo('Leave removed', taId, weekStart, day, [{ leaveType: before.leave.type }]);
      }
    } catch (err) {
      queryClient.invalidateQueries(['weeklyAllocations']);
      alert(err.response?.data?.error || 'Failed to update leave');
    }
  };

  const handleSaveLeave = (payload) => {
    leaveBulkMutation.mutate(payload);
  };

  const refreshPositions = () => {
    queryClient.invalidateQueries(['positions']);
  };

  const reorderTAMutation = useMutation({
    mutationFn: (taIds) => reorderTAs(taIds),
    onSuccess: () => {
      queryClient.invalidateQueries(['weeklyAllocations']);
      queryClient.invalidateQueries(['tas']);
      queryClient.invalidateQueries(['activeTAs']);
    },
  });

  const taList = useMemo(() => {
    const source =
      displayWeeks.map(w => gridsByWeek[w.weekStart]).find(g => g && g.length > 0) || [];
    return source.map(row => row.ta);
  }, [displayWeeks, gridsByWeek]);

  // TAs without any work in this month, or hidden by hand, are only a name below the others. A month that has just
  // started is still empty, so there everyone with an open position stays.
  const monthKey = `${selectedMonth.year}-${String(selectedMonth.monthIndex + 1).padStart(2, '0')}`;
  const monthIsFilled = TODAY_ISO >= `${monthKey}-08`;
  // What the person chose by hand: { 'month|ta': 'shown' | 'hidden' }. It is remembered on this computer.
  const [tableChoices, setTableChoices] = useState(readTableChoices);
  const chooseTable = (ta, choice) => {
    const next = { ...tableChoices, [`${monthKey}|${ta._id}`]: choice };
    setTableChoices(next);
    try { localStorage.setItem(TABLE_CHOICES_KEY, JSON.stringify(next)); } catch { /* only not remembered */ }
  };
  const isWorking = (ta) => displayWeeks.some(w => CARD_DAYS.some(day => {
    if (!isDateInSelectedMonth(getDayUTCDate(w.weekStart, day), selectedMonth.year, selectedMonth.monthIndex)) return false;
    const cell = getCell(ta._id, w.weekStart, day);
    return Boolean(cell && (cell.position || cell.position2 || cell.addOns?.length));
  }));
  const isShown = (ta) => {
    const choice = tableChoices[`${monthKey}|${ta._id}`];
    if (choice) return choice === 'shown';
    return isWorking(ta) || (!monthIsFilled && workloadByTA[ta._id] > 0);
  };
  const shownTas = taList.filter(ta => isShown(ta) || openCellKey?.startsWith(`${ta._id}|`));
  const restingTas = taList.filter(ta => !shownTas.includes(ta));

  // Drag and drop state for reordering
  const [draggedTaId, setDraggedTaId] = useState(null);
  const [dropTargetId, setDropTargetId] = useState(null);
  const [dropPosition, setDropPosition] = useState(null); // 'before' | 'after'
  const cardRefs = useRef(new Map());
  const boardPageRef = useRef(null);
  const scrollAnimRef = useRef(null);
  const scrollSpeedRef = useRef(0);

  // Helper to find the scrollable container (<main> from Layout)
  const getScrollContainer = useCallback(() => {
    return boardPageRef.current?.closest('main') || document.querySelector('main') || window;
  }, []);

  const stopAutoScroll = useCallback(() => {
    scrollSpeedRef.current = 0;
    if (scrollAnimRef.current) {
      cancelAnimationFrame(scrollAnimRef.current);
      scrollAnimRef.current = null;
    }
  }, []);

  const startAutoScroll = useCallback(() => {
    if (scrollAnimRef.current) return;

    const step = () => {
      const speed = scrollSpeedRef.current;
      if (speed !== 0) {
        const container = getScrollContainer();
        if (container === window) {
          window.scrollBy({ top: speed, behavior: 'auto' });
        } else if (container && typeof container.scrollBy === 'function') {
          container.scrollBy({ top: speed, behavior: 'auto' });
        }
        scrollAnimRef.current = requestAnimationFrame(step);
      } else {
        scrollAnimRef.current = null;
      }
    };

    scrollAnimRef.current = requestAnimationFrame(step);
  }, [getScrollContainer]);

  // Switch the view on every board. Boards above can change height, so keep the clicked one in place.
  const handleWorkViewChange = (view, clickedEl) => {
    const topBefore = clickedEl.getBoundingClientRect().top;
    flushSync(() => {
      setOpenCellKey(null);
      setWorkView(view);
    });
    const shift = clickedEl.getBoundingClientRect().top - topBefore;
    if (shift !== 0) getScrollContainer().scrollBy({ top: shift, behavior: 'instant' });
  };

  const updateAutoScrollSpeed = useCallback((clientY) => {
    const container = getScrollContainer();
    let top = 0;
    let bottom = window.innerHeight;

    if (container && container !== window && typeof container.getBoundingClientRect === 'function') {
      const rect = container.getBoundingClientRect();
      top = rect.top;
      bottom = rect.bottom;
    }

    const EDGE_THRESHOLD = 110; // Start scrolling within 110px of edge
    const MAX_SPEED = 22; // Maximum px per frame

    let speed = 0;

    if (clientY < top + EDGE_THRESHOLD) {
      // Near top edge: scroll up (negative speed)
      const distance = Math.max(0, clientY - top);
      const intensity = 1 - Math.min(1, distance / EDGE_THRESHOLD);
      speed = -Math.round(4 + intensity * (MAX_SPEED - 4));
    } else if (clientY > bottom - EDGE_THRESHOLD) {
      // Near bottom edge: scroll down (positive speed)
      const distance = Math.max(0, bottom - clientY);
      const intensity = 1 - Math.min(1, distance / EDGE_THRESHOLD);
      speed = Math.round(4 + intensity * (MAX_SPEED - 4));
    }

    scrollSpeedRef.current = speed;

    if (speed !== 0) {
      startAutoScroll();
    } else {
      stopAutoScroll();
    }
  }, [getScrollContainer, startAutoScroll, stopAutoScroll]);

  // Window-level dragover to ensure auto-scroll continues smoothly everywhere
  useEffect(() => {
    if (!draggedTaId) return;

    const handleWindowDragOver = (e) => {
      e.preventDefault();
      updateAutoScrollSpeed(e.clientY);
    };

    const handleWindowDragEnd = () => {
      stopAutoScroll();
      setDraggedTaId(null);
      setDropTargetId(null);
      setDropPosition(null);
    };

    window.addEventListener('dragover', handleWindowDragOver);
    window.addEventListener('dragend', handleWindowDragEnd);
    window.addEventListener('drop', handleWindowDragEnd);

    return () => {
      window.removeEventListener('dragover', handleWindowDragOver);
      window.removeEventListener('dragend', handleWindowDragEnd);
      window.removeEventListener('drop', handleWindowDragEnd);
      stopAutoScroll();
    };
  }, [draggedTaId, updateAutoScrollSpeed, stopAutoScroll]);

  const persistReorder = async (reorderedIds) => {
    // Optimistic cache update across all weeklyAllocations queries so UI shifts instantly
    queryClient.setQueriesData({ queryKey: ['weeklyAllocations'] }, (old) => {
      if (!Array.isArray(old)) return old;
      return old.map(week => {
        if (!Array.isArray(week.grid)) return week;
        const gridMap = new Map();
        week.grid.forEach(row => {
          if (row?.ta?._id) gridMap.set(String(row.ta._id), row);
        });
        const sortedGrid = [];
        reorderedIds.forEach(id => {
          if (gridMap.has(id)) {
            sortedGrid.push(gridMap.get(id));
            gridMap.delete(id);
          }
        });
        // Append any remaining rows safely
        gridMap.forEach(row => sortedGrid.push(row));
        return { ...week, grid: sortedGrid };
      });
    });

    try {
      await reorderTAMutation.mutateAsync(reorderedIds);
    } catch (err) {
      queryClient.invalidateQueries(['weeklyAllocations']);
      alert(err.response?.data?.error || 'Failed to update board order');
    }
  };

  const handleMoveTA = async (shownIndex, direction) => {
    const neighbour = shownTas[shownIndex + direction];
    if (!neighbour) return;
    const index = taList.indexOf(shownTas[shownIndex]);
    const targetIndex = taList.indexOf(neighbour);

    const reordered = [...taList];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);

    const reorderedIds = reordered.map(t => String(t._id));
    await persistReorder(reorderedIds);
  };

  const handleDragStart = (e, taId) => {
    if (reorderTAMutation.isPending) {
      e.preventDefault();
      return;
    }
    setDraggedTaId(String(taId));
    setDropTargetId(null);
    setDropPosition(null);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(taId));
  };

  const handleDragOver = (e, targetTaId) => {
    e.preventDefault();
    if (!draggedTaId || draggedTaId === String(targetTaId)) {
      e.dataTransfer.dropEffect = 'none';
      return;
    }
    e.dataTransfer.dropEffect = 'move';

    // Update auto-scroll speed based on pointer Y
    updateAutoScrollSpeed(e.clientY);

    const cardEl = cardRefs.current.get(String(targetTaId));
    if (cardEl) {
      const rect = cardEl.getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      const position = e.clientY < midY ? 'before' : 'after';
      if (dropTargetId !== String(targetTaId) || dropPosition !== position) {
        setDropTargetId(String(targetTaId));
        setDropPosition(position);
      }
    }
  };

  const handleDragLeave = (e, targetTaId) => {
    // Only reset if leaving the actual card element
    const cardEl = cardRefs.current.get(String(targetTaId));
    if (cardEl && !cardEl.contains(e.relatedTarget)) {
      if (dropTargetId === String(targetTaId)) {
        setDropTargetId(null);
        setDropPosition(null);
      }
    }
  };

  const executeReorder = async (fromId, targetId, position) => {
    if (!fromId || !targetId || String(fromId) === String(targetId)) return;

    const fromIndex = taList.findIndex(t => String(t._id) === String(fromId));
    const targetIdx = taList.findIndex(t => String(t._id) === String(targetId));

    if (fromIndex === -1 || targetIdx === -1) return;

    const reordered = [...taList];
    const [moved] = reordered.splice(fromIndex, 1);

    let toIndex = reordered.findIndex(t => String(t._id) === String(targetId));
    if (position === 'after') {
      toIndex += 1;
    }
    reordered.splice(toIndex, 0, moved);

    const reorderedIds = reordered.map(t => String(t._id));
    await persistReorder(reorderedIds);
  };

  const handleDrop = async (e, targetTaId) => {
    e.preventDefault();
    e.stopPropagation();
    stopAutoScroll();

    const fromId = draggedTaId;
    const targetId = targetTaId;
    const pos = dropPosition;

    setDraggedTaId(null);
    setDropTargetId(null);
    setDropPosition(null);

    if (!fromId || !targetId || String(fromId) === String(targetId)) {
      return;
    }

    await executeReorder(fromId, targetId, pos);
  };

  const handleDragEnd = () => {
    stopAutoScroll();
    setDraggedTaId(null);
    setDropTargetId(null);
    setDropPosition(null);
  };

  // Touch drag-and-drop state & handlers for touch devices
  const [touchDraggingTaId, setTouchDraggingTaId] = useState(null);
  const touchStateRef = useRef({ targetId: null, position: null });

  const handleTouchStart = (e, taId) => {
    if (reorderTAMutation.isPending) return;
    touchStateRef.current = { targetId: null, position: null };
    setTouchDraggingTaId(String(taId));
    setDraggedTaId(String(taId));
    setDropTargetId(null);
    setDropPosition(null);
  };

  useEffect(() => {
    if (!touchDraggingTaId) return;

    const handleWindowTouchMove = (e) => {
      const touch = e.touches[0];
      if (!touch) return;
      if (e.cancelable) e.preventDefault();

      updateAutoScrollSpeed(touch.clientY);

      let foundTargetId = null;
      let foundPosition = null;

      cardRefs.current.forEach((cardEl, id) => {
        if (cardEl) {
          const rect = cardEl.getBoundingClientRect();
          if (touch.clientY >= rect.top && touch.clientY <= rect.bottom) {
            foundTargetId = id;
            const midY = rect.top + rect.height / 2;
            foundPosition = touch.clientY < midY ? 'before' : 'after';
          }
        }
      });

      if (foundTargetId && foundTargetId !== touchDraggingTaId) {
        touchStateRef.current.targetId = foundTargetId;
        touchStateRef.current.position = foundPosition;
        setDropTargetId(foundTargetId);
        setDropPosition(foundPosition);
      } else {
        touchStateRef.current.targetId = null;
        touchStateRef.current.position = null;
        setDropTargetId(null);
        setDropPosition(null);
      }
    };

    const handleWindowTouchEnd = async () => {
      stopAutoScroll();
      const fromId = touchDraggingTaId;
      const targetId = touchStateRef.current.targetId;
      const pos = touchStateRef.current.position;

      setTouchDraggingTaId(null);
      setDraggedTaId(null);
      setDropTargetId(null);
      setDropPosition(null);

      if (fromId && targetId && fromId !== targetId) {
        await executeReorder(fromId, targetId, pos);
      }
    };

    window.addEventListener('touchmove', handleWindowTouchMove, { passive: false });
    window.addEventListener('touchend', handleWindowTouchEnd);
    window.addEventListener('touchcancel', handleWindowTouchEnd);

    return () => {
      window.removeEventListener('touchmove', handleWindowTouchMove);
      window.removeEventListener('touchend', handleWindowTouchEnd);
      window.removeEventListener('touchcancel', handleWindowTouchEnd);
      stopAutoScroll();
    };
  }, [touchDraggingTaId, updateAutoScrollSpeed, stopAutoScroll, taList]);

  // ---- Loading / error ----
  const loading = positionsLoading || tasLoading;
  const error = positionsError || tasError || gridError;

  if (loading) return <Skeleton page tiles={5} rows={10} />;
  if (error) return <div className="taboard-error">Error: {error.message}</div>;

  // ---- Stats ----
  const openPositions = positions.filter(p => !ARCHIVE_STATUSES.includes(p.status));
  const active = positions.filter(p => p.status === 'A&P').length;
  const yetToActivate = positions.filter(p => p.status === 'Yet to Activate').length;
  const fence = positions.filter(p => p.status === 'Fence').length;
  const reassign = openPositions.filter(p => p.flags?.reAssign?.label === 'Reassign').length;

  // ---- Render ----
  return (
    <ProgressContext.Provider value={progress}>
    <div
      ref={boardPageRef}
      className="taboard-page"
      onDragOver={(e) => {
        if (draggedTaId) {
          e.preventDefault();
          updateAutoScrollSpeed(e.clientY);
        }
      }}
    >
      <div className="taboard-header">
        <h1>TA Board</h1>
        <div className="board-views">
          <button
            className={activeView === 'grid' ? 'toggle-btn toggle-btn-active has-pill' : 'toggle-btn'}
            onClick={() => setActiveView('grid')}
          >
            {activeView === 'grid' && <TabPill group="board" />}
            Weekly grid
          </button>
          <button
            className={activeView === 'ranking' ? 'toggle-btn toggle-btn-active has-pill' : 'toggle-btn'}
            onClick={() => setActiveView('ranking')}
          >
            {activeView === 'ranking' && <TabPill group="board" />}
            Ranking
          </button>
        </div>
        <div className="taboard-controls">
          {activeView === 'grid' && (
            <MonthPicker
              months={MONTH_OPTIONS}
              value={selectedMonthIdx}
              current={CURRENT_MONTH_IDX}
              onChange={(index) => { setOpenCellKey(null); setSelectedMonthIdx(index); }}
            />
          )}
          <button id="show-positions" type="button" className="toggle-btn" aria-pressed={listOpen} onClick={() => showList(!listOpen)}>
            {listOpen ? 'Hide positions' : 'Show positions'}
          </button>
          <button className="toggle-btn" onClick={() => setLeaveModalOpen(true)}>
            Mark Leave / Holiday
          </button>
        </div>
      </div>

      {activeView === 'grid' && !isActiveVisible && (
        <div className="taboard-notice">
          Viewing <strong>{selectedMonth?.label?.replace(' · Current', '')}</strong> ({displayWeeks.length} calendar weeks). Only assignments scheduled on dates within {selectedMonth?.label?.replace(' · Current', '')} are shown here.
        </div>
      )}

      <div className="tb-stats-row">
        <StatCard
          label="Total Roles"
          value={openPositions.length}
          corner="gold"
          onClick={() => navigate('/positions-overview')}
        />
        <StatCard
          label="Active (A&P)"
          value={active}
          accent="green"
          corner="gold"
          onClick={() => navigate('/positions-overview?status=A%26P')}
        />
        <StatCard
          label="Yet to Activate"
          value={yetToActivate}
          corner="leaf"
          onClick={() => navigate('/positions-overview?status=Yet%20to%20Activate')}
        />
        <StatCard
          label="Fence"
          value={fence}
          accent="purple"
          corner="gold"
          onClick={() => navigate('/positions-overview?status=Fence')}
        />
        <StatCard
          label="Re-assign"
          value={reassign}
          accent="red"
          corner="leaf"
          onClick={() => navigate('/positions-overview?flag=reAssign')}
        />
      </div>

      <div className="taboard-body">
        {activeView === 'ranking' ? (
          <main className="board-main">
            <RankingBoard tas={taList.length > 0 ? taList : tas} positions={positions} onOpen={setOpenPosition} />
          </main>
        ) : (
          <main className="board-main">
            {gridLoading ? (
              <Skeleton rows={10} />
            ) : taList.length === 0 ? (
              <div className="grid-no-data">No active TAs found</div>
            ) : (
              <div className="weekly-grid-list">
                {shownTas.map((ta, index) => (
                  <TACard
                    key={String(ta._id)}
                    ta={ta}
                    displayWeeks={displayWeeks}
                    selectedMonth={selectedMonth}
                    activeColumnIndex={activeColumnIndex}
                    getCell={getCell}
                    positions={positions}
                    openCellKey={openCellKey}
                    onCellToggle={cellKey =>
                      setOpenCellKey(openCellKey === cellKey ? null : cellKey)
                    }
                    onSelectCell={handleCellSelect}
                    onSetCellLeave={handleCellSetLeave}
                    workView={workView}
                    onWorkViewChange={handleWorkViewChange}
                    navigate={navigate}
                    workloadCount={workloadByTA[ta._id] ?? 0}
                    onHide={() => { setOpenCellKey(null); chooseTable(ta, 'hidden'); }}
                    onMoveUp={() => handleMoveTA(index, -1)}
                    onMoveDown={() => handleMoveTA(index, 1)}
                    isFirst={index === 0}
                    isLast={index === shownTas.length - 1}
                    isReorderPending={reorderTAMutation.isPending}
                    isDragging={draggedTaId === String(ta._id)}
                    isDropTarget={dropTargetId === String(ta._id)}
                    dropPosition={dropTargetId === String(ta._id) ? dropPosition : null}
                    onDragStart={e => handleDragStart(e, ta._id)}
                    onDragOver={e => handleDragOver(e, ta._id)}
                    onDragLeave={e => handleDragLeave(e, ta._id)}
                    onDrop={e => handleDrop(e, ta._id)}
                    onDragEnd={handleDragEnd}
                    onTouchStart={e => handleTouchStart(e, ta._id)}
                    cardRef={el => {
                      if (el) cardRefs.current.set(String(ta._id), el);
                      else cardRefs.current.delete(String(ta._id));
                    }}
                  />
                ))}
                {restingTas.length > 0 && (
                  <div className="resting-tas">
                    <span>Hidden in {selectedMonth.label.replace(' · Current', '')}:</span>
                    {restingTas.map(ta => (
                      <button key={ta._id} type="button" title={`Show the table of ${ta.name}`} onClick={() => chooseTable(ta, 'shown')}>{ta.name}</button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </main>
        )}
      </div>

      {listOpen && (
        <FloatingPositions
          positions={openPositions}
          tas={tas}
          canDrop={activeView === 'grid'}
          onDrop={handleDropPosition}
          onOpen={setOpenPosition}
          onClose={() => showList(false)}
        />
      )}

        {openPosition && (
          <PositionDetailModal
            position={positions.find(p => p._id === openPosition._id) || openPosition}
            onClose={() => setOpenPosition(null)}
            onUpdate={refreshPositions}
            tas={tas}
          />
        )}

        {leaveModalOpen && (
          <LeaveWindow
            tas={tas}
            onClose={() => setLeaveModalOpen(false)}
            onSave={handleSaveLeave}
            saving={leaveBulkMutation.isPending}
          />
        )}
    </div>
    </ProgressContext.Provider>
  );
}

export default TABoard;