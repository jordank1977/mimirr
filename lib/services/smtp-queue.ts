import nodemailer from 'nodemailer'
import type SMTPTransport from 'nodemailer/lib/smtp-transport'

/**
 * Shared SMTP transport + paced send queue for every outgoing Mimirr email
 * (Send to Kindle deliveries and Email Alerts), so one Gmail login never
 * receives bursts of parallel connections.
 */

const SMTP_PACE_DELAY_MS = 4_000

const globalForSmtp = globalThis as unknown as {
  __mimirrKindleQueue?: Promise<void>
  __mimirrKindleLastSendAt?: number
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function buildSmtpTransport(config: {
  smtpHost: string
  smtpPort: number
  smtpSecure: boolean
  smtpUsername: string
  smtpPassword: string
}) {
  const options: SMTPTransport.Options = {
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpSecure,
    requireTLS: !config.smtpSecure,
    auth: config.smtpUsername
      ? {
          user: config.smtpUsername,
          pass: config.smtpPassword,
        }
      : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 45_000,
    tls: {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
    },
  }
  return nodemailer.createTransport(options)
}

export function enqueuePacedSmtpTask<T>(task: () => Promise<T>): Promise<T> {
  const prior = globalForSmtp.__mimirrKindleQueue ?? Promise.resolve()
  const nextRun = prior
    .catch(() => undefined)
    .then(async () => {
      const lastSendAt = globalForSmtp.__mimirrKindleLastSendAt ?? 0
      const elapsed = Date.now() - lastSendAt
      if (lastSendAt > 0 && elapsed < SMTP_PACE_DELAY_MS) {
        await delay(SMTP_PACE_DELAY_MS - elapsed)
      }
      try {
        return await task()
      } finally {
        globalForSmtp.__mimirrKindleLastSendAt = Date.now()
      }
    })

  globalForSmtp.__mimirrKindleQueue = nextRun.then(
    () => undefined,
    () => undefined
  )
  return nextRun
}
