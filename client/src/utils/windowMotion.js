/**
 * Every pop-up window opens out of the place that was clicked, and closes back into it: one motion,
 * played backwards to open. This works for all of them at once. When a window leaves the page, it is put
 * back for half a second, only to be looked at, while it shrinks. So a window itself has nothing to do for it.
 */
const WINDOWS = '.modal-overlay, .cv-submodal-overlay, .popup-motion, .float-positions';
const TIME = 480;
const CLICK_COUNTS = 3000; // a window that opens later than this after a click was not opened by it

let clicked = null; // where the person last clicked
const openedFrom = new WeakMap(); // window -> where it was opened from
const scrolled = new WeakMap(); // a part of a window -> how far it was scrolled
const leaving = new WeakSet();
const opening = new WeakMap(); // window -> its motion, while it opens

const between = (value, low, high) => Math.min(high, Math.max(low, value));
const windowsIn = (node) => {
  if (node.nodeType !== 1) return [];
  return node.matches(WINDOWS) ? [node] : [...node.querySelectorAll(WINDOWS)].filter(w => !w.parentElement.closest(WINDOWS));
};

// The window's outline: the side nearest to where it goes is drawn in first, like a funnel
function outline(far, middle, near, centre, downwards) {
  const widths = downwards ? [far, middle, near] : [near, middle, far];
  const heights = [-8, 50, 108];
  const edge = (width, side) => (centre + side * width * (side < 0 ? centre + 8 : 108 - centre)).toFixed(1);
  const left = widths.map((w, i) => `${edge(w, -1)}% ${heights[i]}%`);
  const right = widths.map((w, i) => `${edge(w, 1)}% ${heights[i]}%`).reverse();
  return `polygon(${[...left, ...right].join(', ')})`;
}

// A window can name the button it belongs to, for when it was not opened by a click
function goalOf(node, box) {
  const button = node.dataset.shrinkTo && document.querySelector(node.dataset.shrinkTo)?.getBoundingClientRect();
  if (button) return { x: button.left + button.width / 2, y: button.top + button.height / 2 };
  return openedFrom.get(node) || { x: box.left + box.width / 2, y: box.bottom };
}

const cardOf = (node) => (node.matches('.float-positions') ? node : node.firstElementChild);

// The motion between the window and the place it belongs to. `direction: 'reverse'` opens it.
function funnel(node, options) {
  const card = cardOf(node);
  if (!card?.animate) return [];
  for (const el of [node, card]) el.style.setProperty('animation', 'none', 'important');
  const box = card.getBoundingClientRect();
  if (!box.width || !box.height) return [];
  const goal = goalOf(node, box);
  const x = goal.x - box.left;
  const y = goal.y - box.top;
  const centre = between((x / box.width) * 100, 5, 95);
  const down = y > box.height / 2;
  const transformOrigin = `${x}px ${y}px`;

  const timing = { duration: TIME, ...options };
  const moves = [card.animate([
    { transformOrigin, transform: 'scale(1, 1)', clipPath: outline(1, 1, 1, centre, down), opacity: 1, easing: 'cubic-bezier(0.4, 0, 0.7, 0.6)' },
    { transformOrigin, transform: 'scale(0.62, 0.8)', clipPath: outline(0.95, 0.6, 0.22, centre, down), opacity: 1, offset: 0.5, easing: 'cubic-bezier(0.4, 0.4, 0.6, 1)' },
    { transformOrigin, transform: 'scale(0.04, 0.03)', clipPath: outline(0.5, 0.3, 0.15, centre, down), opacity: 0.2 },
  ], timing)];
  if (card !== node) moves.push(node.animate([{}, { backgroundColor: 'rgba(6, 25, 18, 0)', backdropFilter: 'blur(0px)' }], timing));
  return moves;
}

function grow(node) {
  const moves = funnel(node, { direction: 'reverse' });
  const stop = () => {
    moves.forEach(move => move.cancel());
    opening.delete(node);
  };
  opening.set(node, stop);
  setTimeout(stop, TIME + 150); // also when a page in the background paused it
}

async function shrink(node) {
  node.inert = true;
  node.style.pointerEvents = 'none';
  for (const el of [node, ...node.querySelectorAll('*')]) {
    const at = scrolled.get(el);
    if (at) [el.scrollTop, el.scrollLeft] = at;
  }
  const moves = funnel(node, { fill: 'forwards' });
  // A page in the background pauses its motion: the window must still go
  await Promise.race([
    Promise.allSettled(moves.map(move => move.finished)),
    new Promise(resolve => setTimeout(resolve, TIME + 150)),
  ]);
}

async function seeOff(node, parent) {
  leaving.add(node);
  opening.get(node)?.(); // closed while it was still opening
  node.querySelectorAll('iframe').forEach(frame => frame.removeAttribute('src')); // a page inside would load again
  (parent.isConnected ? parent : document.getElementById('root')).append(node);
  try { await shrink(node); } finally { node.remove(); }
}

export function moveWindows() {
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest?.('.date-popup')) clicked = { x: e.clientX, y: e.clientY, at: Date.now() };
  }, true);
  document.addEventListener('scroll', (e) => {
    if (e.target.nodeType === 1) scrolled.set(e.target, [e.target.scrollTop, e.target.scrollLeft]);
  }, { capture: true, passive: true });

  new MutationObserver((changes) => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const change of changes) {
      change.addedNodes.forEach(added => windowsIn(added).forEach((node) => {
        if (leaving.has(node) || !node.isConnected || !clicked) return;
        openedFrom.set(node, clicked);
        // A window that only takes the place of another one is already there
        const replaces = [...change.removedNodes].some(removed => windowsIn(removed).length > 0);
        if (!calm && !replaces && Date.now() - clicked.at < CLICK_COUNTS) grow(node);
      }));
      if (calm) continue;
      change.removedNodes.forEach(removed => windowsIn(removed).forEach((node) => {
        if (!node.isConnected && !leaving.has(node)) seeOff(node, change.target);
      }));
    }
  }).observe(document.body, { childList: true, subtree: true });
}
