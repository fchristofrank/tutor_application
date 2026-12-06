import { Preferences } from '@capacitor/preferences';
import config from './config.js';

const TOKEN_KEY = 'token';
let token = null;
let onAuthLost = () => {};

export const setAuthLostHandler = (fn) => (onAuthLost = fn);
export async function loadToken() {
  token = (await Preferences.get({ key: TOKEN_KEY })).value;
  return token;
}
export async function saveToken(t) {
  token = t;
  await Preferences.set({ key: TOKEN_KEY, value: t });
}
export async function clearToken() {
  token = null;
  await Preferences.remove({ key: TOKEN_KEY });
}
export const hasToken = () => !!token;

export class ApiError extends Error {
  constructor(message, status = 0, code = '', extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    Object.assign(this, extra);
  }
}

const NO_NET = 'No internet. Please check that Wi-Fi or mobile data is on, then try again.';
const SLOW = 'This is taking too long. Please check your internet and try again.';

async function toError(status, body) {
  if (status === 401 && body?.code === 'AUTH') {
    await clearToken();
    onAuthLost();
  }
  const msg =
    body?.message ||
    (status >= 500 ? 'The service is having trouble. Please try again in a minute.' : 'Something went wrong.');
  return new ApiError(msg, status, body?.code, body);
}

export async function request(path, { method = 'GET', body } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), config.timeoutMs);
  let res;
  try {
    res = await fetch(config.apiBaseUrl + path, {
      method,
      signal: ctl.signal,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new ApiError(e.name === 'AbortError' ? SLOW : NO_NET, 0, 'NETWORK');
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw await toError(res.status, data);
  return data;
}

// Upload with progress (fetch cannot report upload progress, XHR can).
export function upload(path, formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', config.apiBaseUrl + path);
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.timeout = config.uploadTimeoutMs;
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onload = async () => {
      let data = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* not JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data);
      reject(await toError(xhr.status, data));
    };
    xhr.onerror = () => reject(new ApiError(NO_NET, 0, 'NETWORK'));
    xhr.ontimeout = () => reject(new ApiError(SLOW, 0, 'NETWORK'));
    xhr.send(formData);
  });
}

export const api = {
  login: (username, password) => request('/api/auth/login', { method: 'POST', body: { username, password } }),
  summary: () => request('/api/tutor/summary'),
  students: () => request('/api/tutor/students'),
  reviews: (week) => request(`/api/tutor/reviews?week=${week}`),
  createReview: (b) => request('/api/tutor/reviews', { method: 'POST', body: b }),
  updateReview: (id, b) => request(`/api/tutor/reviews/${id}`, { method: 'PUT', body: b }),
  deleteReview: (id) => request(`/api/tutor/reviews/${id}`, { method: 'DELETE' }),
  publish: (week) => request(`/api/tutor/weeks/${week}/publish`, { method: 'POST' }),
};
