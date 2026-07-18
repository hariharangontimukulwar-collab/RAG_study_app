'use strict';

import { $, escapeHtml } from './state.js';

export function showCitations(citations = []) {
  const drawer = $('citations-drawer');
  if (!drawer) return;

  drawer.replaceChildren();
  if (!citations.length) {
    drawer.classList.remove('open');
    return;
  }

  const heading = document.createElement('h4');
  heading.textContent = 'Sources';
  drawer.appendChild(heading);

  citations.forEach((c, idx) => {
    const card = document.createElement('div');
    card.className = 'citation-card';

    const title = document.createElement('div');
    const doc = c.document || c.filename || c.document_id || `Source ${idx + 1}`;
    const loc = c.location && typeof c.location === 'object' ? c.location : {};
    const locParts = [
      (c.page ?? loc.page) != null ? `p.${c.page ?? loc.page}` : null,
      (c.slide ?? loc.slide) != null ? `slide ${c.slide ?? loc.slide}` : null,
      (c.sheet ?? loc.sheet) != null ? `sheet ${c.sheet ?? loc.sheet}` : null,
      c.heading || loc.kind || null,
    ].filter(Boolean);
    title.innerHTML = `<strong>${escapeHtml(doc)}</strong>${
      locParts.length ? ` · ${escapeHtml(locParts.join(' · '))}` : ''
    }${c.score != null ? ` · score ${escapeHtml(Number(c.score).toFixed(3))}` : ''}`;

    card.appendChild(title);
    if (c.quote) {
      const quote = document.createElement('div');
      quote.className = 'quote';
      quote.textContent = c.quote;
      card.appendChild(quote);
      // Compact pill by default; click to expand and reveal the quote.
      card.classList.add('has-quote');
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.setAttribute('aria-expanded', 'false');
      const toggle = () => {
        const expanded = card.classList.toggle('expanded');
        card.setAttribute('aria-expanded', String(expanded));
      };
      card.addEventListener('click', toggle);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggle();
        }
      });
    }
    drawer.appendChild(card);
  });

  drawer.classList.add('open');
}

export function clearCitations() {
  const drawer = $('citations-drawer');
  if (!drawer) return;
  drawer.replaceChildren();
  drawer.classList.remove('open');
}
