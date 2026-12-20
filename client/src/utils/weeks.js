const pad = (n) => String(n).padStart(2, '0');

// Days are plain YYYY-MM-DD text, so time zones cannot move them
export const todayLocal = (at) => {
  const d = at ? new Date(at) : new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const addDays = (day, n) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const mondayOf = (day) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
export const showDay = (day, options = { day: 'numeric', month: 'short' }) =>
  new Date(day).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
