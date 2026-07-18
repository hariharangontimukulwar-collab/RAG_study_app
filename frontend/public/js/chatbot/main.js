'use strict';

import { initAuth, bindAuthControls } from './auth.js';
import { applyTheme, bindThemeToggle } from './theme.js';
import { loadModels, bindModelControls } from './models.js';
import { bindUpload } from './upload.js';
import { bindJobs } from './jobs.js';
import { bindLibrary, refreshLibrary } from './library.js';
import { bindSessions } from './sessions.js';
import { bindChat } from './chat.js';
import { bindTools, bindSidebarTabs } from './tools.js';

async function boot() {
  applyTheme();
  bindThemeToggle();
  bindAuthControls();
  bindSidebarTabs();

  const user = await initAuth();
  if (!user) return;

  bindModelControls();
  bindUpload();
  bindJobs();
  bindLibrary();
  bindSessions();
  bindChat();
  bindTools();

  await loadModels();
  await refreshLibrary();
}

document.addEventListener('DOMContentLoaded', () => {
  boot().catch((err) => {
    console.error('Chatbot boot failed', err);
  });
});
