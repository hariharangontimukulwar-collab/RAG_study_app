'use strict';

const { createProxyMiddleware } = require('http-proxy-middleware');
const config = require('../config');
const { requireAuth, issueBackendJwt } = require('../auth');
const { findUserById } = require('../db');

function createRagProxy() {
  const target = config.ragApiUrl;
  const backendPrefix = config.ragApiPrefix.replace(/\/$/, '') || '/api';

  if (!target || target === 'http://localhost:5000') {
    console.warn(
      `[rag-proxy] RAG_API_URL is "${target}". On Render, set it to your backend URL, e.g. https://docmind-backend.onrender.com`
    );
  } else {
    console.log(`[rag-proxy] Proxying /rag-api → ${target}${backendPrefix}`);
  }

  const proxy = createProxyMiddleware({
    target,
    changeOrigin: true,
    // Free-tier cold starts can take 30–60s; give the backend time to wake.
    proxyTimeout: 120000,
    timeout: 120000,
    pathRewrite: (path) => {
      // Express mount strips /rag-api; keep a defensive strip anyway.
      const stripped = path.replace(/^\/rag-api/, '') || '/';
      return `${backendPrefix}${stripped}`;
    },
    on: {
      proxyReq: (proxyReq, req) => {
        if (req.backendJwt) {
          proxyReq.setHeader('Authorization', `Bearer ${req.backendJwt}`);
        }
        // Never forward browser cookies to Flask
        proxyReq.removeHeader('cookie');

        // If a body parser already consumed the stream, re-send JSON/urlencoded bodies.
        if (req.body == null) return;
        if (Buffer.isBuffer(req.body) || typeof req.body === 'string') {
          const bodyData = req.body;
          proxyReq.setHeader('Content-Length', Buffer.byteLength(bodyData));
          proxyReq.write(bodyData);
          return;
        }
        if (typeof req.body === 'object' && Object.keys(req.body).length > 0) {
          const bodyData = JSON.stringify(req.body);
          proxyReq.setHeader('Content-Type', 'application/json');
          proxyReq.setHeader('Content-Length', Buffer.byteLength(bodyData));
          proxyReq.write(bodyData);
        }
      },
      error: (err, _req, res) => {
        console.error('[rag-proxy]', err.message);
        if (res && !res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              error: 'RAG backend unavailable',
              detail: err.message,
              hint: 'Open your backend URL /health. On free Render, wait ~60s for cold start, then retry.',
            })
          );
        }
      },
    },
  });

  return [
    requireAuth,
    async (req, res, next) => {
      try {
        const user = await findUserById(req.session.userId);
        if (!user) {
          return res.status(401).json({ message: 'Authentication required' });
        }
        req.backendJwt = issueBackendJwt(user);
        return next();
      } catch (err) {
        console.error('[rag-proxy jwt]', err.message);
        return res.status(500).json({ message: 'Failed to authorize backend request' });
      }
    },
    proxy,
  ];
}

module.exports = { createRagProxy };
