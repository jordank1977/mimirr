/**
 * BookshelfService - Facade Pattern
 * 
 * This service maintains the original API footprint by delegating
 * all methods to the new submodule implementations in ./bookshelf/
 */

import { logger } from '@/lib/utils/logger'
import type { BookshelfConfig, QualityProfile } from '@/types/bookshelf.types'

// Import submodule functions
import * as BooksAPI from './bookshelf/books'
import * as AuthorsAPI from './bookshelf/authors'
import * as QualityProfilesAPI from './bookshelf/quality-profiles'

export class BookshelfService {
  // ============================================================
  // Connection & API
  // ============================================================

  /**
   * Test connection to Bookshelf
   */
  static async testConnection(config: BookshelfConfig): Promise<boolean> {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 8000)

    try {
      const cleanUrl = config.url.replace(/\/$/, '')
      logger.trace('Testing connection to Bookshelf API', { url: cleanUrl })
      const response = await fetch(`${cleanUrl}/api/v1/system/status`, {
        headers: {
          'X-Api-Key': config.apiKey,
        },
        signal: controller.signal,
      })

      logger.trace('Bookshelf API connection response', { url: cleanUrl, status: response.status })
      if (!response.ok) return false

      const contentType = response.headers.get('content-type') || ''
      if (!contentType.includes('application/json')) {
        logger.warn('Bookshelf returned non-JSON response during connection test', { contentType })
        return false
      }

      const data = await response.json()
      return !!(data && (data.version || data.appName))
    } catch (error) {
      logger.error('Bookshelf connection test failed', { error: error instanceof Error ? error.message : error })
      return false
    } finally {
      clearTimeout(timeoutId)
    }
  }

  // ============================================================
  // Books API (delegated to ./bookshelf/books.ts)
  // ============================================================

  static checkBookInLibrary = BooksAPI.checkBookInLibrary
  static getLibraryBooks = BooksAPI.getLibraryBooks
  static getBook = BooksAPI.getBook
  static getBookEditions = BooksAPI.getBookEditions
  static searchBooks = BooksAPI.searchBooks
  static triggerBookSearch = BooksAPI.triggerBookSearch
  static getRootFolders = BooksAPI.getRootFolders
  static addBook = BooksAPI.addBook
  static getAuthorBookStatus = BooksAPI.getAuthorBookStatus
  static getBookFiles = BooksAPI.getBookFiles

  // ============================================================
  // Authors API (delegated to ./bookshelf/authors.ts)
  // ============================================================

  static getLibraryAuthors = AuthorsAPI.getLibraryAuthors
  static getAuthorBooks = AuthorsAPI.getAuthorBooks

  // ============================================================
  // Quality Profiles API (delegated to ./bookshelf/quality-profiles.ts)
  // ============================================================

  static getQualityProfiles = QualityProfilesAPI.getQualityProfiles
  static syncQualityProfiles = QualityProfilesAPI.syncQualityProfiles
  static getQualityProfileConfigs = QualityProfilesAPI.getQualityProfileConfigs
  static getEnabledQualityProfiles = QualityProfilesAPI.getEnabledQualityProfiles
  static updateQualityProfileConfig = QualityProfilesAPI.updateQualityProfileConfig
  static reorderQualityProfiles = QualityProfilesAPI.reorderQualityProfiles
}

// ============================================================
// Re-export types for backward compatibility with existing imports
// e.g., import { BookshelfConfig } from '@/lib/services/bookshelf.service'
// ============================================================

export type { BookshelfConfig, QualityProfile, BookFileResource } from '@/types/bookshelf.types'
