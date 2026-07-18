'use strict';

/**
 * Sanitize HTML from marked. DOMPurify is loaded globally from CDN.
 */
export function sanitizeHtml(html) {
  if (window.DOMPurify) {
    return window.DOMPurify.sanitize(html, {
      USE_PROFILES: { html: true },
      ADD_ATTR: ['target', 'rel'],
    });
  }
  // Fallback: strip tags if DOMPurify missing
  const div = document.createElement('div');
  div.textContent = html;
  return div.innerHTML;
}

export function renderMarkdown(text) {
  const raw = window.marked ? window.marked.parse(String(text || '')) : String(text || '');
  return sanitizeHtml(raw);
}

export function setSafeText(el, text) {
  el.textContent = text ?? '';
}

export function setSafeHtml(el, html) {
  el.innerHTML = sanitizeHtml(html);
}
