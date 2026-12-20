import api from './client';

const data = (request) => request.then(res => res.data);

// Weekly ranking (week = the Monday, YYYY-MM-DD) and where each position stands
export const getRankings = (week) => data(api.get('/rankings', { params: { week } }));
export const saveRanking = (week, ta, positions) => data(api.put('/rankings', { week, ta, positions }));
export const getPositionProgress = () => data(api.get('/position-progress'));

export const getResults = () => data(api.get('/results'));

// CVs a TA shared with the team
export const getTaShares = (position) => data(api.get('/ta-shares', { params: { position } }));
export const createTaShare = (share) => data(api.post('/ta-shares', share));
export const updateTaShare = (id, share) => data(api.put(`/ta-shares/${id}`, share));
export const deleteTaShare = (id) => data(api.delete(`/ta-shares/${id}`));

// Job description: text, photos and PDFs
export const getJobDescription = (positionId) => data(api.get(`/job-descriptions/${positionId}`));
export const saveJobDescriptionText = (positionId, text) => data(api.put(`/job-descriptions/${positionId}`, { text }));
export const deleteJobDescriptionFile = (positionId, fileId) => data(api.delete(`/job-descriptions/${positionId}/files/${fileId}`));
export const getJobDescriptionFile = (positionId, fileId) =>
  data(api.get(`/job-descriptions/${positionId}/files/${fileId}`, { responseType: 'blob' }));
export const addJobDescriptionFiles = (positionId, files) => {
  const form = new FormData();
  files.forEach(file => form.append('files', file, file.name));
  return data(api.post(`/job-descriptions/${positionId}/files`, form));
};

export const errorText = (err, fallback) => err.response?.data?.error || fallback;
