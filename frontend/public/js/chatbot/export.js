'use strict';

import { api } from './api.js';
import { state, showStatus } from './state.js';

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function downloadText(text, filename, mime) {
  downloadBlob(new Blob([text], { type: mime }), filename);
}

export async function exportMessage({ format, content, messageId, sessionId }) {
  const fmt = String(format || 'md').toLowerCase();

  try {
    const response = await fetch('/rag-api/export', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        format: fmt,
        message_id: messageId,
        session_id: sessionId || state.currentSessionId,
        content,
      }),
    });

    if (response.ok) {
      const type = response.headers.get('content-type') || '';
      if (type.includes('application/json')) {
        const data = await response.json();
        if (data.content != null) {
          downloadText(
            typeof data.content === 'string' ? data.content : JSON.stringify(data.content, null, 2),
            data.filename || `export.${fmt}`,
            data.mime || 'text/plain'
          );
          showStatus(`Exported as ${fmt.toUpperCase()}`, 'success');
          return;
        }
      } else {
        const blob = await response.blob();
        const disposition = response.headers.get('content-disposition') || '';
        const match = disposition.match(/filename="?([^"]+)"?/i);
        downloadBlob(blob, match?.[1] || `export.${fmt}`);
        showStatus(`Exported as ${fmt.toUpperCase()}`, 'success');
        return;
      }
    }
  } catch (err) {
    console.warn('export endpoint failed, using client fallback', err);
  }

  // Client-side fallback
  if (fmt === 'json') {
    downloadText(JSON.stringify({ content, messageId, sessionId }, null, 2), 'export.json', 'application/json');
  } else if (fmt === 'md') {
    downloadText(content, 'export.md', 'text/markdown');
  } else {
    downloadText(content, `export.${fmt}.txt`, 'text/plain');
    showStatus(`${fmt.toUpperCase()} export fell back to text (backend export unavailable)`, 'info');
    return;
  }
  showStatus(`Exported as ${fmt.toUpperCase()}`, 'success');
}

export async function exportSession(format = 'json') {
  if (!state.currentSessionId) {
    showStatus('No active session to export', 'error');
    return;
  }
  const fmt = String(format || 'json').toLowerCase();
  try {
    const response = await fetch(`/rag-api/chat/sessions/${state.currentSessionId}/export.${fmt}`, {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (!response.ok) {
      throw new Error(`Export failed (${response.status})`);
    }
    const blob = await response.blob();
    const disposition = response.headers.get('content-disposition') || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    downloadBlob(blob, match?.[1] || `chat.${fmt}`);
    showStatus(`Session exported as ${fmt.toUpperCase()}`, 'success');
  } catch (err) {
    console.warn(err);
    await exportMessage({
      format: fmt,
      sessionId: state.currentSessionId,
      content: '',
    });
  }
}

export async function submitFeedback(messageId, score) {
  if (!messageId) {
    showStatus('Feedback unavailable for this message', 'info');
    return;
  }
  try {
    await api(`/messages/${messageId}/feedback`, {
      method: 'POST',
      body: JSON.stringify({ message_id: messageId, rating: score, score }),
    });
    showStatus('Thanks for the feedback', 'success');
  } catch (err) {
    try {
      await api('/feedback', {
        method: 'POST',
        body: JSON.stringify({ message_id: messageId, rating: score, score }),
      });
      showStatus('Thanks for the feedback', 'success');
    } catch (fallbackErr) {
      showStatus(fallbackErr.message || 'Could not send feedback', 'error');
    }
  }
}
