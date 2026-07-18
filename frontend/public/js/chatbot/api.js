'use strict';

const API_BASE = '/rag-api';

async function parseJsonSafe(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

export async function api(path, options = {}) {
  const opts = {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options.body && !(options.body instanceof FormData)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(options.headers || {}),
    },
  };

  const response = await fetch(`${API_BASE}${path}`, opts);
  const data = await parseJsonSafe(response);
  if (!response.ok) {
    const err = new Error(data.error || data.message || data.detail || `Request failed (${response.status})`);
    err.status = response.status;
    err.data = data;
    throw err;
  }
  return data;
}

export async function getMe() {
  const res = await fetch('/api/me', { credentials: 'same-origin' });
  if (!res.ok) throw new Error('Not authenticated');
  return res.json();
}

export async function logout() {
  await fetch('/logout', { method: 'POST', credentials: 'same-origin' });
}
