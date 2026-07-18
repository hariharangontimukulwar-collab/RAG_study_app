/**
 * Lightweight end-to-end smoke against a running frontend (+ proxied backend).
 * Usage: node tests/e2e/smoke.mjs
 * Requires: frontend on http://localhost:3000 and backend reachable via /rag-api
 */

const BASE = process.env.SMOKE_BASE_URL || 'http://localhost:3000';
const email = `smoke_${Date.now()}@example.com`;
const password = 'Test1234';

async function req(path, options = {}) {
  const response = await fetch(`${BASE}${path}`, {
    redirect: 'manual',
    ...options,
    headers: {
      ...(options.body && !(options.body instanceof FormData)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(options.headers || {}),
    },
  });
  const setCookie = response.headers.getSetCookie?.() || [];
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { response, json, text, setCookie };
}

function cookieHeader(setCookie) {
  return setCookie.map((value) => value.split(';')[0]).join('; ');
}

async function main() {
  console.log('Smoke base:', BASE);

  const health = await req('/health');
  if (!health.response.ok) throw new Error('Frontend health failed');

  const signup = await req('/signup', {
    method: 'POST',
    body: JSON.stringify({
      firstName: 'Smoke',
      lastName: 'Tester',
      email,
      password,
      confirmPassword: password,
      age: 21,
      gender: 'other',
      profession: 'student',
      studyField: 'CS',
    }),
  });
  if (![200, 201].includes(signup.response.status) && signup.response.status !== 400) {
    throw new Error(`Signup unexpected status ${signup.response.status}: ${signup.text}`);
  }

  const login = await req('/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  if (!login.response.ok) throw new Error(`Login failed: ${login.text}`);
  const cookie = cookieHeader(login.setCookie);
  if (!cookie) throw new Error('Login did not set a session cookie');

  const me = await req('/api/me', { headers: { Cookie: cookie } });
  if (!me.response.ok) throw new Error(` /api/me failed: ${me.text}`);

  const models = await req('/rag-api/models', { headers: { Cookie: cookie } });
  if (!models.response.ok) throw new Error(`/rag-api/models failed: ${models.text}`);

  console.log('Smoke OK for', email);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
