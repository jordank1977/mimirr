import { logger } from '@/lib/utils/logger'
import { db, qualityProfileConfigs, requests, type BookshelfInstance } from '@/lib/db'
import { ensureDualInstanceSchema, isAudioProfileName } from '@/lib/db/ensure-dual-instance-schema'
import { and, eq, inArray, notInArray } from 'drizzle-orm'
import type { BookshelfConfig, QualityProfile } from '@/types/bookshelf.types'
import { apiGet } from './api'

/**
 * Get quality profiles from Bookshelf
 */
export async function getQualityProfiles(
  config: BookshelfConfig
): Promise<QualityProfile[]> {
  try {
    logger.debug('Fetching quality profiles', { url: '/api/v1/qualityprofile' })

    const profiles = await apiGet<QualityProfile[]>(config, '/api/v1/qualityprofile')

    logger.debug('Quality profiles fetched', { count: profiles.length })
    return profiles
  } catch (error) {
    logger.error('Failed to fetch quality profiles', {
      error: error instanceof Error ? error.message : String(error),
      url: '/api/v1/qualityprofile',
    })
    return []
  }
}

/**
 * Sync quality profiles from Bookshelf to local database
 * Creates/updates profile configs, maintains order for new profiles
 */
export async function syncQualityProfiles(
  config: BookshelfConfig,
  instance: BookshelfInstance = 'ebook'
): Promise<void> {
  try {
    await ensureDualInstanceSchema()
    const profiles = await getQualityProfiles(config)

    if (!Array.isArray(profiles) || profiles.length === 0) {
      logger.warn('No quality profiles found to sync', { instance })
      return
    }

    // Get existing configs for this instance to determine next order index
    const existingConfigs = await db
      .select()
      .from(qualityProfileConfigs)
      .where(eq(qualityProfileConfigs.instance, instance))
      .orderBy(qualityProfileConfigs.orderIndex)

    const existingIds = new Set(existingConfigs.map(c => c.profileId))
    let maxOrderIndex = existingConfigs.length > 0
      ? Math.max(...existingConfigs.map(c => c.orderIndex))
      : -1

    // Sync each profile
    for (const profile of profiles) {
      if (existingIds.has(profile.id)) {
        // Update existing profile name if changed
        await db
          .update(qualityProfileConfigs)
          .set({
            profileName: profile.name,
            updatedAt: new Date()
          })
          .where(
            and(
              eq(qualityProfileConfigs.instance, instance),
              eq(qualityProfileConfigs.profileId, profile.id)
            )
          )
      } else {
        // Insert new profile with next order index
        maxOrderIndex++
        await db.insert(qualityProfileConfigs).values({
          instance,
          profileId: profile.id,
          profileName: profile.name,
          enabled: true,
          orderIndex: maxOrderIndex,
          createdAt: new Date(),
          updatedAt: new Date(),
        })
      }
    }

    // Prune stale quality profiles that no longer exist on this Bookshelf instance
    const remoteProfileIds = profiles.map((p) => p.id)
    const remoteProfileIdSet = new Set(remoteProfileIds)
    const staleConfigs = existingConfigs.filter(
      (c) => !remoteProfileIdSet.has(c.profileId)
    )

    if (staleConfigs.length > 0) {
      // Before deleting stale audio profiles from eBook instance, reclassify matching requests to audiobook
      if (instance === 'ebook') {
        const staleAudioProfileIds = staleConfigs
          .filter((c) => isAudioProfileName(c.profileName))
          .map((c) => c.profileId)

        if (staleAudioProfileIds.length > 0) {
          await db
            .update(requests)
            .set({ instance: 'audiobook' })
            .where(
              and(
                eq(requests.instance, 'ebook'),
                inArray(requests.qualityProfileId, staleAudioProfileIds)
              )
            )
          logger.info('Reclassified requests on removed eBook audio profiles to audiobook instance', {
            staleAudioProfileIds,
          })
        }
      }

      const staleProfileIds = staleConfigs.map((c) => c.profileId)
      await db
        .delete(qualityProfileConfigs)
        .where(
          and(
            eq(qualityProfileConfigs.instance, instance),
            inArray(qualityProfileConfigs.profileId, staleProfileIds)
          )
        )
      logger.info('Pruned stale quality profiles removed from Bookshelf instance', {
        instance,
        prunedProfileIds: staleProfileIds,
      })
    }

    // Remap any dangling requests on this instance whose qualityProfileId no longer exists
    if (remoteProfileIds.length > 0) {
      const refreshedConfigs = await db
        .select()
        .from(qualityProfileConfigs)
        .where(eq(qualityProfileConfigs.instance, instance))
        .orderBy(qualityProfileConfigs.orderIndex)

      const fallbackProfileId =
        refreshedConfigs.find((c) => c.enabled)?.profileId ?? profiles[0].id

      if (fallbackProfileId) {
        await db
          .update(requests)
          .set({ qualityProfileId: fallbackProfileId })
          .where(
            and(
              eq(requests.instance, instance),
              notInArray(requests.qualityProfileId, remoteProfileIds)
            )
          )
      }
    }

    logger.info('Quality profiles synced', { instance, count: profiles.length })
  } catch (error) {
    logger.error('Failed to sync quality profiles', { instance, error: error instanceof Error ? error.message : error })
    throw error
  }
}

/**
 * Get all quality profile configurations (for admin management)
 */
export async function getQualityProfileConfigs(instance: BookshelfInstance = 'ebook') {
  try {
    await ensureDualInstanceSchema()
    const configs = await db
      .select()
      .from(qualityProfileConfigs)
      .where(eq(qualityProfileConfigs.instance, instance))
      .orderBy(qualityProfileConfigs.orderIndex)

    return configs
  } catch (error) {
    logger.error('Failed to get quality profile configs', { instance, error: error instanceof Error ? error.message : error })
    return []
  }
}

/**
 * Get enabled quality profiles in order (for request form dropdown)
 */
export async function getEnabledQualityProfiles(allowedInstances?: BookshelfInstance[]) {
  try {
    await ensureDualInstanceSchema()
    if (allowedInstances && allowedInstances.length === 0) {
      return []
    }

    const whereClause = allowedInstances
      ? and(
          eq(qualityProfileConfigs.enabled, true),
          inArray(qualityProfileConfigs.instance, allowedInstances)
        )
      : eq(qualityProfileConfigs.enabled, true)

    const configs = await db
      .select()
      .from(qualityProfileConfigs)
      .where(whereClause)
      .orderBy(qualityProfileConfigs.orderIndex)

    const sorted = [...configs].sort((a, b) => {
      if (a.instance !== b.instance) {
        return a.instance === 'ebook' ? -1 : 1
      }
      return a.orderIndex - b.orderIndex
    })

    return sorted.map(c => ({
      id: c.profileId,
      name: c.profileName,
      instance: c.instance,
    }))
  } catch (error) {
    logger.error('Failed to get enabled quality profiles', { error: error instanceof Error ? error.message : error })
    return []
  }
}

/**
 * Update quality profile configuration
 */
export async function updateQualityProfileConfig(
  profileId: number,
  updates: { enabled?: boolean; orderIndex?: number },
  instance: BookshelfInstance = 'ebook'
) {
  try {
    await ensureDualInstanceSchema()
    await db
      .update(qualityProfileConfigs)
      .set({ ...updates, updatedAt: new Date() })
      .where(
        and(
          eq(qualityProfileConfigs.instance, instance),
          eq(qualityProfileConfigs.profileId, profileId)
        )
      )

    logger.info('Quality profile config updated', { instance, profileId, updates })
  } catch (error) {
    logger.error('Failed to update quality profile config', { error: error instanceof Error ? error.message : error, instance, profileId })
    throw error
  }
}

/**
 * Reorder quality profiles
 */
export async function reorderQualityProfiles(
  orderedProfileIds: number[],
  instance: BookshelfInstance = 'ebook'
) {
  try {
    await ensureDualInstanceSchema()
    // Update each profile's orderIndex based on position in array
    for (let i = 0; i < orderedProfileIds.length; i++) {
      await db
        .update(qualityProfileConfigs)
        .set({ orderIndex: i, updatedAt: new Date() })
        .where(
          and(
            eq(qualityProfileConfigs.instance, instance),
            eq(qualityProfileConfigs.profileId, orderedProfileIds[i])
          )
        )
    }

    logger.info('Quality profiles reordered', { instance, count: orderedProfileIds.length })
  } catch (error) {
    logger.error('Failed to reorder quality profiles', { instance, error: error instanceof Error ? error.message : error })
    throw error
  }
}
