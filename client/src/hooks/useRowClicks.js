import { useEffect, useRef } from 'react';

const WAIT_MS = 280; // how long a second click may take
// Parts of a row that work with a single click: ticks, the star, and anything already open for editing
const DIRECT = 'input, select, textarea, a, .quick-confidence-star-btn, .popover-backdrop, .inline-dropdown-list, .assignees-popover, .flag-popover';

// One click on a row opens the card, two clicks edit the cell.
// Use on the row as onClickCapture, so the buttons inside only act on the second click.
export function useRowClicks(onOpen) {
  const timer = useRef(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    // Clicking away from a cell being edited only saves it; it must not also open a card
    const note = () => { wasEditing.current = Boolean(document.activeElement?.closest('.inline-edit-input')); };
    document.addEventListener('mousedown', note, true);
    return () => {
      document.removeEventListener('mousedown', note, true);
      clearTimeout(timer.current);
    };
  }, []);

  return (event, row) => {
    const { target, detail } = event;
    // detail 0 = keyboard, or our own click below: let the button do its work
    if (detail === 0 || target.closest(DIRECT)) return;
    event.stopPropagation();
    event.preventDefault();
    clearTimeout(timer.current);
    const cell = target.closest('td');
    if (detail === 1) {
      if (wasEditing.current || window.getSelection().toString()) return; // just saved a cell, or the person is selecting text to copy
      timer.current = setTimeout(() => onOpen(row, cell?.dataset.tab), WAIT_MS);
    } else if (detail === 2) {
      window.getSelection().removeAllRanges();
      const editor = target.closest('button, .compact-ta-chip') || cell?.querySelector('button:not(.quick-confidence-star-btn), .compact-ta-chip');
      if (editor) editor.click();
      else onOpen(row, cell?.dataset.tab);
    }
  };
}
