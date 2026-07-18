'use strict';

/**
 * Consume a fetch Response body as a text/event-stream or raw token stream.
 * Calls onToken(textChunk) and optionally onEvent(parsedJson).
 */
export async function consumeStream(response, { onToken, onEvent, signal } = {}) {
  if (!response.body) {
    const data = await response.json().catch(() => ({}));
    if (data.response || data.content) {
      onToken?.(data.response || data.content);
    }
    onEvent?.(data);
    return data;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let finalPayload = null;

  while (true) {
    if (signal?.aborted) {
      try {
        await reader.cancel();
      } catch (_) {
        /* ignore */
      }
      break;
    }

    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    // SSE-style
    if (buffer.includes('data:')) {
      const parts = buffer.split('\n');
      buffer = parts.pop() || '';
      for (const line of parts) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          const json = JSON.parse(payload);
          const token = json.token || json.delta || json.content || json.text || '';
          if (token) {
            fullText += token;
            onToken?.(token, fullText);
          }
          if (json.response && !token) {
            fullText = json.response;
            onToken?.('', fullText);
          }
          onEvent?.(json);
          if (json.done || json.final || json.type === 'done') {
            finalPayload = json;
            if (json.response && !fullText) {
              fullText = json.response;
              onToken?.('', fullText);
            }
          }
        } catch {
          fullText += payload;
          onToken?.(payload, fullText);
        }
      }
    } else {
      // Raw chunk stream
      fullText += buffer;
      onToken?.(buffer, fullText);
      buffer = '';
    }
  }

  // Flush a trailing SSE line that never got a newline
  if (buffer.trim()) {
    const trimmed = buffer.trim();
    if (trimmed.startsWith('data:')) {
      const payload = trimmed.slice(5).trim();
      try {
        const json = JSON.parse(payload);
        if (json.response) fullText = fullText || json.response;
        else if (json.content) fullText += json.content;
        if (json.done || json.final || json.type === 'done') finalPayload = json;
      } catch {
        if (!trimmed.includes('data:')) fullText += buffer;
      }
    } else {
      fullText += buffer;
      onToken?.(buffer, fullText);
    }
  }

  return { response: fullText, ...(finalPayload || {}) };
}
