// The colour of a position on the TA Board: the same job title always gets the same one
const ROLE_PALETTE = ['--flag-red', '--flag-yellow', '--flag-green', '--flag-orange', '--flag-purple', '--role-blue', '--role-teal', '--role-neutral'];
export function roleChipStyle(title) {
  if (!title) return { background: 'var(--color-bg)', color: 'var(--color-text-muted)' };
  let hash = 0;
  for (let i = 0; i < title.length; i++) hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
  const varName = ROLE_PALETTE[hash % ROLE_PALETTE.length];
  const c = `var(${varName})`;
  return { background: `color-mix(in srgb, ${c} 16%, white)`, color: c };
}
