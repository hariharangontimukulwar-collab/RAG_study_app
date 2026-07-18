'use strict';

const { Pool } = require('pg');
const { v4: uuidv4 } = require('uuid');
const config = require('./config');

/** @type {import('pg').Pool | null} */
let pool = null;
let dbAvailable = false;
/** In-memory fallback store when Postgres is unreachable (development only). */
const memoryUsers = new Map();

async function initDb() {
  if (!config.databaseUrl) {
    console.warn('[db] DATABASE_URL not set — using in-memory user store');
    dbAvailable = false;
    return { pool: null, dbAvailable: false };
  }

  try {
    pool = new Pool({
      connectionString: config.databaseUrl,
      ssl: config.pgSsl ? { rejectUnauthorized: false } : false,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });
    await pool.query('SELECT 1');
    await ensureSchema();
    dbAvailable = true;
    console.log('[db] PostgreSQL connected');
  } catch (err) {
    console.warn('[db] PostgreSQL unavailable, using in-memory fallback:', err.message);
    if (pool) {
      try {
        await pool.end();
      } catch (_) {
        /* ignore */
      }
    }
    pool = null;
    dbAvailable = false;
  }

  return { pool, dbAvailable };
}

async function ensureSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS frontend_users (
      id UUID PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      first_name TEXT,
      last_name TEXT,
      mobile TEXT,
      date_of_birth TEXT,
      age INTEGER,
      gender TEXT,
      profession TEXT,
      study_field TEXT,
      job_role TEXT,
      other_profession TEXT,
      reset_code_hash TEXT,
      reset_code_expires TIMESTAMPTZ,
      reset_attempts INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    firstName: row.first_name ?? row.firstName,
    lastName: row.last_name ?? row.lastName,
    mobile: row.mobile,
    dateOfBirth: row.date_of_birth ?? row.dateOfBirth,
    age: row.age,
    gender: row.gender,
    profession: row.profession,
    studyField: row.study_field ?? row.studyField,
    jobRole: row.job_role ?? row.jobRole,
    otherProfession: row.other_profession ?? row.otherProfession,
  };
}

function rowFromMemory(user) {
  return {
    id: user.id,
    email: user.email,
    password_hash: user.passwordHash,
    first_name: user.firstName,
    last_name: user.lastName,
    mobile: user.mobile,
    date_of_birth: user.dateOfBirth,
    age: user.age,
    gender: user.gender,
    profession: user.profession,
    study_field: user.studyField,
    job_role: user.jobRole,
    other_profession: user.otherProfession,
    reset_code_hash: user.resetCodeHash,
    reset_code_expires: user.resetCodeExpires,
    reset_attempts: user.resetAttempts || 0,
  };
}

async function findUserByEmail(email) {
  const normalized = String(email || '').toLowerCase().trim();
  if (!normalized) return null;

  if (dbAvailable && pool) {
    const { rows } = await pool.query(
      'SELECT * FROM frontend_users WHERE lower(email) = $1 LIMIT 1',
      [normalized]
    );
    return rows[0] || null;
  }

  for (const user of memoryUsers.values()) {
    if (user.email === normalized) return rowFromMemory(user);
  }
  return null;
}

async function findUserById(id) {
  if (!id) return null;
  if (dbAvailable && pool) {
    const { rows } = await pool.query('SELECT * FROM frontend_users WHERE id = $1 LIMIT 1', [id]);
    return rows[0] || null;
  }
  const user = memoryUsers.get(id);
  return user ? rowFromMemory(user) : null;
}

async function createUser(data) {
  const id = uuidv4();
  const email = String(data.email).toLowerCase().trim();

  if (dbAvailable && pool) {
    const { rows } = await pool.query(
      `INSERT INTO frontend_users (
        id, email, password_hash, first_name, last_name, mobile,
        date_of_birth, age, gender, profession, study_field, job_role, other_profession
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
      RETURNING *`,
      [
        id,
        email,
        data.passwordHash,
        data.firstName || null,
        data.lastName || null,
        data.mobile || null,
        data.dateOfBirth || null,
        data.age ? parseInt(data.age, 10) : null,
        data.gender || null,
        data.profession || null,
        data.studyField || null,
        data.jobRole || null,
        data.otherProfession || null,
      ]
    );
    return rows[0];
  }

  const user = {
    id,
    email,
    passwordHash: data.passwordHash,
    firstName: data.firstName || null,
    lastName: data.lastName || null,
    mobile: data.mobile || null,
    dateOfBirth: data.dateOfBirth || null,
    age: data.age ? parseInt(data.age, 10) : null,
    gender: data.gender || null,
    profession: data.profession || null,
    studyField: data.studyField || null,
    jobRole: data.jobRole || null,
    otherProfession: data.otherProfession || null,
    resetCodeHash: null,
    resetCodeExpires: null,
    resetAttempts: 0,
  };
  memoryUsers.set(id, user);
  return rowFromMemory(user);
}

async function updateUserProfile(userId, fields) {
  if (dbAvailable && pool) {
    const { rows } = await pool.query(
      `UPDATE frontend_users SET
        first_name = COALESCE($2, first_name),
        last_name = COALESCE($3, last_name),
        mobile = COALESCE($4, mobile),
        date_of_birth = COALESCE($5, date_of_birth),
        age = COALESCE($6, age),
        gender = COALESCE($7, gender),
        profession = COALESCE($8, profession),
        study_field = $9,
        job_role = $10,
        other_profession = $11,
        updated_at = NOW()
      WHERE id = $1
      RETURNING *`,
      [
        userId,
        fields.firstName || null,
        fields.lastName || null,
        fields.mobile || null,
        fields.dateOfBirth || null,
        fields.age ? parseInt(fields.age, 10) : null,
        fields.gender || null,
        fields.profession || null,
        fields.profession === 'student' ? fields.studyField || null : null,
        fields.profession === 'employee' ? fields.jobRole || null : null,
        fields.profession === 'other' ? fields.otherProfession || null : null,
      ]
    );
    return rows[0] || null;
  }

  const existing = memoryUsers.get(userId);
  if (!existing) return null;
  Object.assign(existing, {
    firstName: fields.firstName || existing.firstName,
    lastName: fields.lastName || existing.lastName,
    mobile: fields.mobile || existing.mobile,
    dateOfBirth: fields.dateOfBirth || existing.dateOfBirth,
    age: fields.age ? parseInt(fields.age, 10) : existing.age,
    gender: fields.gender || existing.gender,
    profession: fields.profession || existing.profession,
    studyField: fields.profession === 'student' ? fields.studyField : null,
    jobRole: fields.profession === 'employee' ? fields.jobRole : null,
    otherProfession: fields.profession === 'other' ? fields.otherProfession : null,
  });
  return rowFromMemory(existing);
}

async function updatePassword(userId, passwordHash) {
  if (dbAvailable && pool) {
    await pool.query(
      `UPDATE frontend_users SET
        password_hash = $2,
        reset_code_hash = NULL,
        reset_code_expires = NULL,
        reset_attempts = 0,
        updated_at = NOW()
      WHERE id = $1`,
      [userId, passwordHash]
    );
    return;
  }
  const existing = memoryUsers.get(userId);
  if (existing) {
    existing.passwordHash = passwordHash;
    existing.resetCodeHash = null;
    existing.resetCodeExpires = null;
    existing.resetAttempts = 0;
  }
}

async function setResetCode(userId, codeHash, expiresAt) {
  if (dbAvailable && pool) {
    await pool.query(
      `UPDATE frontend_users SET
        reset_code_hash = $2,
        reset_code_expires = $3,
        reset_attempts = 0,
        updated_at = NOW()
      WHERE id = $1`,
      [userId, codeHash, expiresAt]
    );
    return;
  }
  const existing = memoryUsers.get(userId);
  if (existing) {
    existing.resetCodeHash = codeHash;
    existing.resetCodeExpires = expiresAt;
    existing.resetAttempts = 0;
  }
}

async function bumpResetAttempts(userId) {
  if (dbAvailable && pool) {
    const { rows } = await pool.query(
      `UPDATE frontend_users SET reset_attempts = reset_attempts + 1, updated_at = NOW()
       WHERE id = $1 RETURNING reset_attempts`,
      [userId]
    );
    return rows[0]?.reset_attempts || 0;
  }
  const existing = memoryUsers.get(userId);
  if (!existing) return 0;
  existing.resetAttempts = (existing.resetAttempts || 0) + 1;
  return existing.resetAttempts;
}

async function clearResetCode(userId) {
  if (dbAvailable && pool) {
    await pool.query(
      `UPDATE frontend_users SET
        reset_code_hash = NULL,
        reset_code_expires = NULL,
        reset_attempts = 0,
        updated_at = NOW()
      WHERE id = $1`,
      [userId]
    );
    return;
  }
  const existing = memoryUsers.get(userId);
  if (existing) {
    existing.resetCodeHash = null;
    existing.resetCodeExpires = null;
    existing.resetAttempts = 0;
  }
}

/**
 * Insert migrated users without overwriting existing emails.
 */
async function upsertMigratedUser(data) {
  const existing = await findUserByEmail(data.email);
  if (existing) return { created: false, user: existing };

  const created = await createUser(data);
  return { created: true, user: created };
}

function getPool() {
  return pool;
}

function isDbAvailable() {
  return dbAvailable;
}

function getMemoryUsers() {
  return memoryUsers;
}

module.exports = {
  initDb,
  getPool,
  isDbAvailable,
  getMemoryUsers,
  publicUser,
  findUserByEmail,
  findUserById,
  createUser,
  updateUserProfile,
  updatePassword,
  setResetCode,
  bumpResetAttempts,
  clearResetCode,
  upsertMigratedUser,
};
