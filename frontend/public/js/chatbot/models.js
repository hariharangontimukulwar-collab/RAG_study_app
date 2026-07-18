'use strict';

import { api } from './api.js';
import { state, $, showStatus } from './state.js';

export async function loadModels() {
  const select = $('model-select');
  if (!select) return;
  try {
    const data = await api('/models');
    const models = data.models || [];
    select.replaceChildren();
    if (!models.length) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'No models available';
      select.appendChild(opt);
      showStatus('Backend returned no models. Check GROQ_API_KEY on Render.', 'error');
      return;
    }
    models.forEach((model) => {
      const opt = document.createElement('option');
      opt.value = model;
      opt.textContent = model;
      select.appendChild(opt);
    });
    state.selectedModel = models[0];
    select.value = state.selectedModel;
    if (data.llm_auth === false) {
      showStatus('Models loaded, but no LLM API key is configured on the backend.', 'error');
    }
  } catch (err) {
    console.error(err);
    select.replaceChildren();
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Backend unavailable — retry';
    select.appendChild(opt);
    const detail = err?.data?.detail || err.message || 'unknown error';
    showStatus(
      `Failed to load AI models (${detail}). Wake the backend (/health), confirm RAG_API_URL, then refresh.`,
      'error'
    );
  }
}

export function bindModelControls() {
  const modelSelect = $('model-select');
  const toolSelect = $('tool-select');
  if (modelSelect) {
    modelSelect.addEventListener('change', (e) => {
      state.selectedModel = e.target.value;
    });
  }
  if (toolSelect) {
    toolSelect.addEventListener('change', (e) => {
      state.selectedTool = e.target.value;
    });
  }

  const topK = $('setting-topk');
  const threshold = $('setting-threshold');
  const hybrid = $('setting-hybrid');
  const rerank = $('setting-rerank');

  const sync = () => {
    if (topK) state.retrieval.topK = Number(topK.value) || 8;
    if (threshold) state.retrieval.threshold = Number(threshold.value) || 0.12;
    if (hybrid) state.retrieval.hybrid = hybrid.checked;
    if (rerank) state.retrieval.rerank = rerank.checked;
  };
  [topK, threshold, hybrid, rerank].forEach((el) => {
    if (el) el.addEventListener('change', sync);
  });
}
