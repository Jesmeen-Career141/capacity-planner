import { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, GripVertical, Plus, X } from 'lucide-react';
import { errorText, getRankings, saveRanking } from '../api/planning';
import { offerUndo } from '../api/savedEvent';
import { addDays, mondayOf, showDay, todayLocal } from '../utils/weeks';
import { ProgressContext } from './ProgressContext';
import ProgressTags from './ProgressTags';
import Skeleton from './Skeleton';
import HeaderFilter from './HeaderFilter';
import WeekBoard from './WeekBoard';
import { taOptions } from '../utils/taColors';
import './RankingBoard.css';

const BOARD_KEY = 'ranking-week-board'; // the week window stays open or closed as it was left
const CLOSED = ['Placed', 'Lost', 'Hold'];
const keyOf = (week) => ['weeklyAllocations', 'ranking', week];
const worksOn = (position, taId) =>
  position.assignee?._id === taId || (position.parallelAssignees || []).some(ta => ta._id === taId);
const rankedIds = (source, taId, open) =>
  (source?.rankings.find(r => r.ta === taId)?.positions || []).filter(id => open.has(id));

function PositionText({ position, progress, onOpen }) {
  return (
    <div className="rank-text">
      <button type="button" onClick={() => onOpen(position)}>{position.position}</button>
      <span>{position.client?.clientName || 'No client'} · {position.pLevel}</span>
      <ProgressTags progress={progress} />
    </div>
  );
}

function TaRanking({ ta, ranked, unranked, lastWeek, onSave, onOpen }) {
  const progress = useContext(ProgressContext);
  const [dragged, setDragged] = useState(null);
  const ids = ranked.map(p => p._id);
  const total = ranked.length + unranked.length;
  const moveTo = (id, index) => {
    const next = ids.filter(other => other !== id);
    next.splice(index, 0, id);
    if (next.join() !== ids.join()) onSave(next);
  };

  return (
    <section className="rank-card">
      <header>
        <h3>{ta.name}</h3>
        <span>{total} {total === 1 ? 'position' : 'positions'}</span>
      </header>
      {ranked.length > 0 ? (
        <ol>
          {ranked.map((p, index) => (
            <li
              key={p._id}
              draggable
              className={dragged === p._id ? 'rank-row rank-row--dragged' : 'rank-row'}
              onDragStart={e => {
                setDragged(p._id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', p._id);
              }}
              onDragEnd={() => setDragged(null)}
              onDragOver={e => { if (dragged) e.preventDefault(); }}
              onDrop={e => {
                e.preventDefault();
                if (dragged) moveTo(dragged, index);
                setDragged(null);
              }}
            >
              <GripVertical size={15} className="rank-grip" aria-hidden="true" />
              <strong className="rank-number">{index + 1}</strong>
              <PositionText position={p} progress={progress.get(p._id)} onOpen={onOpen} />
              <div className="rank-buttons">
                <button type="button" className="icon-btn" disabled={index === 0} aria-label={`Move ${p.position} up`} onClick={() => moveTo(p._id, index - 1)}><ArrowUp size={15} /></button>
                <button type="button" className="icon-btn" disabled={index === ids.length - 1} aria-label={`Move ${p.position} down`} onClick={() => moveTo(p._id, index + 1)}><ArrowDown size={15} /></button>
                <button type="button" className="icon-btn" aria-label={`Take ${p.position} out of the ranking`} onClick={() => onSave(ids.filter(id => id !== p._id))}><X size={15} /></button>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="rank-empty">
          {unranked.length ? 'Not ranked yet. Press Rank on the most important position first.' : 'No open positions this week.'}
        </p>
      )}
      {ranked.length === 0 && lastWeek.length > 0 && (
        <button type="button" className="btn-secondary" onClick={() => onSave(lastWeek)}>Start from last week&apos;s ranking</button>
      )}
      {unranked.length > 0 && (
        <div className="rank-rest">
          <h4>Not ranked</h4>
          {unranked.map(p => (
            <div key={p._id} className="rank-row">
              <PositionText position={p} progress={progress.get(p._id)} onOpen={onOpen} />
              <button type="button" className="rank-add" aria-label={`Rank ${p.position} number ${ids.length + 1}`} onClick={() => onSave([...ids, p._id])}>
                <Plus size={14} /> Rank {ids.length + 1}
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const CARD_WIDTH = 360;
const GAP = 14;
const BOARD_WIDTH = 390; // the TA Board window beside the ranking

/**
 * Puts each card in the shortest column, so a short card leaves no hole under it. The height is
 * guessed from the number of positions: ranking them does not change it, so no card jumps while you work.
 */
function inColumns(cards, count) {
  const columns = Array.from({ length: count }, () => ({ height: 0, cards: [] }));
  cards.forEach(card => {
    const shortest = columns.reduce((best, column) => (column.height < best.height ? column : best));
    shortest.cards.push(card);
    shortest.height += 110 + 82 * (card.ranked.length + card.unranked.length);
  });
  return columns.map(column => column.cards);
}

// Each TA's positions for one week, in the order to work on them: 1, 2, 3…
export default function RankingBoard({ tas, positions, onOpen }) {
  const queryClient = useQueryClient();
  const progress = useContext(ProgressContext);
  const thisWeek = mondayOf(todayLocal());
  const [week, setWeek] = useState(thisWeek);
  const [taId, setTaId] = useState('');
  const [boardOpen, setBoardOpen] = useState(() => {
    const left = localStorage.getItem(BOARD_KEY);
    return left ? left === 'open' : window.innerWidth >= 900; // on a phone it would cover the ranking
  });
  const showBoard = (show) => {
    setBoardOpen(show);
    try { localStorage.setItem(BOARD_KEY, show ? 'open' : 'closed'); } catch { /* it just is not remembered */ }
  };
  const before = addDays(week, -7);
  // While the TA Board window is at the right side, the ranking makes room for it. Moved elsewhere, it lies over it.
  const page = useRef(null);
  const [boardSize, setBoardSize] = useState(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const at = page.current.getBoundingClientRect();
    const top = Math.max(90, Math.min(at.top, window.innerHeight - 460));
    setBoardSize({ width: BOARD_WIDTH, left: at.right - BOARD_WIDTH, top, height: window.innerHeight - top - 8 });
  }, []);
  const makeRoom = useCallback((place) => {
    const { left, right } = page.current.parentElement.getBoundingClientRect();
    const atSide = place.left + place.width > right - 80;
    const needed = right - place.left + GAP;
    setRoom(atSide && right - left - needed >= CARD_WIDTH ? Math.max(0, needed) : 0);
  }, []);
  const grid = useRef(null);
  const [columnCount, setColumnCount] = useState(1);
  useLayoutEffect(() => {
    const fit = () => setColumnCount(Math.max(1, Math.floor((grid.current.clientWidth + GAP) / (CARD_WIDTH + GAP))));
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(grid.current);
    return () => watcher.disconnect();
  }, []);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: keyOf(week), queryFn: () => getRankings(week) });
  const { data: previous } = useQuery({ queryKey: keyOf(before), queryFn: () => getRankings(before) });

  const save = useMutation({
    mutationFn: ({ forWeek, ta, ids }) => saveRanking(forWeek, ta, ids),
    scope: { id: 'ranking' }, // quick clicks are saved one after the other
    onMutate: async ({ forWeek, ta, ids }) => {
      await queryClient.cancelQueries({ queryKey: keyOf(forWeek) });
      queryClient.setQueryData(keyOf(forWeek), old => old && {
        ...old, rankings: [...old.rankings.filter(r => r.ta !== ta), { ta, positions: ids }],
      });
    },
    onSettled: (_data, _error, { forWeek }) => {
      if (queryClient.isMutating() <= 1) queryClient.invalidateQueries({ queryKey: keyOf(forWeek) });
    },
  });

  const saveOrder = ({ ta, ranked }, ids) => {
    const change = { forWeek: week, ta: ta._id };
    const before = ranked.map(p => p._id);
    save.mutate({ ...change, ids }, {
      onSuccess: () => offerUndo(
        ids.length < before.length ? 'Taken out of the ranking' : 'Ranking saved',
        () => save.mutateAsync({ ...change, ids: before })
      ),
    });
  };

  const open = useMemo(
    () => new Map(positions.filter(p => !CLOSED.includes(p.status)).map(p => [p._id, p])),
    [positions]
  );

  const cards = useMemo(() => {
    if (!data) return [];
    const attention = (p) => Number(Boolean(progress.get(p._id)?.needsAttention));
    return tas.map(ta => {
      const ranked = rankedIds(data, ta._id, open);
      const onBoard = new Set(data.board.find(b => b.ta === ta._id)?.positions || []);
      const unranked = [...open.values()]
        .filter(p => !ranked.includes(p._id) && (onBoard.has(p._id) || worksOn(p, ta._id)))
        .sort((a, b) => attention(b) - attention(a) || a.pLevel.localeCompare(b.pLevel) || a.position.localeCompare(b.position));
      return { ta, ranked: ranked.map(id => open.get(id)), unranked, lastWeek: rankedIds(previous, ta._id, open) };
    });
  }, [data, previous, tas, open, progress]);

  const forgotten = [...open.values()]
    .filter(p => progress.get(p._id)?.needsAttention && !progress.get(p._id).onBoardThisWeek)
    .sort((a, b) => a.pLevel.localeCompare(b.pLevel) || a.position.localeCompare(b.position));

  return (
    <div ref={page} className="rank-board" style={{ paddingRight: boardOpen ? room : 0 }}>
      <div className="rank-top">
        <div className="rank-week">
          <button type="button" className="toggle-btn" aria-label="Previous week" onClick={() => setWeek(before)}><ChevronLeft size={16} /></button>
          <strong aria-live="polite">{showDay(week)} to {showDay(addDays(week, 6))}{week === thisWeek ? ' · This week' : ''}</strong>
          <button type="button" className="toggle-btn" aria-label="Next week" onClick={() => setWeek(addDays(week, 7))}><ChevronRight size={16} /></button>
          {week !== thisWeek && <button type="button" className="toggle-btn" onClick={() => setWeek(thisWeek)}>This week</button>}
        </div>
        <div className="rank-week">
          <HeaderFilter options={taOptions(tas).filter(o => o.value !== 'unassigned')} value={taId} onChange={setTaId} label="TA" showLabel />
          <button id="show-week-board" type="button" className="toggle-btn" aria-pressed={boardOpen} onClick={() => showBoard(!boardOpen)}>{boardOpen ? 'Hide TA Board' : 'Show TA Board'}</button>
        </div>
      </div>

      {save.isError && <p role="alert" className="rank-problem">{errorText(save.error, 'The ranking was not saved. Please try again.')}</p>}

      {forgotten.length > 0 && !taId && (
        <details className="rank-forgotten">
          <summary>{forgotten.length} {forgotten.length === 1 ? 'position needs' : 'positions need'} attention and {forgotten.length === 1 ? 'is' : 'are'} not on the board this week</summary>
          <div>
            {forgotten.map(p => (
              <div key={p._id} className="rank-row"><PositionText position={p} progress={progress.get(p._id)} onOpen={onOpen} /></div>
            ))}
          </div>
        </details>
      )}

      {isLoading && <Skeleton rows={10} />}
      {error && <p className="rank-empty">The ranking could not be loaded. <button type="button" className="btn-secondary" onClick={() => refetch()}>Try again</button></p>}
      <div ref={grid} className={taId ? 'rank-grid rank-grid--one' : 'rank-grid'}>
        {inColumns(cards.filter(c => !taId || c.ta._id === taId), taId ? 1 : columnCount).map((column, index) => (
          <div key={index} className="rank-column">
            {column.map(card => (
              <TaRanking key={card.ta._id} {...card} onOpen={onOpen} onSave={ids => saveOrder(card, ids)} />
            ))}
          </div>
        ))}
      </div>
      {boardOpen && boardSize && <WeekBoard week={week} taId={taId} size={boardSize} onPlace={makeRoom} onOpen={p => onOpen(open.get(p._id) || p)} onClose={() => showBoard(false)} />}
    </div>
  );
}
