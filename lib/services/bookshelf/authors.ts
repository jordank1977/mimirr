import type { BookshelfConfig } from '@/types/bookshelf.types';
import { apiGet } from './api';
import { logger } from '@/lib/utils/logger';

/**
 * Fetch all authors currently existing in Bookshelf's local library.
 */
export async function getLibraryAuthors(config: BookshelfConfig): Promise<any[]> {
  try {
    return await apiGet<any[]>(config, '/api/v1/author');
  } catch (error) {
    logger.error('Failed to get library authors from Bookshelf', {
      error: error instanceof Error ? error.message : error,
    });
    return [];
  }
}

/**
 * Fetch all books belonging to a specific author from Bookshelf.
 */
export async function getAuthorBooks(
  config: BookshelfConfig,
  authorId: number
): Promise<any[]> {
  try {
    const url = `/api/v1/book?authorId=${authorId}`;
    logger.debug('Fetching books for author from Bookshelf', { url, authorId });
    const books = await apiGet<any[]>(config, url);
    return Array.isArray(books) ? books : [];
  } catch (error) {
    logger.error('Failed to get author books from Bookshelf', {
      error: error instanceof Error ? error.message : error,
      authorId,
    });
    return [];
  }
}
