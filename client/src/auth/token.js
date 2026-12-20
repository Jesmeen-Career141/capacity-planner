// The sign-in token is kept on this device so people stay signed in between visits.
const KEY = 'career141_token';
export const SIGNED_OUT_EVENT = 'career141:signed-out';

export const getToken = () => localStorage.getItem(KEY);
export const setToken = (token) => localStorage.setItem(KEY, token);
export const clearToken = () => localStorage.removeItem(KEY);
