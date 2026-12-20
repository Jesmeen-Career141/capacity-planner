// The colour of every TA, chosen on the TAs page
export const TA_COLORS = {
  blue:       { bg: '#3b82f6', text: '#ffffff' },
  yellow:     { bg: '#fde047', text: '#78350f' },
  purple:     { bg: '#8b5cf6', text: '#ffffff' },
  darkGreen:  { bg: '#166534', text: '#ffffff' },
  lightGreen: { bg: '#4ade80', text: '#14532d' },
  lightBlue:  { bg: '#7dd3fc', text: '#0c4a6e' },
  turquoise:  { bg: '#14b8a6', text: '#ffffff' },
  pink:       { bg: '#ec4899', text: '#ffffff' },
  slate:      { bg: '#64748b', text: '#ffffff' },
  maroon:     { bg: '#991b1b', text: '#ffffff' },
};
const PLAIN = { bg: '#07956c', text: '#ffffff' };

// The choices of a TA filter
export const taOptions = (tas) => [
  ...tas.map(ta => ({ value: ta._id, label: ta.name, color: TA_COLORS[ta.color] || PLAIN })),
  { value: 'unassigned', label: 'Unassigned' },
];
