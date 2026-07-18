'use strict';

const nodemailer = require('nodemailer');
const config = require('./config');

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;
  if (!config.smtp.host) return null;

  transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: config.smtp.user
      ? { user: config.smtp.user, pass: config.smtp.pass }
      : undefined,
  });
  return transporter;
}

async function sendResetCode(toEmail, code) {
  const subject = 'DocMind password reset code';
  const text = `Your password reset code is: ${code}\n\nThis code expires in ${Math.round(config.resetCodeTtlMs / 60000)} minutes. If you did not request a reset, ignore this email.`;

  const transport = getTransporter();
  if (!transport) {
    console.log(`[mail] SMTP not configured — reset code for ${toEmail}: ${code}`);
    return { delivered: false, logged: true };
  }

  await transport.sendMail({
    from: config.smtp.from,
    to: toEmail,
    subject,
    text,
  });
  return { delivered: true, logged: false };
}

module.exports = { sendResetCode };
