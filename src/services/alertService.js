import nodemailer from 'nodemailer';

let transporter = null;

function getMailTransporter() {
  if (transporter) return transporter;
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass) {
    return null;
  }

  transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
  return transporter;
}

export function isEmailConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

export async function sendPriceDropEmail({
  toEmail,
  productTitle,
  lowestPriceInr,
  targetPriceInr,
  storeName,
  productUrl,
}) {
  if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
    return { sent: false, status: 'skipped_invalid_email' };
  }

  const mail = getMailTransporter();
  if (!mail) {
    return {
      sent: false,
      status: 'smtp_not_configured',
    };
  }

  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  const formattedPrice = `₹${Number(lowestPriceInr).toLocaleString('en-IN')}`;
  const formattedTarget = `₹${Number(targetPriceInr).toLocaleString('en-IN')}`;
  const safeUrl = /^https?:\/\//i.test(productUrl || '') ? productUrl : process.env.APP_URL || 'http://localhost:3000';

  const subject = `Price Drop Alert: ${productTitle} is now ${formattedPrice} on ${storeName}`;
  const text = [
    `Good news from NetCheapest India!`,
    ``,
    `${productTitle} dropped to ${formattedPrice} on ${storeName}, reaching your target price of ${formattedTarget}.`,
    ``,
    `Open direct product page: ${safeUrl}`,
  ].join('\n');

  try {
    await mail.sendMail({
      from,
      to: toEmail,
      subject,
      text,
    });
    return { sent: true, status: 'sent' };
  } catch (err) {
    console.error('[AlertService] Email delivery error:', err instanceof Error ? err.message : String(err));
    return { sent: false, status: 'delivery_failed' };
  }
}
