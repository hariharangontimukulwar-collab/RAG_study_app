'use strict';

export const state = {
  user: null,
  selectedModel: '',
  selectedTool: 'ai_chat',
  selectedDocumentIds: new Set(),
  selectedCollectionId: null,
  currentSessionId: null,
  isUploading: false,
  isChatting: false,
  streamController: null,
  jobs: new Map(),
  documents: [],
  collections: [],
  sessions: [],
  retrieval: {
    topK: 8,
    threshold: 0.12,
    hybrid: true,
    rerank: true,
  },
};

export function $(id) {
  return document.getElementById(id);
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function showStatus(message, type = 'info') {
  const host = $('status-messages');
  if (!host) return;
  const el = document.createElement('div');
  el.className = `status-message status-${type}`;
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => el.remove(), 5000);
}

export const ACCEPTED_EXTENSIONS = [
  '.pdf',
  '.docx',
  '.pptx',
  '.xlsx',
  '.txt',
  '.md',
  '.html',
  '.htm',
  '.csv',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.epub',
];

export const ACCEPT_ATTR = ACCEPTED_EXTENSIONS.join(',');
