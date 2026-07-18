'use strict';

import { api } from './api.js';
import { state, $, escapeHtml, showStatus } from './state.js';
import { refreshLibrary } from './library.js';

const pollTimers = new Map();

function renderJobs() {
  const host = $('job-list');
  if (!host) return;
  host.replaceChildren();

  if (!state.jobs.size) {
    const empty = document.createElement('div');
    empty.className = 'doc-meta';
    empty.textContent = 'No active jobs';
    host.appendChild(empty);
    return;
  }

  state.jobs.forEach((job, id) => {
    const item = document.createElement('div');
    item.className = 'job-item';
    const title = document.createElement('div');
    title.innerHTML = `<strong>${escapeHtml(job.filename || job.document_id || id)}</strong>`;
    const meta = document.createElement('div');
    meta.className = 'doc-meta';
    meta.textContent = `${job.status || 'unknown'} · ${job.progress ?? 0}%${job.error ? ` · ${job.error}` : ''}`;

    const bar = document.createElement('div');
    bar.className = 'progress-bar';
    const fill = document.createElement('span');
    fill.style.width = `${Math.max(0, Math.min(100, Number(job.progress) || 0))}%`;
    bar.appendChild(fill);

    const actions = document.createElement('div');
    actions.className = 'row-actions';

    if (!['ready', 'completed', 'failed', 'cancelled'].includes(String(job.status || '').toLowerCase())) {
      const cancelBtn = document.createElement('button');
      cancelBtn.className = 'mini-btn danger';
      cancelBtn.type = 'button';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', () => cancelJob(id));
      actions.appendChild(cancelBtn);
    }

    if (['failed', 'cancelled'].includes(String(job.status || '').toLowerCase())) {
      const retryBtn = document.createElement('button');
      retryBtn.className = 'mini-btn primary';
      retryBtn.type = 'button';
      retryBtn.textContent = 'Retry';
      retryBtn.addEventListener('click', () => retryJob(id, job));
      actions.appendChild(retryBtn);
    }

    item.append(title, meta, bar, actions);
    host.appendChild(item);
  });
}

async function pollJob(jobId) {
  try {
    let data;
    try {
      data = await api(`/jobs/${jobId}`);
    } catch {
      data = await api(`/ingestion/jobs/${jobId}`);
    }
    const job = data.job || data;
    state.jobs.set(jobId, { ...(state.jobs.get(jobId) || {}), ...job });
    renderJobs();

    const status = String(job.status || '').toLowerCase();
    if (['ready', 'completed', 'failed', 'cancelled', 'error'].includes(status)) {
      clearInterval(pollTimers.get(jobId));
      pollTimers.delete(jobId);
      if (status === 'ready' || status === 'completed') {
        showStatus(`Finished processing ${job.filename || jobId}`, 'success');
        await refreshLibrary();
      }
    }
  } catch (err) {
    console.error('poll job', err);
  }
}

export function trackJob(jobId, seed = {}) {
  state.jobs.set(jobId, { id: jobId, progress: 0, status: 'queued', ...seed });
  renderJobs();
  if (pollTimers.has(jobId)) return;
  pollJob(jobId);
  const timer = setInterval(() => pollJob(jobId), 2000);
  pollTimers.set(jobId, timer);
}

export async function cancelJob(jobId) {
  try {
    try {
      await api(`/jobs/${jobId}/cancel`, { method: 'POST', body: '{}' });
    } catch {
      await api(`/ingestion/jobs/${jobId}/cancel`, { method: 'POST', body: '{}' });
    }
    showStatus('Cancel requested', 'info');
    pollJob(jobId);
  } catch (err) {
    showStatus(err.message || 'Cancel failed', 'error');
  }
}

export async function retryJob(jobId, job) {
  try {
    const docId = job.document_id || job.documentId;
    if (docId) {
      await api(`/documents/${docId}/reindex`, { method: 'POST', body: '{}' });
    } else {
      await api(`/jobs/${jobId}/retry`, { method: 'POST', body: '{}' });
    }
    showStatus('Retry queued', 'info');
    trackJob(jobId, { ...job, status: 'queued', progress: 0, error: null });
  } catch (err) {
    showStatus(err.message || 'Retry failed', 'error');
  }
}

export function bindJobs() {
  renderJobs();
}
