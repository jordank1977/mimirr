import { BookshelfConfig } from '@/types/bookshelf.types';
import { fetchWithTimeout } from './api';
import { logger } from '@/lib/utils/logger';

interface LibraryCacheEntry {
  data: any[];
  timestamp: number;
}

const libraryCaches = new Map<string, LibraryCacheEntry>();
const libraryFetchPromises = new Map<string, Promise<any[]>>();

const CACHE_DURATION = 60 * 1000; // 60 seconds

/**
 * Fetch the entire Bookshelf library with per-instance caching.
 * Returns cached data if still valid, or fetches fresh data.
 */
export async function fetchLibraryWithCache(
  config: BookshelfConfig
): Promise<any[]> {
  const cacheKey = config.url.replace(/\/$/, '');
  const now = Date.now();

  // Check if we have a valid cache for this instance URL
  const cached = libraryCaches.get(cacheKey);
  if (cached && now - cached.timestamp < CACHE_DURATION) {
    logger.debug('Using cached Bookshelf library', {
      cacheKey,
      count: cached.data.length,
      age: `${((now - cached.timestamp) / 1000).toFixed(1)}s`,
    });
    return cached.data;
  }

  // Check if a fetch is already in progress for this instance URL
  const inFlight = libraryFetchPromises.get(cacheKey);
  if (inFlight) {
    logger.debug('Waiting for in-progress Bookshelf library fetch', { cacheKey });
    return inFlight;
  }

  // Start a new fetch
  logger.debug('Fetching fresh Bookshelf library', { cacheKey });

  const fetchPromise = (async () => {
    try {
      const data = await fetchWithTimeout<any[]>(config, '/api/v1/book');

      // Update cache for this instance URL
      libraryCaches.set(cacheKey, {
        data,
        timestamp: Date.now(),
      });
      logger.debug('Bookshelf library cache updated', { cacheKey, count: data.length });

      return data;
    } catch (error) {
      logger.error('Failed to fetch books from Bookshelf library', {
        cacheKey,
        error: error instanceof Error ? error.message : error,
      });
      return [];
    } finally {
      libraryFetchPromises.delete(cacheKey);
    }
  })();

  libraryFetchPromises.set(cacheKey, fetchPromise);
  return fetchPromise;
}
