import { BookshelfConfig, BookFileResource } from '@/types/bookshelf.types';
import { fetchWithTimeout, apiGet, apiPost, apiPut } from './api';
import { fetchLibraryWithCache } from './cache';
import { logger } from '@/lib/utils/logger';
import { db, libraryBooks, type BookshelfInstance } from '@/lib/db';
import { and, eq, or, like } from 'drizzle-orm';
import {
  getLibraryAuthors,
  getAuthorBooks,
} from './authors';

/**
 * Check if a book already exists in the Bookshelf library
 * Returns the book's status if found, null if not in library
 */
export async function getLibraryBooks(config: BookshelfConfig): Promise<any[]> {
  try {
    return await apiGet<any[]>(config, '/api/v1/book')
  } catch (error) {
    logger.error('Failed to get library books from Bookshelf', { error: error instanceof Error ? error.message : error })
    return []
  }
}

export async function getBook(config: BookshelfConfig, bookId: number): Promise<any> {
  try {
    return await apiGet<any>(config, `/api/v1/book/${bookId}`)
  } catch (error) {
    logger.error(`Failed to get book ${bookId} from Bookshelf`, { error: error instanceof Error ? error.message : error })
    return null
  }
}

export async function getBookEditions(config: BookshelfConfig, bookId: number): Promise<any[]> {
  try {
    return await apiGet<any[]>(config, `/api/v1/edition?bookId=${bookId}`)
  } catch (error) {
    logger.error(`Failed to get editions for book ${bookId} from Bookshelf`, { error: error instanceof Error ? error.message : error })
    return []
  }
}

export async function checkBookInLibrary(
  config: BookshelfConfig,
  foreignBookId: string,
  bookTitle: string,
  authorName: string,
  instance: BookshelfInstance = 'ebook'
): Promise<{
  exists: boolean
  status?: string
  bookshelfId?: number
}> {
  try {
    // 1. Target SQL Query by foreignBookId
    if (foreignBookId) {
      const idMatch = await db
        .select()
        .from(libraryBooks)
        .where(
          and(
            eq(libraryBooks.instance, instance),
            eq(libraryBooks.foreignBookId, foreignBookId)
          )
        )
        .limit(1);

      if (idMatch.length > 0) {
        if (config?.url && config?.apiKey && idMatch[0].bookshelfId) {
          try {
            const liveBook = await apiGet<any>(config, `/api/v1/book/${idMatch[0].bookshelfId}`)
            const foreignIdMatches =
              !foreignBookId ||
              !liveBook?.foreignBookId ||
              String(liveBook.foreignBookId) === String(foreignBookId)

            if (liveBook && liveBook.id && foreignIdMatches) {
              logger.debug('Book found in Bookshelf library (ID match)', {
                instance,
                foreignBookId,
                status: idMatch[0].status,
                bookshelfId: idMatch[0].bookshelfId,
              })

              return {
                exists: true,
                status: idMatch[0].status,
                bookshelfId: idMatch[0].bookshelfId,
              }
            } else if (liveBook && liveBook.id && !foreignIdMatches) {
              logger.warn('Stale bookshelfId collision detected in libraryBooks cache; purging stale entry', {
                instance,
                expectedForeignBookId: foreignBookId,
                actualForeignBookId: liveBook.foreignBookId,
                bookshelfId: idMatch[0].bookshelfId,
              })
              await db
                .delete(libraryBooks)
                .where(
                  and(
                    eq(libraryBooks.instance, instance),
                    eq(libraryBooks.foreignBookId, foreignBookId)
                  )
                )
            }
          } catch (e: any) {
            if (e?.message?.includes('404')) {
              logger.info('Book not found in Bookshelf (404), purging stale entry from libraryBooks cache', {
                instance,
                foreignBookId,
                bookshelfId: idMatch[0].bookshelfId,
              })
              await db
                .delete(libraryBooks)
                .where(
                  and(
                    eq(libraryBooks.instance, instance),
                    eq(libraryBooks.foreignBookId, foreignBookId)
                  )
                )
            } else {
              logger.debug('Book found in Bookshelf library cache (fallback on network error)', {
                instance,
                foreignBookId,
                status: idMatch[0].status,
                bookshelfId: idMatch[0].bookshelfId,
              })
              return {
                exists: true,
                status: idMatch[0].status,
                bookshelfId: idMatch[0].bookshelfId,
              }
            }
          }
        } else {
          logger.debug('Book found in Bookshelf library (ID match)', {
            instance,
            foreignBookId,
            status: idMatch[0].status,
            bookshelfId: idMatch[0].bookshelfId,
          })

          return {
            exists: true,
            status: idMatch[0].status,
            bookshelfId: idMatch[0].bookshelfId || undefined,
          }
        }
      }
    }

    // 2. Fallback SQL Query by Title and Author
    const normalizedTitle = bookTitle.toLowerCase().trim()
    const normalizedAuthor = authorName.toLowerCase().trim()

    // Use a basic SQL like approach to match the title
    // In SQLite, LIKE is case-insensitive
    if (normalizedTitle) {
      const fuzzyMatches = await db
        .select()
        .from(libraryBooks)
        .where(
          and(
            eq(libraryBooks.instance, instance),
            like(libraryBooks.title, `%${normalizedTitle}%`)
          )
        )

      if (fuzzyMatches.length > 0) {
        const exactMatch = fuzzyMatches.find(book => {
          const titleMatches = book.title?.toLowerCase().trim() === normalizedTitle
          const authorMatches = book.authorName?.toLowerCase().trim().includes(normalizedAuthor) ||
                                normalizedAuthor.includes(book.authorName?.toLowerCase().trim() || '')
          return titleMatches && authorMatches
        })

        const finalMatch = exactMatch || (fuzzyMatches.length === 1 ? fuzzyMatches[0] : null)

        if (finalMatch) {
          if (config?.url && config?.apiKey && finalMatch.bookshelfId) {
            try {
              const liveBook = await apiGet<any>(config, `/api/v1/book/${finalMatch.bookshelfId}`)
              if (liveBook && liveBook.id) {
                logger.debug('Book found in Bookshelf library (Fuzzy match)', {
                  instance,
                  title: bookTitle,
                  authorName,
                  status: finalMatch.status,
                  bookshelfId: finalMatch.bookshelfId,
                })

                return {
                  exists: true,
                  status: finalMatch.status,
                  bookshelfId: finalMatch.bookshelfId,
                }
              }
            } catch (e: any) {
              if (e?.message?.includes('404')) {
                logger.info('Fuzzy matched book not found in Bookshelf (404), purging stale entry from libraryBooks cache', {
                  instance,
                  foreignBookId: finalMatch.foreignBookId,
                  bookshelfId: finalMatch.bookshelfId,
                })
                await db
                  .delete(libraryBooks)
                  .where(
                    and(
                      eq(libraryBooks.instance, instance),
                      eq(libraryBooks.foreignBookId, finalMatch.foreignBookId)
                    )
                  )
              } else {
                return {
                  exists: true,
                  status: finalMatch.status,
                  bookshelfId: finalMatch.bookshelfId,
                }
              }
            }
          } else {
            logger.debug('Book found in Bookshelf library (Fuzzy match)', {
              instance,
              title: bookTitle,
              authorName,
              status: finalMatch.status,
              bookshelfId: finalMatch.bookshelfId,
            })

            return {
              exists: true,
              status: finalMatch.status,
              bookshelfId: finalMatch.bookshelfId || undefined,
            }
          }
        }
      }
    }

    logger.debug('Book not found in Bookshelf library', {
      instance,
      foreignBookId,
      searchTitle: bookTitle,
      searchAuthor: authorName,
    });

    return { exists: false };
  } catch (error) {
    logger.error('Failed to check book in local library cache', {
      error,
      instance,
      foreignBookId,
      bookTitle,
      authorName,
    });
    // Return false on error to avoid blocking requests
    return { exists: false };
  }
}

/**
 * Search for books using Bookshelf's unified search endpoint
 * Returns full metadata including description, ratings, and high-res covers
 */
export async function searchBooks(
  config: BookshelfConfig,
  term: string,
  options?: { throwOnError?: boolean }
): Promise<any[]> {
  try {
    const prefixMatch = term.match(/^(goodreads|work|edition|author|isbn|asin):(.+)$/i);
    const encodedTerm = prefixMatch
      ? `${prefixMatch[1]}:${encodeURIComponent(prefixMatch[2])}`
      : encodeURIComponent(term);
    const url = `/api/v1/search?term=${encodedTerm}`;
    logger.debug('Searching books via Bookshelf unified search', { url, term });

    const searchResults = await fetchWithTimeout<any[]>(config, url);

    // Filter to only include book results (not author results) and preserve author/editions
    const bookResults = (searchResults || [])
      .filter((result: any) => result.book)
      .map((result: any) => ({
        ...result.book,
        author: result.book.author || result.author,
        editions: result.book.editions || result.editions,
      }));
    
    logger.debug('Bookshelf search results', { 
      totalResults: (searchResults || []).length,
      bookResults: bookResults.length 
    });
    
    return bookResults;
  } catch (error) {
    logger.error('Failed to search books via Bookshelf', { error: error instanceof Error ? error.message : error, term });
    if (options?.throwOnError) {
      throw error;
    }
    return [];
  }
}

/**
 * Get root folders from Bookshelf
 */
export async function getRootFolders(config: BookshelfConfig): Promise<any[]> {
  try {
    const url = '/api/v1/rootFolder';

    const folders = await fetchWithTimeout<any[]>(config, url);
    return folders;
  } catch (error) {
    logger.error('Failed to get root folders', { error: error instanceof Error ? error.message : error });
    return [];
  }
}

/**
 * Set a book to monitored in Bookshelf (Readarr).
 * Resilient implementation:
 * 1. Attempts Readarr's dedicated bulk monitoring endpoint: PUT /api/v1/book/monitor ({ bookIds: [targetBook.id], monitored: true })
 * 2. If that fails, falls back to updating the full book entity via PUT /api/v1/book/{id}
 */
async function setBookMonitored(
  config: BookshelfConfig,
  targetBook: any,
  author: any,
  bookData: {
    qualityProfileId?: number;
    rootFolderPath?: string;
  }
): Promise<void> {
  try {
    logger.info('Setting book to monitored via /api/v1/book/monitor', {
      bookId: targetBook.id,
      foreignBookId: targetBook.foreignBookId,
    });
    await apiPut(config, '/api/v1/book/monitor', {
      bookIds: [targetBook.id],
      monitored: true,
    });
    logger.info('Successfully set book to monitored via /api/v1/book/monitor', {
      bookId: targetBook.id,
    });
  } catch (monitorError) {
    logger.warn('Failed to monitor book via /api/v1/book/monitor, attempting fallback PUT /api/v1/book/:id', {
      bookId: targetBook.id,
      error: monitorError instanceof Error ? monitorError.message : monitorError,
    });

    const editions = Array.isArray(targetBook.editions) && targetBook.editions.length > 0
      ? (() => {
          const monitoredIdx = Math.max(
            0,
            targetBook.editions.findIndex((ed: any) => Boolean(ed.monitored))
          );
          return targetBook.editions.map((ed: any, idx: number) => ({
            ...ed,
            monitored: idx === monitoredIdx,
          }));
        })()
      : [{
          foreignEditionId: targetBook.foreignEditionId || '0',
          monitored: true,
        }];

    const updatePayload = {
      ...targetBook,
      monitored: true,
      qualityProfileId: bookData.qualityProfileId || targetBook.qualityProfileId,
      rootFolderPath: bookData.rootFolderPath || targetBook.rootFolderPath || author?.rootFolderPath,
      authorId: author?.id || targetBook.authorId,
      addOptions: { searchForNewBook: true },
      author: {
        ...(targetBook.author || author),
        qualityProfileId: bookData.qualityProfileId || author?.qualityProfileId,
        metadataProfileId: 1,
        rootFolderPath: bookData.rootFolderPath || author?.rootFolderPath,
        monitored: true,
        monitorNewItems: 'none',
      },
      editions,
    };

    await apiPut<any>(config, `/api/v1/book/${targetBook.id}`, updatePayload);
    logger.info('Successfully updated book via PUT /api/v1/book/:id fallback', {
      bookId: targetBook.id,
    });
  }
}

/**
 * Add a book to Bookshelf using Readarr's native Book-First workflow:
 * 1. Fast local library check matching strictly on foreignAuthorId (homonym isolation).
 * 2. Search for book candidate via /api/v1/search?term=work:${foreignBookId} (fallback: title + author).
 * 3. Pre-existing database check: if candidate.id > 0 or book exists in author catalogue,
 *    monitor via PUT /api/v1/book/monitor (prevents SQLite UNIQUE constraint crash).
 * 4. Construct native payload matching Readarr's getNewBook.js:
 *    - Omit author.addOptions.monitor (keeps author monitored)
 *    - author.addOptions.booksToMonitor = [foreignBookId] (monitors ONLY the requested book)
 *    - Strictly 1 monitored edition (LINQ .Single() compliance)
 *    - POST /api/v1/book
 * 5. Strict no-fallback policy: returns { success: false, error: ... } on any failure;
 *    never falls back to Author-First catalogue polling.
 */
export async function addBook(
  config: BookshelfConfig,
  bookData: {
    title: string;
    author: string;
    foreignBookId: string;
    foreignAuthorId?: string;
    qualityProfileId: number;
    rootFolderPath: string;
  }
): Promise<{
  success: boolean;
  bookshelfId?: number;
  foreignBookId?: string;
  error?: string;
  requiresManualIntervention?: boolean;
  message?: string;
}> {
  try {
    const clean = (str: string) => (str || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    const cleanedTargetAuthor = clean(bookData.author);
    const cleanedTargetTitle = clean(bookData.title);

    let targetForeignAuthorId = bookData.foreignAuthorId ? String(bookData.foreignAuthorId).trim() : '';
    let targetForeignBookId = String(bookData.foreignBookId || '').trim();

    logger.info('addBook: Starting native Book-First addition flow', {
      title: bookData.title,
      author: bookData.author,
      targetForeignBookId,
      targetForeignAuthorId,
    });

    // -------------------------------------------------------------------------
    // Step 1: Fast Local Library Check (when foreignAuthorId is known)
    // -------------------------------------------------------------------------
    let libraryAuthors: any[] = [];
    try {
      libraryAuthors = await getLibraryAuthors(config);
    } catch (libErr) {
      logger.warn('addBook: Failed to fetch library authors for local pre-check', {
        error: libErr instanceof Error ? libErr.message : libErr,
      });
    }

    let existingAuthor: any = null;
    if (targetForeignAuthorId && Array.isArray(libraryAuthors) && libraryAuthors.length > 0) {
      existingAuthor = libraryAuthors.find(
        (a: any) => String(a.foreignAuthorId) === targetForeignAuthorId
      );
    }

    if (existingAuthor) {
      logger.info('addBook: Found matching author in Readarr library by foreignAuthorId', {
        authorId: existingAuthor.id,
        authorName: existingAuthor.authorName,
        foreignAuthorId: existingAuthor.foreignAuthorId,
      });

      try {
        const authorBooks = await getAuthorBooks(config, existingAuthor.id);
        const existingBook = authorBooks.find((b: any) =>
          (targetForeignBookId && String(b.foreignBookId) === targetForeignBookId) ||
          clean(b.title) === cleanedTargetTitle
        );

        if (existingBook && Number(existingBook.id) > 0) {
          logger.info('addBook: Book already exists in Readarr local library, setting monitored', {
            bookId: existingBook.id,
            foreignBookId: existingBook.foreignBookId,
            title: existingBook.title,
          });

          await setBookMonitored(config, existingBook, existingAuthor, bookData);

          try {
            await apiPost(config, '/api/v1/command', {
              name: 'BookSearch',
              bookIds: [existingBook.id],
            });
            logger.info('addBook: Dispatched BookSearch command for existing book', { bookId: existingBook.id });
          } catch (cmdErr) {
            logger.warn('addBook: Failed to dispatch BookSearch command for existing book', {
              error: cmdErr instanceof Error ? cmdErr.message : cmdErr,
              bookId: existingBook.id,
            });
          }

          return {
            success: true,
            bookshelfId: existingBook.id,
            foreignBookId: String(existingBook.foreignBookId || targetForeignBookId),
          };
        }
      } catch (authorBooksErr) {
        logger.warn('addBook: Error checking author books for pre-existing book', {
          error: authorBooksErr instanceof Error ? authorBooksErr.message : authorBooksErr,
          authorId: existingAuthor.id,
        });
      }
    }

    // -------------------------------------------------------------------------
    // Step 2: Search for Book Candidate via /api/v1/search
    // -------------------------------------------------------------------------
    const findCandidateMatch = (candidates: any[]) => {
      if (!Array.isArray(candidates) || candidates.length === 0) return null;

      // 1. Strict foreignBookId match
      if (targetForeignBookId) {
        const idMatch = candidates.find((b: any) => String(b.foreignBookId) === targetForeignBookId);
        if (idMatch) return idMatch;
      }

      // 2. Strict title and author match (with homonym foreignAuthorId guard)
      const titleAuthorMatch = candidates.find((b: any) => {
        const titleMatches = clean(b.title) === cleanedTargetTitle;
        if (!titleMatches) return false;

        // Check foreignAuthorId conflict if known
        const candidateAuthorId = b.author?.foreignAuthorId ? String(b.author.foreignAuthorId) : '';
        if (targetForeignAuthorId && candidateAuthorId && candidateAuthorId !== targetForeignAuthorId) {
          return false; // Reject homonym author with different ID
        }

        const candidateAuthorName = clean(b.author?.authorName || b.author?.authorNameLastFirst || '');
        const authorMatches = !cleanedTargetAuthor || candidateAuthorName === cleanedTargetAuthor;
        return authorMatches;
      });

      return titleAuthorMatch || null;
    };

    let searchCandidates: any[] = [];
    if (targetForeignBookId) {
      const searchTerm = /^(work|edition|goodreads):/i.test(targetForeignBookId)
        ? targetForeignBookId
        : `work:${targetForeignBookId}`;
      searchCandidates = await searchBooks(config, searchTerm, { throwOnError: true });
    }

    let candidate = findCandidateMatch(searchCandidates);

    // Fallback: search by "${bookData.title} ${bookData.author}" ONLY if ID search returned empty (no error)
    if (!candidate) {
      logger.info('addBook: Candidate not found via foreignBookId search, falling back to title + author search', {
        title: bookData.title,
        author: bookData.author,
      });
      const textSearchCandidates = await searchBooks(config, `${bookData.title} ${bookData.author}`, { throwOnError: true });
      candidate = findCandidateMatch(textSearchCandidates);
    }

    if (!candidate) {
      logger.error('addBook: Book candidate could not be found in Readarr search', {
        title: bookData.title,
        author: bookData.author,
        targetForeignBookId,
      });
      return {
        success: false,
        error: `Book "${bookData.title}" by ${bookData.author} could not be found in Readarr search`,
      };
    }

    // -------------------------------------------------------------------------
    // Step 3: Check If Candidate Is Already in Readarr Database
    // -------------------------------------------------------------------------
    const candidateForeignAuthorId = String(
      candidate.author?.foreignAuthorId || candidate.foreignAuthorId || targetForeignAuthorId || ''
    );

    if (!existingAuthor && candidateForeignAuthorId && Array.isArray(libraryAuthors) && libraryAuthors.length > 0) {
      existingAuthor = libraryAuthors.find(
        (a: any) => String(a.foreignAuthorId) === candidateForeignAuthorId
      );
    }

    let existingDbBookId = Number(candidate.id) > 0 ? Number(candidate.id) : 0;
    let existingDbBook = existingDbBookId > 0 ? candidate : null;

    if (!existingDbBook && existingAuthor) {
      try {
        const authorBooks = await getAuthorBooks(config, existingAuthor.id);
        const matchInAuthor = authorBooks.find((b: any) =>
          (candidate.foreignBookId && String(b.foreignBookId) === String(candidate.foreignBookId)) ||
          (targetForeignBookId && String(b.foreignBookId) === targetForeignBookId) ||
          clean(b.title) === cleanedTargetTitle
        );
        if (matchInAuthor && Number(matchInAuthor.id) > 0) {
          existingDbBookId = Number(matchInAuthor.id);
          existingDbBook = matchInAuthor;
        }
      } catch (err) {
        logger.warn('addBook: Failed checking existing author books for candidate', {
          error: err instanceof Error ? err.message : err,
        });
      }
    }

    if (existingDbBook && existingDbBookId > 0) {
      logger.info('addBook: Candidate already exists in Readarr DB, setting monitored', {
        bookId: existingDbBookId,
        foreignBookId: candidate.foreignBookId,
        title: candidate.title,
      });

      await setBookMonitored(
        config,
        { ...candidate, id: existingDbBookId },
        existingAuthor || candidate.author,
        bookData
      );

      try {
        await apiPost(config, '/api/v1/command', {
          name: 'BookSearch',
          bookIds: [existingDbBookId],
        });
        logger.info('addBook: Dispatched BookSearch command for existing candidate', { bookId: existingDbBookId });
      } catch (cmdErr) {
        logger.warn('addBook: Failed to dispatch BookSearch command for existing candidate', {
          error: cmdErr instanceof Error ? cmdErr.message : cmdErr,
          bookId: existingDbBookId,
        });
      }

      return {
        success: true,
        bookshelfId: existingDbBookId,
        foreignBookId: String(candidate.foreignBookId || targetForeignBookId),
      };
    }

    // -------------------------------------------------------------------------
    // Step 4: Construct & POST Native Readarr "Add Book" Payload
    // -------------------------------------------------------------------------
    const resolvedForeignBookId = String(candidate.foreignBookId || targetForeignBookId);
    const isExistingAuthor = Boolean(existingAuthor?.id || Number(candidate.author?.id) > 0);
    const resolvedAuthor = existingAuthor || candidate.author || {};
    const resolvedForeignAuthorId = candidateForeignAuthorId || targetForeignAuthorId || String(resolvedAuthor.foreignAuthorId || '');
    if (!resolvedForeignAuthorId) {
      logger.error('addBook: Missing required foreignAuthorId for Readarr BookController PostValidator', {
        candidate,
        targetForeignAuthorId,
      });
      return {
        success: false,
        error: `Cannot add "${bookData.title}": Missing foreignAuthorId required by Bookshelf`,
      };
    }

    const resolvedRootFolder = resolvedAuthor.rootFolderPath || bookData.rootFolderPath;
    const resolvedQualityProfileId = resolvedAuthor.qualityProfileId || bookData.qualityProfileId;
    const resolvedMetadataProfileId = resolvedAuthor.metadataProfileId || 1;

    const editions = Array.isArray(candidate.editions) && candidate.editions.length > 0
      ? (() => {
          const monitoredIdx = Math.max(
            0,
            candidate.editions.findIndex((ed: any) => Boolean(ed.monitored))
          );
          return candidate.editions.map((ed: any, idx: number) => ({
            ...ed,
            monitored: idx === monitoredIdx,
          }));
        })()
      : undefined;

    const payload = {
      ...candidate,
      foreignBookId: resolvedForeignBookId,
      monitored: true,
      qualityProfileId: bookData.qualityProfileId,
      rootFolderPath: resolvedRootFolder,
      authorId: resolvedAuthor.id || 0,
      addOptions: {
        addType: 'automatic',
        searchForNewBook: true,
      },
      author: isExistingAuthor
        ? {
            ...(candidate.author || {}),
            ...resolvedAuthor,
            foreignAuthorId: resolvedForeignAuthorId,
            qualityProfileId: resolvedQualityProfileId,
            metadataProfileId: resolvedMetadataProfileId,
            rootFolderPath: resolvedRootFolder,
          }
        : {
            ...(candidate.author || {}),
            foreignAuthorId: resolvedForeignAuthorId,
            qualityProfileId: bookData.qualityProfileId,
            metadataProfileId: resolvedMetadataProfileId,
            rootFolderPath: resolvedRootFolder,
            monitored: true,
            monitorNewItems: 'none',
            addOptions: {
              booksToMonitor: [resolvedForeignBookId],
              searchForMissingBooks: false,
            },
          },
      ...(editions ? { editions } : {}),
    };

    logger.info('addBook: Dispatching native POST /api/v1/book', {
      title: candidate.title,
      foreignBookId: resolvedForeignBookId,
      isExistingAuthor,
      authorId: payload.authorId,
      rootFolderPath: resolvedRootFolder,
      qualityProfileId: payload.qualityProfileId,
    });

    const addedBook = await apiPost<any>(config, '/api/v1/book', payload);

    if (!addedBook || !addedBook.id) {
      logger.error('addBook: Readarr POST /api/v1/book did not return a valid book ID', { addedBook });
      return {
        success: false,
        error: 'Readarr POST /api/v1/book did not return a valid book ID',
      };
    }

    logger.info('addBook: Successfully added book via POST /api/v1/book', {
      bookId: addedBook.id,
      foreignBookId: addedBook.foreignBookId || resolvedForeignBookId,
      title: addedBook.title,
      monitored: addedBook.monitored,
    });

    if (addedBook.monitored === false) {
      logger.info('addBook: Added book returned unmonitored, updating to monitored', { bookId: addedBook.id });
      await setBookMonitored(config, addedBook, addedBook.author || resolvedAuthor, bookData);
    }

    // Safety net: Dispatch BookSearch command so Readarr searches indexers immediately
    try {
      await apiPost(config, '/api/v1/command', {
        name: 'BookSearch',
        bookIds: [addedBook.id],
      });
      logger.info('addBook: BookSearch command dispatched for newly added book', { bookId: addedBook.id });
    } catch (searchCmdErr) {
      logger.warn('addBook: Failed to dispatch BookSearch command for newly added book', {
        error: searchCmdErr instanceof Error ? searchCmdErr.message : searchCmdErr,
        bookId: addedBook.id,
      });
    }

    return {
      success: true,
      bookshelfId: addedBook.id,
      foreignBookId: String(addedBook.foreignBookId || resolvedForeignBookId),
    };
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      return { success: false, error: 'Bookshelf Connection Timeout' };
    }
    logger.error('addBook: Unexpected error occurred', {
      error: error instanceof Error ? error.message : error,
      bookData,
    });
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error during book addition',
    };
  }
}

/**
 * Get status of a specific book from Bookshelf
 * @param config - Bookshelf configuration
 * @param bookId - The book ID in Bookshelf (stored as bookshelfId in requests)
 * @param foreignBookId - The Goodreads book ID we're monitoring
 * @param title - The book title for fallback matching
 */
export async function getAuthorBookStatus(
  config: BookshelfConfig,
  bookId: number,
  foreignBookId: string,
  title: string
): Promise<{
  status: 'available' | 'downloading' | 'missing' | 'error'
  bookFileCount?: number
  bookshelfId?: number
  error?: string
  releaseDate?: string
}> {
  try {
    // Get single book directly by its Readarr bookId
    const url = `/api/v1/book/${bookId}`;

    logger.debug('Checking book status in Bookshelf', {
      url,
      bookId,
      foreignBookId,
      title
    });

    let book: any;
    try {
      book = await fetchWithTimeout<any>(config, url);
      if (
        book &&
        foreignBookId &&
        book.foreignBookId &&
        String(book.foreignBookId) !== String(foreignBookId)
      ) {
        logger.warn('Bookshelf ID collision detected during status check; falling back to foreignBookId lookup', {
          bookId,
          expectedForeignBookId: foreignBookId,
          actualForeignBookId: book.foreignBookId,
        })
        throw new Error('404: ForeignBookId mismatch on bookshelfId')
      }
    } catch (err: any) {
      if (err.message && err.message.includes('404')) {
        logger.debug('Book not found by ID in Bookshelf, attempting self-healing via library cache', {
          bookId,
          foreignBookId,
          title
        });

        // Try self-healing via cache and foreignBookId
        try {
          const library = await fetchLibraryWithCache(config);
          const matchedBook = library.find((b: any) => String(b.foreignBookId) === String(foreignBookId));

          if (matchedBook && matchedBook.id) {
            logger.info('Self-healing successful: found book by foreignBookId', {
              oldBookId: bookId,
              newBookId: matchedBook.id,
              foreignBookId
            });
            book = matchedBook;
          } else {
            logger.error('Book not found in Bookshelf after self-healing attempt', {
              bookId,
              foreignBookId,
              title
            });
            return {
              status: 'error',
              bookshelfId: undefined,
              error: 'Book not found in Bookshelf'
            };
          }
        } catch (healingErr) {
          logger.error('Self-healing attempt failed', { error: healingErr });
          return {
            status: 'error',
            bookshelfId: undefined,
            error: 'Book not found in Bookshelf and self-healing failed'
          };
        }
      } else {
        throw err;
      }
    }

    if (!book || !book.id) {
      logger.error('Invalid book response from Bookshelf', {
        bookId: book?.id || bookId,
        foreignBookId,
        title
      });
      return {
        status: 'error',
        bookshelfId: undefined,
        error: 'Invalid book response from Bookshelf'
      };
    }

    const bookFileCount = book.statistics?.bookFileCount || 0;
    const hasFile = book.hasFile === true;
    const releaseDate = book.releaseDate;

    logger.debug('Book status retrieved', {
      bookId: book.id,
      foreignBookId: book.foreignBookId,
      bookFileCount,
      hasFile,
      grabbed: book.grabbed,
      monitored: book.monitored,
      releaseDate
    });

    // Determine status based on book data
    if (bookFileCount > 0 || hasFile) {
      return {
        status: 'available',
        bookFileCount,
        bookshelfId: book.id,
        releaseDate
      };
    }

    if (book.grabbed === true) {
      return {
        status: 'downloading',
        bookFileCount: 0,
        bookshelfId: book.id,
        releaseDate
      };
    }

    return {
      status: 'missing',
      bookFileCount: 0,
      bookshelfId: book.id,
      releaseDate
    };
  } catch (error) {
    logger.error('Failed to get book status from Bookshelf', {
      error,
      bookId,
      foreignBookId,
      title
    });
    return {
      status: 'error',
      bookshelfId: undefined,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

/**
 * Trigger a background book search in Bookshelf
 * @param config - Bookshelf configuration
 * @param bookIds - The book IDs to search for
 */
export async function triggerBookSearch(
  config: BookshelfConfig,
  bookIds: number[]
): Promise<{ success: boolean; error?: string }> {
  try {
    const url = `/api/v1/command`;
    logger.debug('Triggering BookSearch command in Bookshelf', { url, bookIds });

    await fetchWithTimeout<any>(config, url, {
      method: 'POST',
      body: JSON.stringify({
        name: 'BookSearch',
        bookIds
      }),
    });

    return { success: true };
  } catch (error: any) {
    if (error.name === 'AbortError') return { success: false, error: 'Bookshelf Connection Timeout' };
    logger.error('Failed to trigger book search in Bookshelf', { error: error instanceof Error ? error.message : error, bookIds });
    return { success: false, error: error.message };
  }
}

/**
 * Fetch on-disk BookFile records attached to a specific Bookshelf bookId.
 * Enforces a strict integer bookId guard (unfiltered /api/v1/bookfile returns HTTP 500)
 * and an explicit 8-second AbortController timeout.
 */
export async function getBookFiles(
  config: BookshelfConfig,
  bookId: number
): Promise<BookFileResource[]> {
  if (!Number.isInteger(bookId) || bookId <= 0) {
    throw new Error('Valid integer bookId is required');
  }

  const timeoutMs = 8_000;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const endpoint = `/api/v1/bookfile?bookId=${bookId}`;
  const url = `${config.url.replace(/\/$/, '')}${endpoint}`;

  try {
    logger.debug('Fetching book files from Bookshelf', { bookId, endpoint });
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': config.apiKey,
      },
    });

    const text = await response.text();

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new Error('Authentication failed: Invalid API key');
      }
      const snippet = text ? `: ${text.slice(0, 200).replace(/\s+/g, ' ').trim()}` : '';
      throw new Error(
        `Bookshelf API error: ${response.status} ${response.statusText}${snippet}`
      );
    }

    if (!text || text.trim() === '') {
      return [];
    }

    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) {
      throw new Error('Unexpected non-array response from Bookshelf /api/v1/bookfile');
    }

    return parsed as BookFileResource[];
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      logger.error('Bookshelf getBookFiles request timed out', {
        bookId,
        timeoutMs,
      });
      throw new Error(`Bookshelf getBookFiles timed out after ${timeoutMs}ms`);
    }
    logger.error('Failed to fetch book files from Bookshelf', {
      bookId,
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}
