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

export const api = {
  login: (username, password) => request('/api/auth/login', { method: 'POST', body: { username, password } }),
  feed: (params = {}) => request('/api/student/reviews?' + new URLSearchParams({ limit: String(config.pageSize), ...params })),
};
