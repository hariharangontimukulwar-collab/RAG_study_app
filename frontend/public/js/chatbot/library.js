'use strict';

import { api } from './api.js';
import { state, $, escapeHtml, showStatus } from './state.js';

function statusLabel(doc) {
  return doc.status || 'unknown';
}

function renderDocuments() {
  const host = $('library-list');
  if (!host) return;
  host.replaceChildren();

  if (!state.documents.length) {
    const empty = document.createElement('div');
    empty.className = 'doc-meta';
    empty.textContent = 'No documents yet';
    host.appendChild(empty);
    return;
  }

  state.documents.forEach((doc) => {
    const item = document.createElement('div');
    item.className = 'doc-item';

    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = state.selectedDocumentIds.has(doc.id);
    check.addEventListener('change', () => {
      if (check.checked) state.selectedDocumentIds.add(doc.id);
      else state.selectedDocumentIds.delete(doc.id);
    });

    const body = document.createElement('div');
    const name = document.createElement('div');
    name.textContent = doc.filename || doc.name || doc.id;
    const meta = document.createElement('div');
    meta.className = 'doc-meta';
    const status = statusLabel(doc);
    meta.textContent = `${(doc.extension || '').toUpperCase()} · ${status}`;
    if (String(status).toLowerCase() === 'failed' && doc.error) {
      meta.textContent += ` · ${doc.error}`;
      meta.style.color = '#c62828';
    } else if (String(status).toLowerCase() === 'ready') {
      meta.style.color = '#2e7d32';
    }
    body.append(name, meta);

    const actions = document.createElement('div');
    actions.className = 'row-actions';

    const renameBtn = document.createElement('button');
    renameBtn.className = 'mini-btn';
    renameBtn.type = 'button';
    renameBtn.textContent = 'Rename';
    renameBtn.addEventListener('click', () => renameDocument(doc));

    const reindexBtn = document.createElement('button');
    reindexBtn.className = 'mini-btn';
    reindexBtn.type = 'button';
    reindexBtn.textContent = 'Reindex';
    reindexBtn.addEventListener('click', () => reindexDocument(doc.id));

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'mini-btn danger';
    deleteBtn.type = 'button';
    deleteBtn.textContent = 'Delete';
    deleteBtn.addEventListener('click', () => deleteDocument(doc.id));

    actions.append(renameBtn, reindexBtn, deleteBtn);
    item.append(check, body, actions);
    host.appendChild(item);
  });
}

function renderCollections() {
  const host = $('collection-list');
  const select = $('collection-select');
  if (host) {
    host.replaceChildren();
    state.collections.forEach((col) => {
      const item = document.createElement('div');
      item.className = 'collection-item';
      const title = document.createElement('strong');
      title.textContent = col.name;
      const actions = document.createElement('div');
      actions.className = 'row-actions';
      const useBtn = document.createElement('button');
      useBtn.className = 'mini-btn primary';
      useBtn.type = 'button';
      useBtn.textContent = state.selectedCollectionId === col.id ? 'Selected' : 'Use';
      useBtn.addEventListener('click', () => {
        state.selectedCollectionId = col.id;
        renderCollections();
        if (select) select.value = col.id;
      });
      actions.appendChild(useBtn);
      item.append(title, actions);
      host.appendChild(item);
    });
  }

  if (select) {
    const current = select.value;
    select.replaceChildren();
    const none = document.createElement('option');
    none.value = '';
    none.textContent = 'No collection';
    select.appendChild(none);
    state.collections.forEach((col) => {
      const opt = document.createElement('option');
      opt.value = col.id;
      opt.textContent = col.name;
      select.appendChild(opt);
    });
    select.value = state.selectedCollectionId || current || '';
  }
}

export async function refreshLibrary() {
  try {
    const docs = await api('/documents');
    state.documents = docs.documents || docs.items || docs || [];
    if (!Array.isArray(state.documents)) state.documents = [];
  } catch (err) {
    console.warn('documents list unavailable', err.message);
    state.documents = [];
  }

  try {
    const cols = await api('/collections');
    state.collections = cols.collections || cols.items || cols || [];
    if (!Array.isArray(state.collections)) state.collections = [];
  } catch (err) {
    console.warn('collections unavailable', err.message);
    state.collections = [];
  }

  renderDocuments();
  renderCollections();
}

async function renameDocument(doc) {
  const next = window.prompt('Rename document', doc.filename || doc.name || '');
  if (!next || !next.trim()) return;
  try {
    await api(`/documents/${doc.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ filename: next.trim() }),
    });
    showStatus('Document renamed', 'success');
    await refreshLibrary();
  } catch (err) {
    showStatus(err.message || 'Rename failed', 'error');
  }
}

async function deleteDocument(id) {
  if (!window.confirm('Delete this document?')) return;
  try {
    await api(`/documents/${id}`, { method: 'DELETE' });
    state.selectedDocumentIds.delete(id);
    showStatus('Document deleted', 'success');
    await refreshLibrary();
  } catch (err) {
    showStatus(err.message || 'Delete failed', 'error');
  }
}

async function reindexDocument(id) {
  try {
    await api(`/documents/${id}/reindex`, { method: 'POST', body: '{}' });
    showStatus('Reindex queued', 'info');
  } catch (err) {
    showStatus(err.message || 'Reindex failed', 'error');
  }
}

export async function createCollection() {
  const name = window.prompt('Collection name');
  if (!name || !name.trim()) return;
  try {
    await api('/collections', {
      method: 'POST',
      body: JSON.stringify({ name: name.trim() }),
    });
    showStatus('Collection created', 'success');
    await refreshLibrary();
  } catch (err) {
    showStatus(err.message || 'Could not create collection', 'error');
  }
}

export function bindLibrary() {
  const createBtn = $('create-collection-btn');
  if (createBtn) createBtn.addEventListener('click', createCollection);

  const select = $('collection-select');
  if (select) {
    select.addEventListener('change', () => {
      state.selectedCollectionId = select.value || null;
    });
  }

  const assignBtn = $('assign-collection-btn');
  if (assignBtn) {
    assignBtn.addEventListener('click', async () => {
      if (!state.selectedCollectionId || !state.selectedDocumentIds.size) {
        showStatus('Select a collection and one or more documents.', 'error');
        return;
      }
      try {
        await api(`/collections/${state.selectedCollectionId}/documents`, {
          method: 'POST',
          body: JSON.stringify({ document_ids: [...state.selectedDocumentIds] }),
        });
        showStatus('Documents assigned to collection', 'success');
        await refreshLibrary();
      } catch (err) {
        showStatus(err.message || 'Assign failed', 'error');
      }
    });
  }
}

void escapeHtml;
