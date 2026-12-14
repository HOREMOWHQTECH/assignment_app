import { Resend } from 'resend'
import { env } from './env.js'

const resend = env.resendApiKey ? new Resend(env.resendApiKey) : null

export const emailConfigured = Boolean(resend)

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export async function sendPasswordResetEmail({ to, name, resetUrl }) {
  if (!resend) {
    throw new Error('Password reset email is not configured. Set RESEND_API_KEY and EMAIL_FROM.')
  }

  const greeting = name ? `Hi ${name},` : 'Hello,'
  const subject = 'Reset your HOREMOW password'
  const text = `${greeting}

Someone asked to reset the password on your HOREMOW account. If that was you, open the link below and choose a new password. The link works once and stops working after ${env.passwordResetMinutes} minutes.

${resetUrl}

If you didn't ask for this, no action is needed. Your password has not changed.

HOREMOW`

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#f4f7f5;font-family:Arial,Helvetica,sans-serif;color:#14201a">
    <div style="max-width:560px;margin:0 auto;padding:32px 20px">
      <div style="background:#ffffff;border:1px solid #e0e7e3;border-radius:18px;padding:32px">
        <p style="margin:0 0 18px;font-size:16px;line-height:1.6">${escapeHtml(greeting)}</p>
        <p style="margin:0 0 18px;font-size:16px;line-height:1.6">
          Someone asked to reset the password on your HOREMOW account. If that was you, tap the button
          below and choose a new password. The link works once and stops working after
          ${env.passwordResetMinutes} minutes.
        </p>
        <p style="margin:26px 0">
          <a href="${escapeHtml(resetUrl)}" style="display:inline-block;background:#059669;color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 22px;border-radius:999px">
            Choose a new password
          </a>
        </p>
        <p style="margin:0 0 18px;font-size:13px;line-height:1.6;color:#5f7268">
          If the button does not open, copy this link into your browser:<br />
          <a href="${escapeHtml(resetUrl)}" style="color:#059669;word-break:break-all">${escapeHtml(resetUrl)}</a>
        </p>
        <p style="margin:0;font-size:14px;line-height:1.6;color:#5f7268">
          If you didn't ask for this, no action is needed. Your password has not changed.
        </p>
      </div>
      <p style="margin:18px 0 0;text-align:center;font-size:12px;color:#7b8c82">HOREMOW</p>
    </div>
  </body>
</html>`

  const { error } = await resend.emails.send({
    from: env.emailFrom,
    to,
    subject,
    text,
    html,
  })

  if (error) throw new Error(error.message || 'The email provider rejected the reset message.')
}
