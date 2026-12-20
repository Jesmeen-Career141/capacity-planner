export const SAVED_EVENT = 'career141:saved';

const CHANGES = ['post', 'put', 'patch', 'delete'];
// Sign-in and checking a set are not a save, and the bulk change on Positions shows its own message
const QUIET = ['/auth/', '/positions/bulk-engagement', '/submission-sets/check'];

const announce = (detail) => window.dispatchEvent(new CustomEvent(SAVED_EVENT, { detail }));

// Announces a successful change so the "Saved" message can appear
export function announceSaved({ config, data }) {
  if (!CHANGES.includes(config.method) || QUIET.some(path => config.url.startsWith(path))) return;
  // An upload can succeed for some files only; the page itself explains which ones failed
  if (data?.failed > 0) return;
  announce({ text: config.method === 'delete' ? 'Deleted' : 'Saved' });
}

// Call after a change was saved: the message then has an Undo button for a few seconds.
// The next change takes its place, so Undo always means the last change.
export const offerUndo = (text, undo) => announce({ text, undo });
