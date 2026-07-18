'use strict';

import { getMe, logout } from './api.js';
import { state, $, showStatus } from './state.js';

export async function initAuth() {
  try {
    const data = await getMe();
    state.user = data.user;
    const greeting = $('user-greeting');
    if (greeting && state.user) {
      const name = state.user.firstName || state.user.email || 'User';
      greeting.textContent = `Hello, ${name}!`;
    }
    return state.user;
  } catch {
    window.location.href = '/login';
    return null;
  }
}

export function bindAuthControls() {
  const logoutButton = $('logout-button');
  if (!logoutButton) return;
  logoutButton.addEventListener('click', async () => {
    try {
      await logout();
    } catch (err) {
      console.error(err);
    }
    window.location.href = '/login';
  });
}

export function requireUser() {
  if (!state.user) {
    showStatus('Please sign in again.', 'error');
    window.location.href = '/login';
    return false;
  }
  return true;
}
