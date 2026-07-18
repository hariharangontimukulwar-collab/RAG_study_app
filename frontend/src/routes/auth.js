'use strict';

const express = require('express');
const multer = require('multer');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const config = require('../config');
const {
  findUserByEmail,
  createUser,
  publicUser,
  setResetCode,
  bumpResetAttempts,
  clearResetCode,
  updatePassword,
  findUserById,
} = require('../db');
const { sendResetCode } = require('../mail');
const { createAuthLimiter } = require('../middleware');

const upload = multer({ storage: multer.memoryStorage() });
const router = express.Router();
const authLimiter = createAuthLimiter();

function setSessionUser(req, userRow) {
  const profile = publicUser(userRow);
  req.session.userId = profile.id;
  req.session.user = profile;
}

router.post('/signup', authLimiter, upload.none(), async (req, res) => {
  try {
    const {
      firstName,
      lastName,
      mobile,
      email,
      dateOfBirth,
      age,
      gender,
      profession,
      studyField,
      jobRole,
      otherProfession,
      password,
      confirmPassword,
    } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ message: 'Passwords do not match' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }

    const existing = await findUserByEmail(email);
    if (existing) {
      return res.status(400).json({ message: 'User already exists' });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await createUser({
      email,
      passwordHash,
      firstName,
      lastName,
      mobile,
      dateOfBirth,
      age,
      gender,
      profession,
      studyField: profession === 'student' ? studyField : undefined,
      jobRole: profession === 'employee' ? jobRole : undefined,
      otherProfession: profession === 'other' ? otherProfession : undefined,
    });

    res.json({ message: 'Signup successful', user: publicUser(user) });
  } catch (err) {
    console.error('[signup]', err.message);
    res.status(500).json({ message: 'Error creating account. Please try again.' });
  }
});

router.post('/login', authLimiter, upload.none(), async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const user = await findUserByEmail(email);
    if (!user) {
      return res.status(401).json({ message: "Account doesn't exist" });
    }

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      return res.status(401).json({ message: 'Invalid password' });
    }

    setSessionUser(req, user);
    req.session.save((err) => {
      if (err) {
        console.error('[login] session save', err.message);
        return res.status(500).json({ message: 'Could not create session' });
      }
      return res.json({ message: 'Login successful', user: publicUser(user) });
    });
  } catch (err) {
    console.error('[login]', err.message);
    res.status(500).json({ message: 'Error during login. Please try again.' });
  }
});

router.post('/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      console.error('[logout]', err.message);
      return res.status(500).json({ message: 'Logout failed' });
    }
    res.clearCookie(config.sessionCookieName);
    return res.json({ message: 'Logout successful' });
  });
});

router.get('/api/me', (req, res) => {
  if (!req.session || !req.session.userId) {
    return res.status(401).json({ message: 'Not authenticated' });
  }
  return res.json({ user: req.session.user });
});

router.post('/api/check-email', authLimiter, async (req, res) => {
  try {
    const email = String(req.body.email || '').toLowerCase().trim();
    if (!email) {
      return res.status(400).json({ message: 'Email is required' });
    }

    const user = await findUserByEmail(email);
    // Avoid account enumeration: same response shape whether or not user exists.
    if (!user) {
      return res.json({
        success: true,
        message: 'If that email is registered, a reset code has been sent',
      });
    }

    const code = String(crypto.randomInt(100000, 999999));
    const codeHash = await bcrypt.hash(code, 10);
    const expires = new Date(Date.now() + config.resetCodeTtlMs);
    await setResetCode(user.id, codeHash, expires);
    await sendResetCode(user.email, code);

    req.session.resetEmail = user.email;
    req.session.resetUserId = user.id;
    req.session.resetVerified = false;

    res.json({
      success: true,
      message: 'If that email is registered, a reset code has been sent',
    });
  } catch (err) {
    console.error('[check-email]', err.message);
    res.status(500).json({ message: 'Error sending passcode. Please try again.' });
  }
});

router.post('/api/verify-passcode', authLimiter, async (req, res) => {
  try {
    const passcode = String(req.body.passcode || '').trim();
    const sessionEmail = String(req.session.resetEmail || '')
      .toLowerCase()
      .trim();
    const bodyEmail = String(req.body.email || '')
      .toLowerCase()
      .trim();
    const email = sessionEmail || bodyEmail;

    if (!email) {
      return res.status(400).json({ message: 'Email is required' });
    }
    if (sessionEmail && bodyEmail && sessionEmail !== bodyEmail) {
      return res.status(400).json({ message: 'Reset session mismatch. Start again.' });
    }
    if (!passcode) {
      return res.status(400).json({ message: 'Passcode is required' });
    }

    const user = await findUserByEmail(email);
    if (!user || !user.reset_code_hash) {
      return res.status(401).json({ message: 'Invalid or expired passcode' });
    }

    if ((user.reset_attempts || 0) >= config.resetMaxAttempts) {
      await clearResetCode(user.id);
      return res.status(429).json({ message: 'Too many attempts. Request a new code.' });
    }

    const expires = user.reset_code_expires ? new Date(user.reset_code_expires) : null;
    if (!expires || expires.getTime() < Date.now()) {
      await clearResetCode(user.id);
      return res.status(401).json({ message: 'Passcode expired. Request a new code.' });
    }

    const match = await bcrypt.compare(passcode, user.reset_code_hash);
    if (!match) {
      const attempts = await bumpResetAttempts(user.id);
      if (attempts >= config.resetMaxAttempts) {
        await clearResetCode(user.id);
        return res.status(429).json({ message: 'Too many attempts. Request a new code.' });
      }
      return res.status(401).json({ message: 'Invalid passcode' });
    }

    req.session.resetEmail = user.email;
    req.session.resetUserId = user.id;
    req.session.resetVerified = true;

    res.json({ success: true, message: 'Passcode verified' });
  } catch (err) {
    console.error('[verify-passcode]', err.message);
    res.status(500).json({ message: 'Error verifying passcode. Please try again.' });
  }
});

router.post('/api/reset-password', authLimiter, upload.none(), async (req, res) => {
  try {
    const { newPassword, confirmPassword } = req.body;

    if (!req.session.resetVerified || !req.session.resetUserId) {
      return res.status(401).json({ message: 'Reset session expired. Start again.' });
    }
    if (!newPassword || newPassword !== confirmPassword) {
      return res.status(400).json({ message: 'Passwords do not match' });
    }
    if (String(newPassword).length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }

    const user = await findUserById(req.session.resetUserId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await updatePassword(user.id, passwordHash);
    await clearResetCode(user.id);

    delete req.session.resetVerified;
    delete req.session.resetUserId;
    delete req.session.resetEmail;

    res.json({ message: 'Password reset successful' });
  } catch (err) {
    console.error('[reset-password]', err.message);
    res.status(500).json({ message: 'Error resetting password. Please try again.' });
  }
});

module.exports = router;
