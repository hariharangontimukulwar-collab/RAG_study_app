'use strict';

const fs = require('fs');
const path = require('path');
const config = require('./config');
const { upsertMigratedUser } = require('./db');

async function migrateUsersJson() {
  const filePath = config.usersJsonPath;
  if (!fs.existsSync(filePath)) {
    console.log('[migrate] No users.json found — skipping');
    return { migrated: 0, skipped: 0 };
  }

  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    console.warn('[migrate] Failed to parse users.json:', err.message);
    return { migrated: 0, skipped: 0, error: err.message };
  }

  if (!Array.isArray(raw)) {
    console.warn('[migrate] users.json is not an array — skipping');
    return { migrated: 0, skipped: 0 };
  }

  let migrated = 0;
  let skipped = 0;

  for (const entry of raw) {
    if (!entry || !entry.email || !entry.password) {
      skipped += 1;
      continue;
    }
    try {
      const result = await upsertMigratedUser({
        email: entry.email,
        passwordHash: entry.password,
        firstName: entry.firstName || null,
        lastName: entry.lastName || null,
        mobile: entry.mobile || null,
        dateOfBirth: entry.dateOfBirth || null,
        age: entry.age || null,
        gender: entry.gender || null,
        profession: entry.profession || null,
        studyField: entry.studyField || null,
        jobRole: entry.jobRole || null,
        otherProfession: entry.otherProfession || null,
      });
      if (result.created) migrated += 1;
      else skipped += 1;
    } catch (err) {
      console.warn('[migrate] Failed for', entry.email, err.message);
      skipped += 1;
    }
  }

  const stamp = path.join(path.dirname(filePath), 'users.json.migrated');
  try {
    fs.renameSync(filePath, stamp);
    console.log(`[migrate] Moved users.json → users.json.migrated (${migrated} migrated, ${skipped} skipped)`);
  } catch (err) {
    console.warn('[migrate] Could not rename users.json:', err.message);
  }

  return { migrated, skipped };
}

module.exports = { migrateUsersJson };
