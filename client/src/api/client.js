import axios from "axios";
import { SIGNED_OUT_EVENT, getToken } from "../auth/token";
import { announceSaved } from "./savedEvent";

const rawUrl = import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL;

const baseURL = rawUrl
  ? (rawUrl.endsWith('/api') ? rawUrl : `${rawUrl}/api`)
  : (import.meta.env.DEV ? '/api' : 'http://localhost:5000/api');

const api = axios.create({
  baseURL,
  withCredentials: true,
  headers: {
    'Accept': 'application/json'
  }
});

// Send the sign-in token with every request
api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Non-destructive response interceptor for network error diagnostics
api.interceptors.response.use(
  (response) => {
    announceSaved(response);
    return response;
  },
  (error) => {
    if (error.code === 'ERR_NETWORK' || error.message === 'Network Error') {
      const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'unknown';
      console.warn(`[API Network Error] Request to ${error.config?.baseURL || ''}${error.config?.url || ''} failed. Check if server is running on port 5000 and CORS allows origin: ${currentOrigin}`);
    }
    if (error.response?.data?.code === 'NOT_SIGNED_IN') {
      window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    }
    return Promise.reject(error);
  }
);

export default api;