const simplify = (text) => String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// How many letters must be added, removed, changed or swapped to get from a to b
function letterDifference(a, b) {
  let before = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    before = last;
    last = row;
  }
  return last[b.length];
}

// Numbers (JO-193) and very short words must be right
function looksLike(word, textWords) {
  if (word.length < 4 || /\d/.test(word)) return false;
  const allowed = word.length >= 8 ? 2 : 1;
  return textWords.some(other => {
    if (word.length < 6 && other[0] !== word[0]) return false;
    // The person may still be typing, so also compare with the start of a longer word
    return [other, other.slice(0, word.length), other.slice(0, word.length + 1)]
      .some(part => Math.abs(part.length - word.length) <= allowed && letterDifference(word, part) <= allowed);
  });
}

// Finds the items that contain every typed word, in any order.
// Only when nothing does, it returns the items with a similar spelling (similar: true).
export function searchList(list, query, textOf) {
  const words = simplify(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return { items: list, similar: false };
  const texts = list.map(item => simplify([textOf(item)].flat().filter(Boolean).join(' ')));
  const exact = list.filter((_, i) => words.every(word => texts[i].includes(word)));
  if (exact.length > 0) return { items: exact, similar: false };
  const similar = list.filter((_, i) => {
    const textWords = texts[i].split(/[^a-z0-9]+/).filter(Boolean);
    return words.every(word => texts[i].includes(word) || looksLike(word, textWords));
  });
  return { items: similar, similar: similar.length > 0 };
}

export const positionText = (p) => [
  p.jobOrderId, p.position, p.client?.clientName || p.clientName, p.assignee?.name, ...(p.parallelAssignees || []).map(ta => ta?.name),
];
