// The CVs of a set while it is filled in, grouped by who found them: [{ key, ta, files }]

export const newGroup = (ta = '') => ({ key: crypto.randomUUID(), ta, files: [] });

const filled = (groups) => groups.filter(group => group.files.length);
export const filesOf = (groups) => groups.flatMap(group => group.files);
export const tasOf = (groups) => [...new Set(filled(groups).map(group => group.ta))];

// What is still missing, or an empty text
export function missingIn(groups) {
  if (!filled(groups).length) return 'Add at least one CV.';
  return filled(groups).every(group => group.ta) ? '' : 'Choose the TA who found these CVs.';
}

// The server gets the files and, in the same order, the TA of each one
export function addCvsTo(form, groups) {
  filesOf(groups).forEach(file => form.append('files', file));
  form.append('fileTAs', JSON.stringify(groups.flatMap(group => group.files.map(() => group.ta))));
}
