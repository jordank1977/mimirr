import { z } from 'zod'

// Auth schemas
export const loginSchema = z.object({
  username: z.string().min(3, 'Username must be at least 3 characters'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
})

export const registerSchema = z.object({
  username: z
    .string()
    .min(3, 'Username must be at least 3 characters')
    .max(50, 'Username must be less than 50 characters')
    .regex(
      /^[a-zA-Z0-9_-]+$/,
      'Username can only contain letters, numbers, hyphens, and underscores'
    ),
  email: z.string().email('Invalid email address'),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters')
    .max(100, 'Password must be less than 100 characters'),
  displayName: z.string().max(100).optional(),
})

// Instance schema
export const bookshelfInstanceSchema = z
  .enum(['ebook', 'audiobook'])
  .optional()
  .default('ebook')

export const KINDLE_EMAIL_REGEX = /^[^\s@]+@(free\.)?kindle\.com$/i

export const kindleEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(KINDLE_EMAIL_REGEX, 'Must be a valid @kindle.com or @free.kindle.com address')

// A Kindle address in a user update: '' or null clears it.
export const kindleEmailInputSchema = z.union([kindleEmailSchema, z.literal(''), z.null()])

// Request schemas
export const createRequestSchema = z.object({
  bookId: z.string().min(1, 'Book ID is required'),
  qualityProfileId: z.number().int().positive('Quality profile ID is required'),
  instance: bookshelfInstanceSchema,
  notes: z.string().max(500).optional(),
  foreignAuthorId: z.string().optional(),
  foreignBookId: z.string().optional(),
  sendToKindle: z.boolean().optional(),
})

export const createOnlyThisBookRequestSchema = z.object({
  foreignBookId: z.string().min(1, 'Foreign book ID is required'),
  foreignAuthorId: z.string().min(1, 'Foreign author ID is required'),
  title: z.string().min(1, 'Title is required'),
  authorName: z.string().min(1, 'Author name is required'),
  monitoringOption: z.literal('specificBook'),
  qualityProfileId: z.number().int().positive('Quality profile ID is required'),
  instance: bookshelfInstanceSchema,
  notes: z.string().max(500).optional(),
  sendToKindle: z.boolean().optional(),
})

export const updateRequestSchema = z.object({
  status: z.enum(['pending', 'approved', 'declined', 'available', 'processing']),
  notes: z.string().max(500).optional(),
})

/**
 * Strips known browser UI paths from Bookshelf URLs
 */
export function sanitizeBookshelfUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl)
    const uiPathsToStrip = ['/settings/general', '/settings', '/system', '/activity', '/calendar', '/books', '/wanted']
    let pathname = parsed.pathname.replace(/\/+$/, '')
    for (const p of uiPathsToStrip) {
      if (pathname.toLowerCase().endsWith(p)) {
        pathname = pathname.slice(0, -p.length)
        break
      }
    }
    return `${parsed.origin}${pathname}`.replace(/\/+$/, '')
  } catch {
    return rawUrl.trim().replace(/\/+$/, '')
  }
}

// Settings schemas
export const bookshelfSettingsSchema = z.object({
  url: z.string().url('Invalid URL').transform(sanitizeBookshelfUrl),
  // Optional: when omitted/blank, routes fall back to the stored API key for the target instance
  apiKey: z.string().optional(),
  instance: bookshelfInstanceSchema,
})

export const bookloreSettingsSchema = z.object({
  url: z.string().url('Invalid URL'),
  username: z.string().min(1, 'Username is required'),
  password: z.string().optional(),
  libraryId: z.string().min(1, 'Library ID is required'),
})

// Required fields apply only when Kindle delivery is enabled, so admins can save with it off.
export const kindleSettingsSchema = z
  .object({
    enabled: z.boolean(),
    smtpHost: z.string().trim().max(255).default(''),
    smtpPort: z.number().int().min(1).max(65535).default(587),
    smtpSecure: z.boolean().default(false), // true for 465 implicit TLS, false for 587 STARTTLS
    smtpUsername: z.string().trim().max(255).default(''),
    smtpPassword: z.string().max(500).optional(), // blank preserves stored encrypted secret
    clearSmtpPassword: z.boolean().optional(), // true removes the stored secret (ignored when a new password is given)
    fromEmail: z.string().trim().max(255).default(''),
    fromName: z.string().trim().max(100).default('Mimirr Library'),
    bookshelfRemotePathPrefix: z.string().trim().default(''),
    mimirrLocalPathPrefix: z.string().trim().default(''),
    maxAttachmentSizeMiB: z.number().min(1).max(35).default(17), // 17.0 MiB safe default for Gmail 25 MB MIME limit
  })
  .superRefine((v, ctx) => {
    const require = (ok: unknown, path: string, message: string) => {
      if (!ok) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message })
    }
    if (v.fromEmail && !z.string().email().safeParse(v.fromEmail).success) {
      require(false, 'fromEmail', 'Valid From email is required')
      return
    }
    if (!v.enabled) return
    require(v.smtpHost, 'smtpHost', 'SMTP host is required')
    require(v.fromEmail, 'fromEmail', 'Valid From email is required')
    require(v.bookshelfRemotePathPrefix, 'bookshelfRemotePathPrefix', 'Bookshelf path prefix is required')
    require(v.mimirrLocalPathPrefix, 'mimirrLocalPathPrefix', 'Local mount path prefix is required')
  })

// User schemas
export const createUserSchema = z.object({
  username: z
    .string()
    .min(3, 'Username must be at least 3 characters')
    .max(50, 'Username must be less than 50 characters')
    .regex(
      /^[a-zA-Z0-9_-]+$/,
      'Username can only contain letters, numbers, hyphens, and underscores'
    ),
  email: z.string().email('Invalid email address'),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters')
    .max(100, 'Password must be less than 100 characters'),
  displayName: z.string().max(100).optional(),
  role: z.enum(['admin', 'user']).default('user'),
  autoApprove: z.boolean().optional(),
  kindleEmail: kindleEmailInputSchema.optional(),
  autoSendToKindle: z.boolean().optional(),
})

export const updateUserSchema = z.object({
  displayName: z.string().max(100).optional(),
  email: z.string().email().optional(),
  password: z.string().min(6).max(100).optional(),
  role: z.enum(['admin', 'user']).optional(),
  autoApprove: z.boolean().optional(),
  kindleEmail: kindleEmailInputSchema.optional(),
  autoSendToKindle: z.boolean().optional(),
})

// Notification schemas
export const pushSubscriptionSchema = z
  .object({
    endpoint: z.string().url().max(2048).refine((v) => v.startsWith('https://'), 'Push endpoint must use HTTPS'),
    keys: z.object({
      p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}={0,2}$/, 'Invalid p256dh key'),
      auth: z.string().regex(/^[A-Za-z0-9_-]{16,32}={0,2}$/, 'Invalid auth secret'),
    }),
    appOrigin: z.string().url().max(500).refine((v) => /^https?:\/\//i.test(v), 'Invalid origin'),
    standalone: z.boolean().optional(),
  })
  .strict()

export const userNotificationRulesSchema = z
  .object({
    inAppEnabled: z.boolean().optional(),
    pushEnabled: z.boolean().optional(),
    emailEnabled: z.boolean().optional(),
    notifyKindleReady: z.boolean().optional(),
    notifyBookloreReady: z.boolean().optional(),
    notifyAudiobookReady: z.boolean().optional(),
    confirmAudiobookshelf: z.boolean().optional(),
    notifyRequestApproved: z.boolean().optional(),
    notifyRequestDeclined: z.boolean().optional(),
    notifyKindleFailure: z.boolean().optional(),
    notifyAdminNewRequests: z.boolean().optional(),
    notifyAdminCancelledRequests: z.boolean().optional(),
    notifyAdminBookshelfErrors: z.boolean().optional(),
    notifyAdminKindleErrors: z.boolean().optional(),
    notifyAdminUnverified: z.boolean().optional(),
  })
  .strict()

// Type exports
export type LoginInput = z.infer<typeof loginSchema>
export type RegisterInput = z.infer<typeof registerSchema>
export type CreateRequestInput = z.infer<typeof createRequestSchema>
export type CreateOnlyThisBookRequestInput = z.infer<typeof createOnlyThisBookRequestSchema>
export type UpdateRequestInput = z.infer<typeof updateRequestSchema>
export type BookshelfSettingsInput = z.infer<typeof bookshelfSettingsSchema>
export type BookLoreSettingsInput = z.infer<typeof bookloreSettingsSchema>
export type KindleSettingsInput = z.infer<typeof kindleSettingsSchema>
export type CreateUserInput = z.infer<typeof createUserSchema>
export type UpdateUserInput = z.infer<typeof updateUserSchema>
