import { db, settings, syncJobs, type BookshelfInstance } from '@/lib/db'
import { and, eq, inArray } from 'drizzle-orm'
import { ensureDualInstanceSchema } from '@/lib/db/ensure-dual-instance-schema'
import { decrypt, encrypt, isEncryptedSecret } from '@/lib/crypto'
import { logger } from '@/lib/utils/logger'

export const BOOKSHELF_INSTANCES: BookshelfInstance[] = ['ebook', 'audiobook']

export const INSTANCE_SETTINGS_MAP: Record<
  BookshelfInstance,
  {
    urlKey: string
    apiKeyKey: string
    category: string
    label: string
    shortLabel: string
  }
> = {
  ebook: {
    urlKey: 'bookshelf_url',
    apiKeyKey: 'bookshelf_api_key',
    category: 'bookshelf',
    label: 'Bookshelf (eBooks)',
    shortLabel: 'eBooks',
  },
  audiobook: {
    urlKey: 'bookshelf_audiobooks_url',
    apiKeyKey: 'bookshelf_audiobooks_api_key',
    category: 'bookshelf_audiobooks',
    label: 'Bookshelf (Audiobooks)',
    shortLabel: 'Audiobooks',
  },
}

export function parseBookshelfInstance(value: unknown): BookshelfInstance {
  return value === 'audiobook' ? 'audiobook' : 'ebook'
}

export async function getInstanceConfig(instance: BookshelfInstance): Promise<{
  instance: BookshelfInstance
  url: string
  apiKey: string
  hasApiKey: boolean
  configured: boolean
}> {
  await ensureDualInstanceSchema()
  const meta = INSTANCE_SETTINGS_MAP[instance]
  const rows = await db
    .select()
    .from(settings)
    .where(inArray(settings.key, [meta.urlKey, meta.apiKeyKey]))

  const rawUrl = rows.find((r) => r.key === meta.urlKey)?.value?.trim() || ''
  const storedKey = rows.find((r) => r.key === meta.apiKeyKey)?.value?.trim() || ''
  let apiKey = storedKey
  if (storedKey && isEncryptedSecret(storedKey)) {
    apiKey = decrypt(storedKey)
    if (!apiKey) {
      logger.warn('Stored Bookshelf API key cannot be decrypted; re-enter it under Settings', { instance })
    }
  }
  const url = rawUrl.replace(/\/$/, '')
  const hasApiKey = Boolean(apiKey)

  return {
    instance,
    url,
    apiKey,
    hasApiKey,
    configured: Boolean(url && hasApiKey),
  }
}

/** One-time upgrade: encrypt plain Bookshelf API keys left by older builds. Safe to run on every start. */
export async function encryptLegacyBookshelfApiKeys(): Promise<number> {
  await ensureDualInstanceSchema()
  let upgraded = 0
  for (const instance of BOOKSHELF_INSTANCES) {
    const keyName = INSTANCE_SETTINGS_MAP[instance].apiKeyKey
    const [row] = await db.select().from(settings).where(eq(settings.key, keyName)).limit(1)
    const value = row?.value?.trim() || ''
    if (!value || isEncryptedSecret(value)) continue
    await db
      .update(settings)
      .set({ value: encrypt(value), updatedAt: new Date() })
      .where(eq(settings.key, keyName))
    upgraded++
  }
  return upgraded
}

export async function getConfiguredInstances(): Promise<
  Array<{ instance: BookshelfInstance; url: string; apiKey: string }>
> {
  const results: Array<{
    instance: BookshelfInstance
    url: string
    apiKey: string
  }> = []
  for (const inst of BOOKSHELF_INSTANCES) {
    const cfg = await getInstanceConfig(inst)
    if (cfg.configured) {
      results.push({ instance: inst, url: cfg.url, apiKey: cfg.apiKey })
    }
  }
  return results
}

export async function getPrimaryOrFallbackConfig(
  preferred: BookshelfInstance = 'ebook'
): Promise<{
  instance: BookshelfInstance
  url: string
  apiKey: string
} | null> {
  const primary = await getInstanceConfig(preferred)
  if (primary.configured) {
    return {
      instance: primary.instance,
      url: primary.url,
      apiKey: primary.apiKey,
    }
  }
  const fallbackInstance: BookshelfInstance =
    preferred === 'ebook' ? 'audiobook' : 'ebook'
  const fallback = await getInstanceConfig(fallbackInstance)
  if (fallback.configured) {
    return {
      instance: fallback.instance,
      url: fallback.url,
      apiKey: fallback.apiKey,
    }
  }
  return null
}

export async function isInstanceSynced(
  instance: BookshelfInstance
): Promise<boolean> {
  await ensureDualInstanceSchema()
  const completed = await db
    .select({ id: syncJobs.id })
    .from(syncJobs)
    .where(and(eq(syncJobs.instance, instance), eq(syncJobs.status, 'complete')))
    .limit(1)
  return completed.length > 0
}
