'use strict';

const session = require('express-session');
const config = require('./config');
const { getPool, isDbAvailable } = require('./db');

function createSessionMiddleware() {
  /** @type {session.Store | undefined} */
  let store;

  if (isDbAvailable() && getPool()) {
    const pgSession = require('connect-pg-simple')(session);
    store = new pgSession({
      pool: getPool(),
      tableName: 'frontend_session',
      createTableIfMissing: true,
    });
    console.log('[session] Using connect-pg-simple store');
  } else {
    console.warn('[session] Using MemoryStore (development fallback)');
  }

  return session({
    name: config.sessionCookieName,
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    store,
    cookie: {
      httpOnly: true,
      secure: config.sessionCookieSecure,
      sameSite: 'lax',
      maxAge: config.sessionMaxAgeMs,
    },
  });
}

module.exports = { createSessionMiddleware };
