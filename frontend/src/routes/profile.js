'use strict';

const express = require('express');
const multer = require('multer');
const { requireAuth } = require('../auth');
const { findUserById, updateUserProfile, publicUser } = require('../db');

const upload = multer({ storage: multer.memoryStorage() });
const router = express.Router();

router.get('/api/profile', requireAuth, async (req, res) => {
  try {
    const user = await findUserById(req.session.userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    const profile = publicUser(user);
    req.session.user = profile;
    res.json(profile);
  } catch (err) {
    console.error('[profile]', err.message);
    res.status(500).json({ message: 'Failed to load profile' });
  }
});

router.post('/api/update-profile', requireAuth, upload.none(), async (req, res) => {
  try {
    const {
      firstName,
      lastName,
      mobile,
      dateOfBirth,
      age,
      gender,
      profession,
      studyField,
      jobRole,
      otherProfession,
    } = req.body;

    const updated = await updateUserProfile(req.session.userId, {
      firstName,
      lastName,
      mobile,
      dateOfBirth,
      age,
      gender,
      profession,
      studyField,
      jobRole,
      otherProfession,
    });

    if (!updated) {
      return res.status(404).json({ message: 'User not found' });
    }

    const profile = publicUser(updated);
    req.session.user = profile;
    res.json({ message: 'Profile updated successfully', user: profile });
  } catch (err) {
    console.error('[update-profile]', err.message);
    res.status(500).json({ message: 'Error updating profile. Please try again.' });
  }
});

module.exports = router;
