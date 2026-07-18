'use strict';

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

function bool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function int(value, fallback) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

function url(value, fallback) {
  let v = String(value || fallback || '').trim().replace(/\/$/, '');
  if (v && !/^https?:\/\//i.test(v)) v = `https://${v}`;
  return v;
}

const isProd = process.env.NODE_ENV === 'production';

const config = {
  port: int(process.env.PORT, 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd,
  sessionSecret: process.env.SESSION_SECRET || (isProd ? '' : 'dev-session-secret'),
  jwtSecret: process.env.JWT_SECRET || (isProd ? '' : 'dev-jwt-secret'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '5m',
  jwtIssuer: process.env.JWT_ISSUER || 'docmind-frontend',
  jwtAudience: process.env.JWT_AUDIENCE || 'docmind-backend',
  databaseUrl: process.env.DATABASE_URL || '',
  pgSsl: bool(process.env.PGSSL, false),
  ragApiUrl: url(process.env.RAG_API_URL, 'http://localhost:5000'),
  ragApiPrefix: process.env.RAG_API_PREFIX || '/api',
  sessionCookieSecure: bool(process.env.SESSION_COOKIE_SECURE, isProd),
  sessionCookieName: process.env.SESSION_COOKIE_NAME || 'docmind.sid',
  sessionMaxAgeMs: int(process.env.SESSION_MAX_AGE_MS, 24 * 60 * 60 * 1000),
  resetCodeTtlMs: int(process.env.RESET_CODE_TTL_MS, 15 * 60 * 1000),
  resetMaxAttempts: int(process.env.RESET_MAX_ATTEMPTS, 5),
  rateLimitWindowMs: int(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  rateLimitMax: int(process.env.RATE_LIMIT_MAX, 200),
  authRateLimitMax: int(process.env.AUTH_RATE_LIMIT_MAX, 30),
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: int(process.env.SMTP_PORT, 587),
    secure: bool(process.env.SMTP_SECURE, false),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'DocMind <noreply@localhost>',
  },
  usersJsonPath: path.join(__dirname, '..', 'users.json'),
};

if (isProd && (!config.sessionSecret || !config.jwtSecret)) {
  throw new Error('SESSION_SECRET and JWT_SECRET are required in production');
}

module.exports = config;
