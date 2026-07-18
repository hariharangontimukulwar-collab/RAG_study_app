'use strict';

import { state, $, escapeHtml, showStatus } from './state.js';
import { renderMarkdown } from './sanitize.js';
import { parseExamPapers, formatExamPapers } from './exam.js';
import { showCitations, clearCitations } from './citations.js';
import { consumeStream } from './streaming.js';
import { createSession, refreshSessions } from './sessions.js';
import { exportMessage, submitFeedback } from './export.js';

export function clearMessages(showWelcome = true) {
  const chatMessages = $('chat-messages');
  if (!chatMessages) return;
  chatMessages.replaceChildren();
  clearCitations();
  if (showWelcome) {
    const welcome = document.createElement('div');
    welcome.className = 'welcome-message';
    welcome.innerHTML = `
      <h3><i class="fas fa-graduation-cap"></i> Welcome to your AI Study Assistant!</h3>
      <p>Upload mixed study materials and ask grounded questions with citations.</p>
      <ul>
        <li>Multi-format upload with progress tracking</li>
        <li>Document library &amp; collections</li>
        <li>Streaming answers with stop control</li>
        <li>Exam papers, flashcards, exports</li>
      </ul>
    `;
    chatMessages.appendChild(welcome);
  }
}

export function loadSessionMessages(messages) {
  const chatMessages = $('chat-messages');
  if (!chatMessages) return;
  messages.forEach((m) => {
    addMessage(m.content || m.text || '', m.role === 'user' ? 'user' : 'bot', {
      agent: m.tool || m.agent,
      citations: m.citations,
      messageId: m.id,
      latencyMs: m.latency_ms,
      skipActions: false,
    });
  });
}

function removeWelcome() {
  const welcome = $('chat-messages')?.querySelector('.welcome-message');
  if (welcome) welcome.remove();
}

export function addThinkingIndicator() {
  const chatMessages = $('chat-messages');
  const thinkingDiv = document.createElement('div');
  thinkingDiv.className = 'thinking';
  const label = document.createElement('span');
  label.textContent = 'AI is thinking';
  const dots = document.createElement('div');
  dots.className = 'thinking-dots';
  for (let i = 0; i < 3; i += 1) {
    const d = document.createElement('div');
    d.className = 'thinking-dot';
    dots.appendChild(d);
  }
  thinkingDiv.append(label, dots);
  chatMessages.appendChild(thinkingDiv);
  chatMessages.scrollTop = chatMessages.scrollHeight;
  return thinkingDiv;
}

function updateChatUI(chatting) {
  const sendButton = $('send-button');
  const stopButton = $('stop-button');
  const chatInput = $('chat-input');
  state.isChatting = chatting;
  if (sendButton) sendButton.disabled = chatting;
  if (chatInput) {
    chatInput.disabled = chatting;
    chatInput.placeholder = chatting
      ? 'AI is processing your message...'
      : 'Ask me anything about your study materials...';
  }
  if (stopButton) {
    stopButton.classList.toggle('visible', chatting);
    if (sendButton) sendButton.style.display = chatting ? 'none' : 'flex';
  }
  if (!chatting && sendButton) {
    sendButton.innerHTML = '<i class="fas fa-paper-plane"></i>';
    chatInput?.focus();
  }
  if (chatting && sendButton) {
    sendButton.innerHTML = '<div class="loading-spinner"></div>';
  }
}

export function addMessage(content, type, info = {}) {
  const chatMessages = $('chat-messages');
  if (!chatMessages) return null;
  removeWelcome();

  const messageDiv = document.createElement('div');
  messageDiv.className = `message ${type}-message`;
  if (info.messageId) messageDiv.dataset.messageId = info.messageId;

  const contentDiv = document.createElement('div');
  contentDiv.className = 'message-content';

  if (type === 'bot') {
    const papers = parseExamPapers(content);
    if (papers) {
      contentDiv.innerHTML = formatExamPapers(papers);
    } else {
      contentDiv.innerHTML = renderMarkdown(content);
    }
  } else {
    contentDiv.textContent = content;
  }
  messageDiv.appendChild(contentDiv);

  if (info.agent || info.subtool || info.tool || info.source || info.latencyMs != null) {
    const meta = document.createElement('div');
    meta.className = 'message-info';
    const parts = [];
    if (info.agent) parts.push(`Agent: ${info.agent}`);
    if (info.subtool) parts.push(`Subtool: ${info.subtool}`);
    if (info.tool) parts.push(`Tool: ${info.tool}`);
    if (info.source) parts.push(`Source: ${info.source}`);
    if (info.latencyMs != null) parts.push(`Latency: ${info.latencyMs}ms`);
    meta.textContent = parts.join(' · ');
    messageDiv.appendChild(meta);
  }

  if (type === 'bot' && !info.skipActions) {
    const actions = document.createElement('div');
    actions.className = 'message-actions';

    const up = document.createElement('button');
    up.className = 'feedback-btn';
    up.type = 'button';
    up.innerHTML = '<i class="fas fa-thumbs-up"></i>';
    up.title = 'Helpful';
    up.addEventListener('click', () => submitFeedback(messageDiv.dataset.messageId, 1));

    const down = document.createElement('button');
    down.className = 'feedback-btn';
    down.type = 'button';
    down.innerHTML = '<i class="fas fa-thumbs-down"></i>';
    down.title = 'Not helpful';
    down.addEventListener('click', () => submitFeedback(messageDiv.dataset.messageId, -1));

    ['md', 'json', 'pdf', 'docx'].forEach((fmt) => {
      const btn = document.createElement('button');
      btn.className = 'export-btn';
      btn.type = 'button';
      btn.textContent = fmt.toUpperCase();
      btn.addEventListener('click', () =>
        exportMessage({
          format: fmt,
          content,
          messageId: messageDiv.dataset.messageId,
          sessionId: state.currentSessionId,
        })
      );
      actions.appendChild(btn);
    });

    actions.prepend(up, down);
    messageDiv.appendChild(actions);
  }

  if (info.error) {
    messageDiv.style.background = '#ffebee';
    messageDiv.style.borderColor = '#f44336';
    messageDiv.style.color = '#d32f2f';
  }

  if (info.citations?.length) {
    showCitations(info.citations);
  }

  chatMessages.appendChild(messageDiv);
  chatMessages.scrollTop = chatMessages.scrollHeight;
  return messageDiv;
}

function buildChatPayload(query) {
  return {
    query,
    message: query,
    model: state.selectedModel,
    tool: state.selectedTool,
    session_id: state.currentSessionId,
    document_ids: [...state.selectedDocumentIds],
    collection_id: state.selectedCollectionId,
    stream: true,
    retrieval: state.retrieval,
  };
}

export async function sendMessage() {
  const chatInput = $('chat-input');
  const message = chatInput?.value.trim();
  if (!message || state.isChatting) return;

  // Update UI immediately so a slow/failed session create cannot "swallow" the send.
  updateChatUI(true);
  addMessage(message, 'user');
  chatInput.value = '';
  chatInput.style.height = 'auto';
  clearCitations();

  if (!state.currentSessionId) {
    try {
      await createSession({ clearChat: false });
    } catch (err) {
      console.warn('session create skipped', err);
    }
  }

  const thinking = addThinkingIndicator();
  const controller = new AbortController();
  state.streamController = controller;

  let botDiv = null;
  let assembled = '';

  try {
    const response = await fetch('/rag-api/chat/stream', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
      },
      body: JSON.stringify(buildChatPayload(message)),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error || errData.message || `Chat failed (${response.status})`);
    }

    const contentType = response.headers.get('content-type') || '';
    thinking.remove();

    if (contentType.includes('application/json') && !contentType.includes('event-stream')) {
      const result = await response.json();
      botDiv = addMessage(result.response || result.content || result.message || '', 'bot', {
        agent: result.agent,
        subtool: result.subtool,
        tool: result.tool || state.selectedTool,
        source: result.source,
        citations: result.citations || [],
        messageId: result.message_id || result.id,
        latencyMs: result.latency_ms,
      });
    } else {
      botDiv = addMessage('', 'bot', { tool: state.selectedTool, skipActions: true });
      const contentEl = botDiv.querySelector('.message-content');

      const final = await consumeStream(response, {
        signal: controller.signal,
        onToken: (_chunk, full) => {
          assembled = full;
          const papers = parseExamPapers(assembled);
          if (papers) contentEl.innerHTML = formatExamPapers(papers);
          else contentEl.innerHTML = renderMarkdown(assembled);
          $('chat-messages').scrollTop = $('chat-messages').scrollHeight;
        },
        onEvent: (evt) => {
          if (evt.citations) showCitations(evt.citations);
          if (evt.message_id && botDiv) botDiv.dataset.messageId = evt.message_id;
          if (evt.session_id) state.currentSessionId = evt.session_id;
        },
      });

      // Re-render actions after stream completes
      const finalText = (final.response || assembled || '').trim();
      botDiv.remove();
      if (!finalText) {
        addMessage(
          'No answer text was returned. If you asked about a document, open Library and confirm it is Ready, then try again.',
          'bot',
          { error: true, tool: state.selectedTool, citations: final.citations || [] }
        );
      } else {
        const looksLikeProviderError = /credits|license|permission-denied|api key|unauthorized|403/i.test(finalText);
        addMessage(finalText, 'bot', {
          tool: state.selectedTool,
          citations: final.citations || [],
          messageId: final.message_id,
          latencyMs: final.latency_ms,
          agent: final.agent,
          source: final.source,
          error: looksLikeProviderError,
        });
      }
    }

    await refreshSessions();
  } catch (err) {
    thinking.remove();
    if (err.name === 'AbortError') {
      if (assembled) {
        addMessage(assembled + '\n\n*[generation stopped]*', 'bot', { tool: state.selectedTool });
      } else {
        showStatus('Generation stopped', 'info');
      }
    } else {
      console.error(err);
      addMessage(err.message || 'Failed to reach the AI service.', 'bot', { error: true });
    }
  } finally {
    state.streamController = null;
    updateChatUI(false);
  }
}

export function stopGeneration() {
  if (state.streamController) {
    state.streamController.abort();
    state.streamController = null;
  }
  // Best-effort notify backend
  if (state.currentSessionId) {
    fetch('/rag-api/chat/stop', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: state.currentSessionId }),
    }).catch(() => {});
  }
}

export function bindChat() {
  const chatInput = $('chat-input');
  const sendButton = $('send-button');
  const stopButton = $('stop-button');

  chatInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  chatInput?.addEventListener('input', () => {
    chatInput.style.height = 'auto';
    chatInput.style.height = `${Math.min(chatInput.scrollHeight, 120)}px`;
  });
  sendButton?.addEventListener('click', sendMessage);
  stopButton?.addEventListener('click', stopGeneration);
}

void escapeHtml;
