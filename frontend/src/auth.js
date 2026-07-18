'use strict';

const jwt = require('jsonwebtoken');
const config = require('./config');
const { publicUser } = require('./db');

function issueBackendJwt(userRow) {
  const user = userRow.id ? publicUser(userRow) : userRow;
  const displayName = [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.email;

  return jwt.sign(
    {
      sub: String(user.id),
      email: user.email,
      name: displayName,
    },
    config.jwtSecret,
    {
      expiresIn: config.jwtExpiresIn,
      issuer: config.jwtIssuer,
      audience: config.jwtAudience,
    }
  );
}

function requireAuth(req, res, next) {
  if (req.session && req.session.userId) {
    return next();
  }
  if (req.accepts('html') && req.method === 'GET') {
    return res.redirect('/login');
  }
  return res.status(401).json({ message: 'Authentication required' });
}

function attachSessionUser(req, _res, next) {
  if (req.session && req.session.user) {
    req.user = req.session.user;
  }
  next();
}

module.exports = {
  issueBackendJwt,
  requireAuth,
  attachSessionUser,
};
