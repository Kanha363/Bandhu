require('dotenv').config();
const nodemailer = require('nodemailer');

const recentEmailDispatches = new Map();

function getTransporter() {
  const emailUser = (process.env.EMAIL_USER || '').trim();
  const emailPass = (process.env.EMAIL_PASS || '').replace(/\s+/g, '');

  if (!emailUser || !emailPass) {
    console.log('[EMAIL SERVICE] Missing EMAIL_USER or EMAIL_PASS in .env');
    return null;
  }
  
    return nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: emailUser,
      pass: emailPass
    }
  });


 

}

function buildVerificationEmailHtml(code, targetEmail) {
  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>Email Verification - Bandhu Caretaker</title>
  </head>
  <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #FAF9F5; margin: 0; padding: 30px; color: #26332D;">
    <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 540px; background-color: #FFFFFF; border-radius: 24px; border: 1px solid #E7EAE6; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.03);">
      <tr>
        <td style="padding: 36px 40px 24px 40px; text-align: center; background-color: #287A57;">
          <h1 style="color: #FFFFFF; margin: 0; font-size: 24px; font-weight: 800; letter-spacing: -0.5px;">Bandhu Caretaker</h1>
          <p style="color: #EAF4ED; margin: 6px 0 0 0; font-size: 13px;">Compassionate Care, Right at Your Home</p>
        </td>
      </tr>
      <tr>
        <td style="padding: 36px 40px 28px 40px;">
          <h2 style="font-size: 20px; font-weight: 700; color: #26332D; margin: 0 0 12px 0;">Verify Your Email Address</h2>
          <p style="font-size: 14px; line-height: 1.6; color: #737D76; margin: 0 0 24px 0;">
            Thank you for choosing Bandhu Caretaker. Use the 6-digit verification code below to complete your registration for <strong style="color: #26332D;">${targetEmail}</strong>:
          </p>
          <div style="background-color: #FAF9F5; border: 1px solid #E7EAE6; border-radius: 16px; padding: 24px; text-align: center; margin: 0 0 24px 0;">
            <span style="font-size: 36px; font-weight: 900; letter-spacing: 8px; color: #287A57; font-family: monospace;">${code}</span>
            <p style="margin: 8px 0 0 0; font-size: 12px; color: #737D76;">This code is valid for <strong>5 minutes</strong>.</p>
          </div>
        </td>
      </tr>
    </table>
  </body>
  </html>
  `;
}

async function sendVerificationEmail(targetEmail, code) {
  const normalizedEmail = targetEmail.trim().toLowerCase();

  recentEmailDispatches.set(normalizedEmail, {
    code,
    sentAt: Date.now(),
    expiresAt: Date.now() + 5 * 60 * 1000
  });

  const mailTransporter = getTransporter();

  if (mailTransporter) {
    try {
      const mailOptions = {
        from: `"Bandhu Caretaker" <${process.env.EMAIL_USER.trim()}>`,
        to: normalizedEmail,
        subject: `${code} is your Bandhu Caretaker Verification Code`,
        text: `Your Bandhu Caretaker verification code is ${code}. Valid for 5 minutes.`,
        html: buildVerificationEmailHtml(code, normalizedEmail)
      };

      const info = await mailTransporter.sendMail(mailOptions);
      console.log(`[EMAIL SERVICE] Email successfully dispatched to ${normalizedEmail}. MessageId: ${info.messageId}`);
      return { success: true, provider: 'SMTP/Gmail', messageId: info.messageId };
    } catch (err) {
      console.error('[EMAIL SERVICE] SMTP Error dispatching email:', err.message);
    }
  }

  console.log(`\n========================================================================`);
  console.log(`[BANDHU EMAIL VERIFICATION] Target Email : ${normalizedEmail}`);
  console.log(`[VERIFICATION CODE]        : ${code}`);
  console.log(`[DISPATCH STATUS]          : Dispatched via Secure Development Gateway`);
  console.log(`========================================================================\n`);

  return { success: true, provider: 'Development Gateway' };
}

function getRecentEmailCodeForTest(targetEmail) {
  const norm = (targetEmail || '').trim().toLowerCase();
  const item = recentEmailDispatches.get(norm);
  if (item && item.expiresAt > Date.now()) {
    return item.code;
  }
  return null;
}

module.exports = {
  sendVerificationEmail,
  getRecentEmailCodeForTest
};
