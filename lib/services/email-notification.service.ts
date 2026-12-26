import { getKindleConfig } from './kindle/kindle-config'
import { buildSmtpTransport, enqueuePacedSmtpTask } from './smtp-queue'

/**
 * Email Alert Sender — reuses the SMTP login saved under Settings → Kindle
 * (for example a Gmail app password) and shares its paced send queue.
 */

export interface EmailAlertInput {
  to: string
  subject: string
  heading: string
  body: string
  link?: { url: string; label: string }
}

export interface EmailTransportStatus {
  available: boolean
  fromEmail: string | null
}

function sanitizeHeader(value: string): string {
  return value.replace(/[\r\n\0"]/g, ' ').replace(/\s+/g, ' ').trim()
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Whether Mimirr has a usable SMTP login. Only host, sender, and credentials
 * matter here; Kindle library mount paths are not required for Email Alerts.
 */
export async function getEmailTransportStatus(): Promise<EmailTransportStatus> {
  const cfg = await getKindleConfig()
  const available = Boolean(
    cfg.smtpHost && cfg.fromEmail && (!cfg.smtpUsername || cfg.hasPassword)
  )
  return { available, fromEmail: cfg.fromEmail || null }
}

export async function sendEmailAlert(input: EmailAlertInput): Promise<void> {
  const cfg = await getKindleConfig()
  if (!cfg.smtpHost || !cfg.fromEmail || (cfg.smtpUsername && !cfg.hasPassword)) {
    throw new Error('Email Alerts need an SMTP login under Settings → Kindle')
  }

  const recipient = input.to.trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    throw new Error('Recipient email address is invalid')
  }

  const fromName = sanitizeHeader(cfg.fromName || 'Mimirr Library')
  const fromEmail = cfg.fromEmail.trim()
  const subject = sanitizeHeader(input.subject) || 'Mimirr'

  const textLines = [input.heading, '', input.body]
  if (input.link) {
    textLines.push('', `${input.link.label}: ${input.link.url}`)
  }
  textLines.push('', 'Sent by Mimirr. Change your alerts under Settings → General.')

  const linkHtml = input.link
    ? `<p style="margin:24px 0 0"><a href="${escapeHtml(input.link.url)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#d98a3c;color:#161513;text-decoration:none;font-weight:600">${escapeHtml(input.link.label)}</a></p>`
    : ''

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:32px 16px;background:#161513;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#efe9de">
    <div style="max-width:520px;margin:0 auto;padding:28px;border:1px solid #2a2825;border-radius:12px;background:#1c1a18">
      <p style="margin:0 0 16px;font-family:Georgia,'Times New Roman',serif;font-size:18px;color:#d98a3c">Mimirr</p>
      <h1 style="margin:0 0 12px;font-family:Georgia,'Times New Roman',serif;font-size:22px;font-weight:500;color:#efe9de">${escapeHtml(input.heading)}</h1>
      <p style="margin:0;font-size:15px;line-height:1.6;color:#b0a99d">${escapeHtml(input.body)}</p>
      ${linkHtml}
      <p style="margin:28px 0 0;font-size:12px;color:#918a7f">Change your alerts under Settings → General.</p>
    </div>
  </body>
</html>`

  await enqueuePacedSmtpTask(async () => {
    const transporter = buildSmtpTransport(cfg)
    try {
      await transporter.sendMail({
        from: { name: fromName, address: fromEmail },
        envelope: { from: fromEmail, to: [recipient] },
        to: recipient,
        subject,
        text: `${textLines.join('\n')}\n`,
        html,
      })
    } finally {
      transporter.close()
    }
  })
}
