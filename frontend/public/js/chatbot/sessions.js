'use strict';

import { api } from './api.js';
import { state, $, escapeHtml, showStatus } from './state.js';

async function chatApi() {
  return import('./chat.js');
}

function renderSessions() {
  const host = $('session-list');
  if (!host) return;
  host.replaceChildren();

  if (!state.sessions.length) {
    const empty = document.createElement('div');
    empty.className = 'doc-meta';
    empty.textContent = 'No chat history yet';
    host.appendChild(empty);
    return;
  }

  state.sessions.forEach((session) => {
    const item = document.createElement('div');
    item.className = 'session-item';
    if (session.id === state.currentSessionId) {
      item.classList.add('active');
    }

    const title = document.createElement('div');
    title.innerHTML = `<strong>${escapeHtml(session.title || 'Untitled')}</strong>`;
    const meta = document.createElement('div');
    meta.className = 'doc-meta';
    meta.textContent = session.updated_at || session.created_at || '';

    const actions = document.createElement('div');
    actions.className = 'row-actions';

    const openBtn = document.createElement('button');
    openBtn.className = 'mini-btn primary';
    openBtn.type = 'button';
    openBtn.textContent = 'Open';
    openBtn.addEventListener('click', () => openSession(session.id));

    const renameBtn = document.createElement('button');
    renameBtn.className = 'mini-btn';
    renameBtn.type = 'button';
    renameBtn.textContent = 'Rename';
    renameBtn.addEventListener('click', () => renameSession(session));

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'mini-btn danger';
    deleteBtn.type = 'button';
    deleteBtn.textContent = 'Delete';
    deleteBtn.addEventListener('click', () => deleteSession(session.id));

    actions.append(openBtn, renameBtn, deleteBtn);
    item.append(title, meta, actions);
    host.appendChild(item);
  });
}

export async function refreshSessions() {
  try {
    const data = await api('/chat/sessions');
    state.sessions = data.sessions || data.items || data || [];
    if (!Array.isArray(state.sessions)) state.sessions = [];
  } catch (err) {
    console.warn('sessions unavailable', err.message);
    state.sessions = [];
  }
  renderSessions();
}

export async function createSession({ clearChat = true } = {}) {
  try {
    const payload = {
      title: 'New chat',
      collection_id: state.selectedCollectionId || null,
      model: state.selectedModel || null,
      settings: {
        tool: state.selectedTool,
        retrieval: state.retrieval,
        document_ids: [...state.selectedDocumentIds],
      },
    };
    const data = await api('/chat/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const session = data.session || data;
    state.currentSessionId = session.id;
    if (clearChat) {
      const chat = await chatApi();
      chat.clearMessages(true);
      showStatus('Started a new chat session', 'success');
    }
    await refreshSessions();
    return session;
  } catch (err) {
    // Soft-fail: allow chat without persisted sessions
    if (clearChat) {
      state.currentSessionId = null;
      const chat = await chatApi();
      chat.clearMessages(true);
      showStatus('Local session started (backend sessions unavailable)', 'info');
    }
    return null;
  }
}

export async function openSession(id) {
  state.currentSessionId = id;
  renderSessions();
  try {
    const data = await api(`/chat/sessions/${id}`);
    const session = data.session || data;
    const messages = data.messages || session.messages || [];
    const chat = await chatApi();
    chat.clearMessages(false);
    chat.loadSessionMessages(messages);
  } catch (err) {
    showStatus(err.message || 'Could not load session', 'error');
  }
}

async function renameSession(session) {
  const next = window.prompt('Rename session', session.title || '');
  if (!next || !next.trim()) return;
  try {
    await api(`/chat/sessions/${session.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ title: next.trim() }),
    });
    await refreshSessions();
  } catch (err) {
    showStatus(err.message || 'Rename failed', 'error');
  }
}

async function deleteSession(id) {
  if (!window.confirm('Delete this chat session?')) return;
  try {
    await api(`/chat/sessions/${id}`, { method: 'DELETE' });
    if (state.currentSessionId === id) {
      state.currentSessionId = null;
      const chat = await chatApi();
      chat.clearMessages(true);
    }
    await refreshSessions();
  } catch (err) {
    showStatus(err.message || 'Delete failed', 'error');
  }
}

export function bindSessions() {
  const newBtn = $('new-session-btn');
  if (newBtn) newBtn.addEventListener('click', () => createSession());
  refreshSessions();
}
