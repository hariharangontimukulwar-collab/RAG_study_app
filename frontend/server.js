'use strict';

const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');

const config = require('./src/config');
const { initDb } = require('./src/db');
const { migrateUsersJson } = require('./src/migrateUsers');
const { createSessionMiddleware } = require('./src/session');
const { createHelmet, createGeneralLimiter } = require('./src/middleware');
const { requireAuth, attachSessionUser } = require('./src/auth');
const authRoutes = require('./src/routes/auth');
const profileRoutes = require('./src/routes/profile');
const { createRagProxy } = require('./src/routes/proxy');

async function bootstrap() {
  await initDb();
  try {
    await migrateUsersJson();
  } catch (err) {
    console.warn('[bootstrap] user migration warning:', err.message);
  }

  const app = express();

  app.set('trust proxy', 1);
  app.use(createHelmet());
  app.use(createGeneralLimiter());
  app.use(cookieParser());
  app.use(createSessionMiddleware());
  app.use(attachSessionUser);

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'docmind-frontend' });
  });

  // Proxy MUST be mounted before JSON body parsers so chat/stream POSTs
  // keep an intact request stream (express.json would otherwise hang them).
  app.use('/rag-api', ...createRagProxy());

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Auth + profile API routes (before static)
  app.use(authRoutes);
  app.use(profileRoutes);

  // Protected HTML pages
  const sendPublic = (file) => (req, res) => {
    res.sendFile(path.join(__dirname, 'public', file));
  };

  app.get('/', (req, res) => {
    if (req.session && req.session.userId) {
      return res.redirect('/home');
    }
    return res.sendFile(path.join(__dirname, 'public', 'login.html'));
  });

  app.get('/login', sendPublic('login.html'));
  app.get('/signup', sendPublic('signup.html'));
  app.get('/forgot-password', sendPublic('forgot.html'));
  app.get('/reset-password', (req, res) => {
    if (!req.session || !req.session.resetVerified) {
      return res.redirect('/forgot-password');
    }
    return res.sendFile(path.join(__dirname, 'public', 'reset.html'));
  });

  app.get('/home', requireAuth, sendPublic('home.html'));
  app.get('/profile', requireAuth, sendPublic('profile.html'));
  app.get('/chatbot', requireAuth, sendPublic('chatbot.html'));

  app.use(express.static(path.join(__dirname, 'public'), { index: false }));

  app.use((err, _req, res, _next) => {
    console.error('[error]', err);
    const status = err.status || err.statusCode || 500;
    res.status(status).json({
      message: status === 500 ? 'Internal server error' : err.message || 'Request failed',
    });
  });

  app.listen(config.port, () => {
    console.log(`DocMind frontend listening on http://localhost:${config.port}`);
    console.log(`[config] RAG_API_URL=${config.ragApiUrl} prefix=${config.ragApiPrefix}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start frontend:', err);
  process.exit(1);
});
