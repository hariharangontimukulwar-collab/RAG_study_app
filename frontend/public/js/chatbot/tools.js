'use strict';

import { api } from './api.js';
import { state, $, escapeHtml, showStatus } from './state.js';
import { renderMarkdown } from './sanitize.js';
import { exportSession } from './export.js';

function openModal(id) {
  $(id)?.classList.add('open');
}

function closeModal(id) {
  $(id)?.classList.remove('open');
}

export async function generateFlashcards() {
  const docIds = [...state.selectedDocumentIds];
  if (!docIds.length && !state.selectedCollectionId) {
    showStatus('Select documents or a collection first.', 'error');
    return;
  }
  try {
    const data = await api('/tools/flashcards', {
      method: 'POST',
      body: JSON.stringify({
        document_ids: docIds,
        collection_id: state.selectedCollectionId,
        count: 10,
      }),
    });
    const cards = data.flashcards || data.cards || [];
    const host = $('flashcard-results');
    if (!host) return;
    host.replaceChildren();
    cards.forEach((card) => {
      const el = document.createElement('div');
      el.className = 'flashcard';
      const front = document.createElement('div');
      front.innerHTML = `<strong>Q:</strong> `;
      front.append(document.createTextNode(card.front || card.question || ''));
      const back = document.createElement('div');
      back.className = 'back';
      back.innerHTML = `<strong>A:</strong> `;
      back.append(document.createTextNode(card.back || card.answer || ''));
      el.append(front, back);
      host.appendChild(el);
    });
    openModal('flashcard-modal');
  } catch (err) {
    showStatus(err.message || 'Flashcard generation failed', 'error');
  }
}

export async function compareDocuments() {
  const docIds = [...state.selectedDocumentIds];
  if (docIds.length < 2) {
    showStatus('Select at least two documents to compare.', 'error');
    return;
  }
  try {
    const data = await api('/tools/compare', {
      method: 'POST',
      body: JSON.stringify({ document_ids: docIds.slice(0, 4) }),
    });
    const host = $('compare-results');
    if (!host) return;
    const text = data.comparison || data.result || data.response || JSON.stringify(data, null, 2);
    host.innerHTML = renderMarkdown(text);
    openModal('compare-modal');
  } catch (err) {
    showStatus(err.message || 'Compare failed', 'error');
  }
}

export function bindTools() {
  $('flashcards-btn')?.addEventListener('click', generateFlashcards);
  $('compare-btn')?.addEventListener('click', compareDocuments);
  $('flashcards-btn-header')?.addEventListener('click', generateFlashcards);
  $('compare-btn-header')?.addEventListener('click', compareDocuments);
  $('export-session-json')?.addEventListener('click', () => exportSession('json'));
  $('export-session-md')?.addEventListener('click', () => exportSession('md'));
  $('export-session-pdf')?.addEventListener('click', () => exportSession('pdf'));
  $('export-session-docx')?.addEventListener('click', () => exportSession('docx'));

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
  });
}

export function bindSidebarTabs() {
  const tabs = document.querySelectorAll('.sidebar-tab');
  const panels = document.querySelectorAll('.panel-section');
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.getAttribute('data-panel');
      tabs.forEach((t) => t.classList.toggle('active', t === tab));
      panels.forEach((p) => p.classList.toggle('active', p.id === target));
    });
  });
}

void escapeHtml;
