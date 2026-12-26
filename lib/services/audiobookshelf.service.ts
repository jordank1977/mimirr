import { inArray } from 'drizzle-orm'
import { z } from 'zod'
import { db, settings } from '@/lib/db'
import { decrypt, encrypt } from '@/lib/crypto'
import { logger } from '@/lib/utils/logger'
import { bookMatches } from '@/lib/utils/title-match'

/**
 * Audiobookshelf Verifier — triggers library scans and confirms an audiobook is
 * indexed in Audiobookshelf before Mimirr tells the reader it is ready.
 * Uses only Audiobookshelf's built-in REST API (Bearer API key, read + scan).
 */

const REQUEST_TIMEOUT_MS = 8_000
const CATEGORY = 'audiobookshelf'

export const AUDIOBOOKSHELF_SETTING_KEYS = {
  enabled: 'audiobookshelf_enabled',
  url: 'audiobookshelf_url',
  apiKey: 'audiobookshelf_api_key',
  libraryId: 'audiobookshelf_library_id',
  publicUrl: 'audiobookshelf_public_url',
} as const

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '')
}

const optionalUrl = z
  .string()
  .trim()
  .refine((v) => v === '' || /^https?:\/\/\S+$/i.test(v), 'Must be an http(s) URL')

export const audiobookshelfSettingsSchema = z.object({
  enabled: z.boolean(),
  url: z.string().trim().url('Invalid server URL').transform(normalizeBaseUrl),
  apiKey: z.string().trim().max(2000).optional(), // blank keeps the stored encrypted key
  libraryId: z.string().trim().max(200).default(''),
  publicUrl: optionalUrl.transform(normalizeBaseUrl).default(''),
})

export type AudiobookshelfSettingsInput = z.infer<typeof audiobookshelfSettingsSchema>

export interface AudiobookshelfConfig {
  enabled: boolean
  url: string
  apiKey: string
  hasApiKey: boolean
  libraryId: string
  publicUrl: string
  configured: boolean
}

export interface AudiobookshelfLibrary {
  id: string
  name: string
  mediaType: string
}

export interface AudiobookshelfMatch {
  libraryItemId: string
  title: string
}

async function absFetch(
  conn: { url: string; apiKey: string },
  path: string,
  init?: RequestInit
): Promise<Response> {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    return await fetch(`${normalizeBaseUrl(conn.url)}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${conn.apiKey}`,
        Accept: 'application/json',
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('Audiobookshelf did not respond within 8 seconds')
    }
    throw new Error('Could not reach Audiobookshelf at that address. Check the server URL and that Mimirr can reach it.')
  } finally {
    clearTimeout(timeoutId)
  }
}

function describeHttpError(status: number): string {
  if (status === 401) return 'Audiobookshelf rejected the API key'
  if (status === 403) return 'This API key lacks permission. Bind it to an Admin user in Audiobookshelf.'
  if (status === 404) return 'Audiobookshelf endpoint or library was not found'
  return `Audiobookshelf returned HTTP ${status}`
}

export class AudiobookshelfService {
  static async getConfig(): Promise<AudiobookshelfConfig> {
    const rows = await db
      .select()
      .from(settings)
      .where(inArray(settings.key, Object.values(AUDIOBOOKSHELF_SETTING_KEYS)))
    const map = new Map(rows.map((r) => [r.key, r.value]))

    const rawKey = map.get(AUDIOBOOKSHELF_SETTING_KEYS.apiKey) ?? ''
    const apiKey = rawKey ? decrypt(rawKey) : ''
    const url = (map.get(AUDIOBOOKSHELF_SETTING_KEYS.url) ?? '').trim()
    const libraryId = (map.get(AUDIOBOOKSHELF_SETTING_KEYS.libraryId) ?? '').trim()
    const enabled = (map.get(AUDIOBOOKSHELF_SETTING_KEYS.enabled) ?? 'false') === 'true'

    return {
      enabled,
      url,
      apiKey,
      hasApiKey: Boolean(apiKey),
      libraryId,
      publicUrl: (map.get(AUDIOBOOKSHELF_SETTING_KEYS.publicUrl) ?? '').trim(),
      configured: Boolean(enabled && url && apiKey && libraryId),
    }
  }

  static async saveConfig(
    input: AudiobookshelfSettingsInput,
    updatedBy: number
  ): Promise<Omit<AudiobookshelfConfig, 'apiKey'>> {
    const now = new Date()
    const entries: Array<{ key: string; value: string }> = [
      { key: AUDIOBOOKSHELF_SETTING_KEYS.enabled, value: String(input.enabled) },
      { key: AUDIOBOOKSHELF_SETTING_KEYS.url, value: input.url },
      { key: AUDIOBOOKSHELF_SETTING_KEYS.libraryId, value: input.libraryId },
      { key: AUDIOBOOKSHELF_SETTING_KEYS.publicUrl, value: input.publicUrl },
    ]
    if (input.apiKey) {
      entries.push({ key: AUDIOBOOKSHELF_SETTING_KEYS.apiKey, value: encrypt(input.apiKey) })
    }

    for (const entry of entries) {
      await db
        .insert(settings)
        .values({ ...entry, category: CATEGORY, updatedAt: now, updatedBy })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value: entry.value, updatedAt: now, updatedBy },
        })
    }

    const { apiKey: _omit, ...masked } = await this.getConfig()
    return masked
  }

  static async listLibraries(conn: { url: string; apiKey: string }): Promise<AudiobookshelfLibrary[]> {
    const response = await absFetch(conn, '/api/libraries')
    if (!response.ok) {
      throw new Error(describeHttpError(response.status))
    }
    const data = (await response.json().catch(() => null)) as
      | { libraries?: Array<{ id?: string; name?: string; mediaType?: string }> }
      | null
    return (data?.libraries ?? [])
      .filter((l): l is { id: string; name?: string; mediaType?: string } => Boolean(l.id))
      .map((l) => ({ id: l.id, name: l.name || l.id, mediaType: l.mediaType || 'book' }))
  }

  static async triggerScan(conn: { url: string; apiKey: string; libraryId: string }): Promise<boolean> {
    try {
      const response = await absFetch(
        conn,
        `/api/libraries/${encodeURIComponent(conn.libraryId)}/scan`,
        { method: 'POST' }
      )
      if (!response.ok) {
        logger.warn('Audiobookshelf library scan request failed', {
          status: response.status,
          libraryId: conn.libraryId,
        })
        return false
      }
      logger.info('Triggered Audiobookshelf library scan', { libraryId: conn.libraryId })
      return true
    } catch (error) {
      logger.warn('Audiobookshelf library scan request errored', {
        libraryId: conn.libraryId,
        error: error instanceof Error ? error.message : String(error),
      })
      return false
    }
  }

  /**
   * Search the configured library and return the matching audiobook, if indexed.
   */
  static async findAudiobook(
    conn: { url: string; apiKey: string; libraryId: string },
    wanted: { title: string; author?: string | null }
  ): Promise<AudiobookshelfMatch | null> {
    const query = wanted.title.split(':')[0].trim().slice(0, 120)
    if (!query) return null

    const response = await absFetch(
      conn,
      `/api/libraries/${encodeURIComponent(conn.libraryId)}/search?q=${encodeURIComponent(query)}&limit=25`
    )
    if (!response.ok) {
      throw new Error(describeHttpError(response.status))
    }

    const data = (await response.json().catch(() => null)) as {
      book?: Array<{
        libraryItem?: {
          id?: string
          media?: { metadata?: { title?: string; authorName?: string } }
        }
      }>
    } | null

    for (const entry of data?.book ?? []) {
      const item = entry.libraryItem
      const metadata = item?.media?.metadata
      if (!item?.id || !metadata?.title) continue
      if (bookMatches(wanted, { title: metadata.title, author: metadata.authorName })) {
        return { libraryItemId: item.id, title: metadata.title }
      }
    }
    return null
  }
}
