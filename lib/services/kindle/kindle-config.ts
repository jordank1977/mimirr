import fs from 'fs'
import path from 'path'
import { inArray } from 'drizzle-orm'
import { db, settings } from '@/lib/db'
import { ensureKindleSchema } from '@/lib/db/ensure-kindle-schema'
import { encrypt, decrypt } from '@/lib/crypto'
import { logger } from '@/lib/utils/logger'
import { kindleSettingsSchema, type KindleSettingsInput } from '@/lib/utils/validation'
import type { BookFileResource } from '@/types/bookshelf.types'

export const KINDLE_CATEGORY = 'kindle'

export const KINDLE_SETTING_KEYS = {
  enabled: 'kindle_enabled',
  smtpHost: 'kindle_smtp_host',
  smtpPort: 'kindle_smtp_port',
  smtpSecure: 'kindle_smtp_secure',
  smtpUsername: 'kindle_smtp_username',
  smtpPassword: 'kindle_smtp_password',
  fromEmail: 'kindle_from_email',
  fromName: 'kindle_from_name',
  remotePathPrefix: 'kindle_remote_path_prefix',
  localPathPrefix: 'kindle_local_path_prefix',
  maxSizeMiB: 'kindle_max_size_mib',
} as const

export type SupportedEbookExtension = '.epub' | '.kepub' | '.azw3' | '.mobi' | '.pdf'

export interface KindleConfig {
  enabled: boolean
  configured: boolean
  smtpHost: string
  smtpPort: number
  smtpSecure: boolean
  smtpUsername: string
  smtpPassword: string
  hasPassword: boolean
  fromEmail: string
  fromName: string
  bookshelfRemotePathPrefix: string
  mimirrLocalPathPrefix: string
  maxAttachmentSizeMiB: number
}

export interface PublicKindleInfo {
  enabled: boolean
  configured: boolean
  fromEmail: string | null
}

export type AdminMaskedKindleSettings = Omit<KindleConfig, 'smtpPassword'>

const FORMAT_RANK: Record<SupportedEbookExtension, number> = {
  '.epub': 1,
  '.kepub': 2,
  '.azw3': 3,
  '.mobi': 4,
  '.pdf': 5,
}

const MIN_NON_SAMPLE_BYTES = 15_360

function parseBooleanSetting(value: string | undefined, defaultValue = false): boolean {
  if (value === undefined) return defaultValue
  const normalized = value.trim().toLowerCase()
  return normalized === 'true' || normalized === '1'
}

function parsePortSetting(value: string | undefined, defaultValue = 587): number {
  if (!value) return defaultValue
  const parsed = Number.parseInt(value.trim(), 10)
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    return defaultValue
  }
  return parsed
}

function parseMaxSizeSetting(value: string | undefined, defaultValue = 17): number {
  if (!value) return defaultValue
  const parsed = Number(value.trim())
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 35) {
    return defaultValue
  }
  return parsed
}

function normalizePosixSlashes(input: string): string {
  const collapsed = input.trim().replace(/\\/g, '/').replace(/\/+/g, '/')
  if (collapsed === '/') return '/'
  return collapsed.replace(/\/+$/, '')
}

function normalizeDriveCase(p: string): string {
  if (/^[A-Za-z]:\//.test(p)) {
    return p[0].toLowerCase() + p.slice(1)
  }
  return p
}

function isWithinRoot(targetPath: string, rootWithSep: string): boolean {
  if (process.platform === 'win32') {
    return targetPath.toLowerCase().startsWith(rootWithSep.toLowerCase())
  }
  return targetPath.startsWith(rootWithSep)
}

/**
 * Retrieve the full internal Kindle configuration, decrypting the stored SMTP password.
 * Never pass the returned `smtpPassword` to client responses or logs.
 */
export async function getKindleConfig(): Promise<KindleConfig> {
  await ensureKindleSchema()

  const rows = await db
    .select()
    .from(settings)
    .where(inArray(settings.key, Object.values(KINDLE_SETTING_KEYS)))

  const map = new Map<string, string>()
  for (const row of rows) {
    map.set(row.key, row.value)
  }

  const enabled = parseBooleanSetting(map.get(KINDLE_SETTING_KEYS.enabled), false)
  const smtpHost = (map.get(KINDLE_SETTING_KEYS.smtpHost) ?? '').trim()
  const smtpPort = parsePortSetting(map.get(KINDLE_SETTING_KEYS.smtpPort), 587)
  const smtpSecure = parseBooleanSetting(map.get(KINDLE_SETTING_KEYS.smtpSecure), false)
  const smtpUsername = (map.get(KINDLE_SETTING_KEYS.smtpUsername) ?? '').trim()

  const rawEncryptedPassword = map.get(KINDLE_SETTING_KEYS.smtpPassword) ?? ''
  const smtpPassword = rawEncryptedPassword ? decrypt(rawEncryptedPassword) : ''
  const hasPassword = Boolean(smtpPassword)

  const fromEmail = (map.get(KINDLE_SETTING_KEYS.fromEmail) ?? '').trim()
  const fromName = (map.get(KINDLE_SETTING_KEYS.fromName) ?? '').trim() || 'Mimirr Library'
  const bookshelfRemotePathPrefix = (map.get(KINDLE_SETTING_KEYS.remotePathPrefix) ?? '').trim()
  const mimirrLocalPathPrefix = (map.get(KINDLE_SETTING_KEYS.localPathPrefix) ?? '').trim()
  const maxAttachmentSizeMiB = parseMaxSizeSetting(map.get(KINDLE_SETTING_KEYS.maxSizeMiB), 17)

  const authReady = !smtpUsername || hasPassword
  const configured = Boolean(
    smtpHost &&
      fromEmail &&
      bookshelfRemotePathPrefix &&
      mimirrLocalPathPrefix &&
      authReady
  )

  return {
    enabled,
    configured,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUsername,
    smtpPassword,
    hasPassword,
    fromEmail,
    fromName,
    bookshelfRemotePathPrefix,
    mimirrLocalPathPrefix,
    maxAttachmentSizeMiB,
  }
}

/**
 * Return non-sensitive Kindle status safe for end-user session hydration.
 */
export async function getPublicKindleInfo(): Promise<PublicKindleInfo> {
  const cfg = await getKindleConfig()
  return {
    enabled: cfg.enabled,
    configured: cfg.configured,
    fromEmail: cfg.fromEmail || null,
  }
}

/**
 * Return admin-facing Kindle settings with `hasPassword` boolean and zero plaintext secrets.
 */
export async function getAdminMaskedKindleSettings(): Promise<AdminMaskedKindleSettings> {
  const { smtpPassword: _omit, ...masked } = await getKindleConfig()
  return masked
}

/**
 * Validate and persist Kindle SMTP & mount settings into `settings` (`category: 'kindle'`).
 * Preserves the existing encrypted `kindle_smtp_password` when `smtpPassword` is omitted or blank,
 * unless `clearSmtpPassword` is true, which removes it.
 */
export async function saveKindleSettings(
  input: KindleSettingsInput,
  updatedByUserId?: number
): Promise<AdminMaskedKindleSettings> {
  await ensureKindleSchema()
  const validated = kindleSettingsSchema.parse(input)

  const entries: Array<{ key: string; value: string }> = [
    { key: KINDLE_SETTING_KEYS.enabled, value: String(validated.enabled) },
    { key: KINDLE_SETTING_KEYS.smtpHost, value: validated.smtpHost },
    { key: KINDLE_SETTING_KEYS.smtpPort, value: String(validated.smtpPort) },
    { key: KINDLE_SETTING_KEYS.smtpSecure, value: String(validated.smtpSecure) },
    { key: KINDLE_SETTING_KEYS.smtpUsername, value: validated.smtpUsername },
    { key: KINDLE_SETTING_KEYS.fromEmail, value: validated.fromEmail },
    { key: KINDLE_SETTING_KEYS.fromName, value: validated.fromName },
    { key: KINDLE_SETTING_KEYS.remotePathPrefix, value: validated.bookshelfRemotePathPrefix },
    { key: KINDLE_SETTING_KEYS.localPathPrefix, value: validated.mimirrLocalPathPrefix },
    { key: KINDLE_SETTING_KEYS.maxSizeMiB, value: String(validated.maxAttachmentSizeMiB) },
  ]

  const providedPassword = validated.smtpPassword ?? ''
  const passwordRequiredError =
    'SMTP password is required when SMTP username is configured and Kindle delivery is enabled.'
  if (providedPassword.length > 0) {
    entries.push({
      key: KINDLE_SETTING_KEYS.smtpPassword,
      value: encrypt(providedPassword),
    })
  } else if (validated.clearSmtpPassword) {
    if (validated.enabled && validated.smtpUsername) {
      throw new Error(passwordRequiredError)
    }
    entries.push({ key: KINDLE_SETTING_KEYS.smtpPassword, value: '' })
  } else if (validated.enabled && validated.smtpUsername) {
    const existing = await db
      .select()
      .from(settings)
      .where(inArray(settings.key, [KINDLE_SETTING_KEYS.smtpPassword]))
      .limit(1)

    const existingPlaintext = existing[0]?.value ? decrypt(existing[0].value) : ''
    if (!existingPlaintext) {
      throw new Error(passwordRequiredError)
    }
  }

  const now = new Date()
  const updatedBy = updatedByUserId ?? null

  for (const entry of entries) {
    await db
      .insert(settings)
      .values({
        key: entry.key,
        value: entry.value,
        category: KINDLE_CATEGORY,
        updatedAt: now,
        updatedBy,
      })
      .onConflictDoUpdate({
        target: settings.key,
        set: {
          value: entry.value,
          category: KINDLE_CATEGORY,
          updatedAt: now,
          updatedBy,
        },
      })
  }

  logger.info('Kindle settings updated', {
    enabled: validated.enabled,
    updatedBy,
  })

  return await getAdminMaskedKindleSettings()
}

/**
 * Translate a Bookshelf container path to Mimirr's local `:ro` mount path,
 * enforcing both lexical and `realpath` symlink containment inside `mimirrLocalPathPrefix`.
 */
export async function resolveJailedLocalBookPath(
  remotePath: string,
  config: Pick<KindleConfig, 'bookshelfRemotePathPrefix' | 'mimirrLocalPathPrefix'>
): Promise<string> {
  if (
    !remotePath ||
    !config.bookshelfRemotePathPrefix ||
    !config.mimirrLocalPathPrefix ||
    remotePath.includes('\0') ||
    config.bookshelfRemotePathPrefix.includes('\0') ||
    config.mimirrLocalPathPrefix.includes('\0')
  ) {
    throw new Error('Invalid book path or mount prefix configuration')
  }

  const normalizedRemote = normalizeDriveCase(normalizePosixSlashes(remotePath))
  const normalizedPrefix = normalizeDriveCase(normalizePosixSlashes(config.bookshelfRemotePathPrefix))

  let relativeSubpath: string
  if (normalizedPrefix === '/') {
    if (!normalizedRemote.startsWith('/')) {
      throw new Error('Bookshelf book path does not match configured remote path prefix')
    }
    relativeSubpath = normalizedRemote.slice(1)
  } else {
    const boundaryPrefix = `${normalizedPrefix}/`
    if (!normalizedRemote.startsWith(boundaryPrefix)) {
      throw new Error('Bookshelf book path does not match configured remote path prefix')
    }
    relativeSubpath = normalizedRemote.slice(boundaryPrefix.length)
  }

  if (!relativeSubpath) {
    throw new Error('Bookshelf book path does not point to a file inside the library root')
  }

  // Step A: Lexical path-jail check before touching the filesystem
  const lexicalRoot = path.resolve(config.mimirrLocalPathPrefix.trim())
  const mappedPath = path.resolve(lexicalRoot, ...relativeSubpath.split('/'))
  const lexicalRootWithSep = lexicalRoot.endsWith(path.sep)
    ? lexicalRoot
    : lexicalRoot + path.sep

  if (!isWithinRoot(mappedPath, lexicalRootWithSep)) {
    throw new Error('Security violation: Book path escapes configured local library mount root')
  }

  // Step B: Symlink realpath containment check
  const jailRoot = await fs.promises.realpath(lexicalRoot)
  const resolvedTarget = await fs.promises.realpath(mappedPath)
  const jailRootWithSep = jailRoot.endsWith(path.sep) ? jailRoot : jailRoot + path.sep

  if (!isWithinRoot(resolvedTarget, jailRootWithSep)) {
    throw new Error('Security violation: Resolved book path escapes configured local library mount root')
  }

  return resolvedTarget
}

/**
 * Detect supported Kindle-convertible eBook extensions (excluding all audio formats).
 * Checks `.kepub.epub` / `.kepub` before `.epub`.
 */
export function detectSupportedEbookExtension(
  filePath: string
): SupportedEbookExtension | null {
  const lower = filePath.trim().toLowerCase()
  if (lower.endsWith('.kepub.epub') || lower.endsWith('.kepub')) {
    return '.kepub'
  }
  if (lower.endsWith('.epub')) return '.epub'
  if (lower.endsWith('.azw3')) return '.azw3'
  if (lower.endsWith('.mobi')) return '.mobi'
  if (lower.endsWith('.pdf')) return '.pdf'
  return null
}

/**
 * Deterministically select the best eBook file from Bookshelf's `/api/v1/bookfile` list.
 * Filters out `< 15 KB` or `sample` files when a non-sample sibling `>= 15 KB` exists,
 * ranks `.epub` > `.kepub` > `.azw3` > `.mobi` > `.pdf`, and breaks ties by largest size.
 */
export function selectBestBookFile(files: BookFileResource[]): BookFileResource | null {
  const supported = files.filter(
    (file) =>
      Boolean(file?.path) &&
      typeof file.size === 'number' &&
      file.size > 0 &&
      detectSupportedEbookExtension(file.path) !== null
  )

  if (supported.length === 0) {
    return null
  }

  const nonSample = supported.filter(
    (file) => file.size >= MIN_NON_SAMPLE_BYTES && !/\bsample\b/i.test(file.path)
  )

  const pool = nonSample.length > 0 ? [...nonSample] : [...supported]

  pool.sort((a, b) => {
    const extA = detectSupportedEbookExtension(a.path)
    const extB = detectSupportedEbookExtension(b.path)
    const rankA = extA ? FORMAT_RANK[extA] : Number.MAX_SAFE_INTEGER
    const rankB = extB ? FORMAT_RANK[extB] : Number.MAX_SAFE_INTEGER
    if (rankA !== rankB) {
      return rankA - rankB
    }
    if (b.size !== a.size) {
      return b.size - a.size
    }
    return a.id - b.id
  })

  return pool[0]
}
