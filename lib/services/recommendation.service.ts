import {
  db,
  bookCache,
  requests as requestsTable,
  userPreferences,
  users,
  type UserPreferences,
} from '@/lib/db'
import { and, eq, gte, inArray, ne } from 'drizzle-orm'
import { RequestService } from './request.service'
import { BookService } from './book.service'
import type { Book, Author } from '@/types/bookinfo'
import { logger } from '@/lib/utils/logger'

// Half-life = 90 days (requests older than 90 days have 50% weight)
const HALF_LIFE_DAYS = 90
const DECAY_CONSTANT = Math.log(2) / HALF_LIFE_DAYS
const POPULARITY_WINDOW_DAYS = 180
const SHELF_LIMIT = 10
const AUTHOR_MIN_AVG_MATCH_SCORE = 10.0

// Mood and Pace keywords for metadata harvesting and recommendation scoring
export const MOOD_KEYWORDS = ['Dark', 'Mysterious', 'Uplifting', 'Melancholic', 'Whimsical', 'Tense', 'Funny', 'Romantic'];
export const PACE_KEYWORDS = ['Fast-paced', 'Slow-burn', 'Steady'];

interface GenreWeight {
  [genre: string]: number
}

interface AuthorPreference {
  name: string
  weight: number
}

/**
 * Calculate time-based weight for a request using exponential decay
 * More recent requests have higher weight (1.0 = today, 0.5 = 90 days ago)
 */
function calculateTimeWeight(requestDate: Date): number {
  const now = new Date()
  const ageInDays = (now.getTime() - requestDate.getTime()) / (1000 * 60 * 60 * 24)
  return Math.exp(-DECAY_CONSTANT * ageInDays)
}

/**
 * Calculate genre weights from user's request history
 * Returns normalized weights (0-1) for each genre
 */
async function calculateGenreWeights(userId: number): Promise<GenreWeight> {
  const requests = await RequestService.getRequestsByUserId(userId)

  if (requests.length === 0) {
    return {}
  }

  const bookIds = requests.map(r => r.bookId)
  const booksMap = await BookService.getBooksByIds(bookIds)

  const genreScores: GenreWeight = {}

  for (const request of requests) {
    const book = booksMap.get(request.bookId)
    if (!book || !book.genres || book.genres.length === 0) continue

    const timeWeight = calculateTimeWeight(request.requestedAt)

    // Each genre in the book gets the time-weighted score
    for (const genre of book.genres) {
      genreScores[genre] = (genreScores[genre] || 0) + timeWeight
    }
  }

  // Normalize weights to 0-1 range
  const maxScore = Math.max(...Object.values(genreScores))
  if (maxScore === 0) return {}

  const normalizedWeights: GenreWeight = {}
  for (const [genre, score] of Object.entries(genreScores)) {
    normalizedWeights[genre] = score / maxScore
  }

  return normalizedWeights
}

/**
 * Calculate author preferences from user's request history
 * Returns array of {name, weight} sorted by weight descending
 */
async function calculateAuthorPreferences(userId: number): Promise<AuthorPreference[]> {
  const requests = await RequestService.getRequestsByUserId(userId)

  if (requests.length === 0) {
    return []
  }

  const bookIds = requests.map(r => r.bookId)
  const booksMap = await BookService.getBooksByIds(bookIds)

  const authorScores: { [author: string]: number } = {}

  for (const request of requests) {
    const book = booksMap.get(request.bookId)
    if (!book || !book.authors || book.authors.length === 0) continue

    const timeWeight = calculateTimeWeight(request.requestedAt)

    // Primary author gets full weight, co-authors get partial weight
    for (let i = 0; i < book.authors.length; i++) {
      const author = book.authors[i]
      const authorWeight = i === 0 ? timeWeight : timeWeight * 0.5
      authorScores[author] = (authorScores[author] || 0) + authorWeight
    }
  }

  // Normalize and sort
  const maxScore = Math.max(...Object.values(authorScores))
  if (maxScore === 0) return []

  const preferences: AuthorPreference[] = Object.entries(authorScores)
    .map(([name, score]) => ({ name, weight: score / maxScore }))
    .sort((a, b) => b.weight - a.weight)

  return preferences
}

/**
 * Calculate mood preferences from user's request history
 * Returns array of {mood, weight} sorted by weight descending
 */
async function calculateMoodPreferences(userId: number): Promise<{ mood: string, weight: number }[]> {
  const requests = await RequestService.getRequestsByUserId(userId)

  if (requests.length === 0) {
    return []
  }

  const bookIds = requests.map(r => r.bookId)
  const booksMap = await BookService.getBooksByIds(bookIds)

  const moodScores: { [mood: string]: number } = {}

  for (const request of requests) {
    const book = booksMap.get(request.bookId)
    if (!book || !book.genres || book.genres.length === 0) continue

    const timeWeight = calculateTimeWeight(request.requestedAt)

    // Extract moods from book genres/tags
    for (const genre of book.genres) {
      if (MOOD_KEYWORDS.includes(genre)) {
        moodScores[genre] = (moodScores[genre] || 0) + timeWeight
      }
    }
  }

  // Normalize and sort
  const maxScore = Math.max(...Object.values(moodScores))
  if (maxScore === 0) return []

  const preferences = Object.entries(moodScores)
    .map(([mood, score]) => ({ mood, weight: score / maxScore }))
    .sort((a, b) => b.weight - a.weight)

  return preferences
}

/**
 * Calculate pace preferences from user's request history
 * Returns array of {pace, weight} sorted by weight descending
 */
async function calculatePacePreferences(userId: number): Promise<{ pace: string, weight: number }[]> {
  const requests = await RequestService.getRequestsByUserId(userId)

  if (requests.length === 0) {
    return []
  }

  const bookIds = requests.map(r => r.bookId)
  const booksMap = await BookService.getBooksByIds(bookIds)

  const paceScores: { [pace: string]: number } = {}

  for (const request of requests) {
    const book = booksMap.get(request.bookId)
    if (!book || !book.genres || book.genres.length === 0) continue

    const timeWeight = calculateTimeWeight(request.requestedAt)

    // Extract paces from book genres/tags
    for (const genre of book.genres) {
      if (PACE_KEYWORDS.includes(genre)) {
        paceScores[genre] = (paceScores[genre] || 0) + timeWeight
      }
    }
  }

  // Normalize and sort
  const maxScore = Math.max(...Object.values(paceScores))
  if (maxScore === 0) return []

  const preferences = Object.entries(paceScores)
    .map(([pace, score]) => ({ pace, weight: score / maxScore }))
    .sort((a, b) => b.weight - a.weight)

  return preferences
}

/**
 * Extract top N genres from genre weights
 */
function extractTopGenres(genreWeights: GenreWeight, n: number = 5): string[] {
  return Object.entries(genreWeights)
    .sort(([, a], [, b]) => b - a)
    .slice(0, n)
    .map(([genre]) => genre)
}

/**
 * Extract top N authors from author preferences
 */
function extractTopAuthors(authorPreferences: AuthorPreference[], n: number = 5): string[] {
  return authorPreferences.slice(0, n).map(a => a.name)
}

/**
 * Extract top N moods from mood preferences
 */
function extractTopMoods(moodPreferences: { mood: string, weight: number }[], n: number = 3): string[] {
  return moodPreferences.slice(0, n).map(m => m.mood)
}

/**
 * Extract top N paces from pace preferences
 */
function extractTopPaces(pacePreferences: { pace: string, weight: number }[], n: number = 3): string[] {
  return pacePreferences.slice(0, n).map(p => p.pace)
}

/**
 * Count distinct non-system_sync readers per book over the recent window
 */
async function getHouseholdPopularityMap(
  excludeUserId?: number,
  windowDays: number = POPULARITY_WINDOW_DAYS
): Promise<Map<string, { readerCount: number; latestRequestedAt: number }>> {
  const cutoff = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000)
  const conditions = [
    ne(users.username, 'system_sync'),
    gte(requestsTable.requestedAt, cutoff),
  ]
  if (typeof excludeUserId === 'number') {
    conditions.push(ne(requestsTable.userId, excludeUserId))
  }

  const rows = await db
    .select({
      userId: requestsTable.userId,
      bookId: requestsTable.bookId,
      foreignBookId: requestsTable.foreignBookId,
      requestedAt: requestsTable.requestedAt,
    })
    .from(requestsTable)
    .innerJoin(users, eq(requestsTable.userId, users.id))
    .where(and(...conditions))

  const byBook = new Map<string, { readers: Set<number>; latestRequestedAt: number }>()
  for (const row of rows) {
    const canonicalId = String(row.foreignBookId || row.bookId || '').trim()
    if (!canonicalId) continue
    const ts = row.requestedAt instanceof Date ? row.requestedAt.getTime() : 0
    const existing = byBook.get(canonicalId)
    if (existing) {
      existing.readers.add(row.userId)
      if (ts > existing.latestRequestedAt) existing.latestRequestedAt = ts
    } else {
      byBook.set(canonicalId, { readers: new Set([row.userId]), latestRequestedAt: ts })
    }
  }

  const counts = new Map<string, { readerCount: number; latestRequestedAt: number }>()
  for (const [bookId, entry] of byBook.entries()) {
    counts.set(bookId, {
      readerCount: entry.readers.size,
      latestRequestedAt: entry.latestRequestedAt,
    })
  }
  return counts
}

/**
 * Return cached books requested by household readers over the last 180 days,
 * ordered by distinct reader count then rating. Used for zero-request readers.
 */
export async function getHouseholdPopularBooks(
  limit: number = SHELF_LIMIT,
  excludeUserId?: number
): Promise<Book[]> {
  const popularityMap = await getHouseholdPopularityMap(excludeUserId)
  if (popularityMap.size === 0) {
    return []
  }

  const candidateIds = Array.from(popularityMap.keys())
  const cachedRows: Array<{
    id: string
    title: string
    author: string | null
    genres: string | null
    rating: string | null
    publishedDate: string | null
    coverImage: string | null
  }> = []

  const chunkSize = 200
  for (let i = 0; i < candidateIds.length; i += chunkSize) {
    const chunk = candidateIds.slice(i, i + chunkSize)
    const rows = await db
      .select({
        id: bookCache.id,
        title: bookCache.title,
        author: bookCache.author,
        genres: bookCache.genres,
        rating: bookCache.rating,
        publishedDate: bookCache.publishedDate,
        coverImage: bookCache.coverImage,
      })
      .from(bookCache)
      .where(inArray(bookCache.id, chunk))
    cachedRows.push(...rows)
  }

  return cachedRows
    .filter((row) => Boolean(row.title && row.title !== 'Unknown Title' && row.title !== 'Unknown Book'))
    .map((row) => {
      const book = BookService.formatToTargetShape(String(row.id), row)
      const pop = popularityMap.get(String(row.id))!
      return { book, readerCount: pop.readerCount, latestRequestedAt: pop.latestRequestedAt }
    })
    .sort((a, b) => {
      if (b.readerCount !== a.readerCount) return b.readerCount - a.readerCount
      const ratingDiff = (b.book.rating || 0) - (a.book.rating || 0)
      if (ratingDiff !== 0) return ratingDiff
      return b.latestRequestedAt - a.latestRequestedAt
    })
    .slice(0, limit)
    .map((entry) => entry.book)
}

/**
 * Update user preferences based on their current request history
 * Uses time-weighted algorithm to prioritize recent requests
 */
export async function updateUserPreferences(userId: number): Promise<void> {
  try {
    const requests = await RequestService.getRequestsByUserId(userId)

    // If no requests, don't create preferences record
    if (requests.length === 0) {
      logger.debug('No requests found for user, skipping preference update', { userId })
      return
    }

    const genreWeights = await calculateGenreWeights(userId)
    const authorPreferences = await calculateAuthorPreferences(userId)
    const moodPreferences = await calculateMoodPreferences(userId)
    const pacePreferences = await calculatePacePreferences(userId)
    const topGenres = extractTopGenres(genreWeights, 5)
    const topAuthors = extractTopAuthors(authorPreferences, 5)
    const topMoods = extractTopMoods(moodPreferences, 3)
    const topPaces = extractTopPaces(pacePreferences, 3)

    const lastRequestDate = requests.length > 0
      ? requests[0].requestedAt // Already sorted by desc in service
      : null

    // Generate and cache recommendations from local book_cache + household request history
    let recommendedPopularBooks: string[] = []
    let recommendedNewBooks: string[] = []
    let recommendedAuthorBooks: string = '[]' // JSON string of Author objects
    let recommendedAuthorsCount = 0

    try {
      const requestedBookIds = new Set<string>()
      for (const r of requests) {
        if (r.bookId) requestedBookIds.add(String(r.bookId))
        if (r.foreignBookId) requestedBookIds.add(String(r.foreignBookId))
      }

      const authorWeightMap = new Map<string, number>()
      const requestedAuthorsLower = new Set<string>()
      for (const pref of authorPreferences) {
        const normalized = pref.name.trim().toLowerCase()
        if (normalized) {
          authorWeightMap.set(normalized, pref.weight)
          requestedAuthorsLower.add(normalized)
        }
      }

      const topGenresSet = new Set(topGenres)
      const topAuthorsLower = new Set(
        topAuthors.map((a) => a.trim().toLowerCase()).filter(Boolean)
      )

      // Broad genres to de-prioritize (focus on specific genres)
      const broadGenres = new Set([
        'Nonfiction',
        'Fiction',
        'Audiobook',
        'Contemporary',
        'Classics',
        'Writing',
        'Adult',
        'Literature',
        'Biography',
        'Cultural',
        'Adult Fiction',
        'Novels',
        'Biography Memoir' // Too broad, prefer specific "Memoir"
      ])
      const specificGenres = topGenres.filter(g => !broadGenres.has(g))

      const cachedRows = await db
        .select({
          id: bookCache.id,
          title: bookCache.title,
          author: bookCache.author,
          genres: bookCache.genres,
          rating: bookCache.rating,
          publishedDate: bookCache.publishedDate,
          coverImage: bookCache.coverImage,
        })
        .from(bookCache)

      const unrequestedBooksById = new Map<string, Book>()
      const candidateBooks: Book[] = []

      for (const row of cachedRows) {
        const rowId = String(row.id)
        if (requestedBookIds.has(rowId)) {
          if (row.author) {
            requestedAuthorsLower.add(row.author.trim().toLowerCase())
          }
          continue
        }
        if (!row.title || row.title === 'Unknown Title' || row.title === 'Unknown Book') {
          continue
        }

        const book = BookService.formatToTargetShape(rowId, row)
        unrequestedBooksById.set(rowId, book)

        const bookAuthors = (
          book.authors && book.authors.length > 0 ? book.authors : [book.author]
        ).filter(Boolean)
        const matchesTopGenre = (book.genres || []).some((g) => topGenresSet.has(g))
        const matchesTopAuthor = bookAuthors.some((a) =>
          topAuthorsLower.has(a.trim().toLowerCase())
        )

        if (matchesTopGenre || matchesTopAuthor) {
          candidateBooks.push(book)
        }
      }

      logger.info('Loaded local candidate books for recommendations', {
        userId,
        cachedTotal: cachedRows.length,
        candidates: candidateBooks.length,
        specificGenres,
      })

      const scoreBook = (book: Book) => {
        let totalScore = 0
        let specificMatchCount = 0

        for (const genre of book.genres || []) {
          if (genreWeights[genre]) {
            if (broadGenres.has(genre)) {
              totalScore += genreWeights[genre] * 0.3
            } else {
              totalScore += genreWeights[genre] * 3
              specificMatchCount++
            }
          }
        }

        // Bonus for multiple specific genre matches
        if (specificMatchCount >= 2) totalScore *= 1.5
        if (specificMatchCount >= 3) totalScore *= 1.3

        // Author fit bonus so other books by authors this reader reads rank well
        const bookAuthors = (
          book.authors && book.authors.length > 0 ? book.authors : [book.author]
        ).filter(Boolean)
        let maxAuthorWeight = 0
        for (const authorName of bookAuthors) {
          const w = authorWeightMap.get(authorName.trim().toLowerCase()) || 0
          if (w > maxAuthorWeight) maxAuthorWeight = w
        }
        totalScore += maxAuthorWeight * 5

        // Add rating to score (normalize rating 0-5 to 0-1, then multiply)
        const ratingBonus = (book.rating || 0) / 5
        totalScore *= (1 + ratingBonus)

        return { book, matchScore: totalScore, rating: book.rating || 0 }
      }

      const scoredBooks = candidateBooks.map(scoreBook)
      const scoredById = new Map(scoredBooks.map((s) => [s.book.id, s]))

      // Popular: books other non-system_sync readers requested in the last 180 days,
      // sorted by distinct reader count then score; fill remaining slots from top-scored candidates.
      const popularityMap = await getHouseholdPopularityMap(userId)
      const householdPopularCandidates: Array<{
        book: Book
        readerCount: number
        matchScore: number
      }> = []

      for (const [bookId, pop] of popularityMap.entries()) {
        if (pop.readerCount <= 0) continue
        const existingScored = scoredById.get(bookId)
        const unrequestedBook = existingScored?.book ?? unrequestedBooksById.get(bookId)
        if (!unrequestedBook) continue
        const matchScore = existingScored
          ? existingScored.matchScore
          : scoreBook(unrequestedBook).matchScore
        householdPopularCandidates.push({
          book: unrequestedBook,
          readerCount: pop.readerCount,
          matchScore,
        })
      }

      householdPopularCandidates.sort((a, b) => {
        if (b.readerCount !== a.readerCount) return b.readerCount - a.readerCount
        return b.matchScore - a.matchScore
      })

      const popularIds = householdPopularCandidates
        .slice(0, SHELF_LIMIT)
        .map((c) => c.book.id)

      if (popularIds.length < SHELF_LIMIT) {
        const seenPopular = new Set(popularIds)
        const topScoredFill = [...scoredBooks].sort((a, b) => b.matchScore - a.matchScore)
        for (const s of topScoredFill) {
          if (popularIds.length >= SHELF_LIMIT) break
          if (!seenPopular.has(s.book.id)) {
            seenPopular.add(s.book.id)
            popularIds.push(s.book.id)
          }
        }
      }
      recommendedPopularBooks = popularIds

      // New releases: 6 months back to 6 months ahead, sorted by score then date
      const now = new Date()
      const sixMonthsAgo = new Date(now)
      sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6)
      const sixMonthsAhead = new Date(now)
      sixMonthsAhead.setMonth(sixMonthsAhead.getMonth() + 6)

      const recentBooks = scoredBooks.filter(({ book }) => {
        if (!book.publishedDate) return false
        const pubDate = new Date(book.publishedDate)
        return !isNaN(pubDate.getTime()) && pubDate >= sixMonthsAgo && pubDate <= sixMonthsAhead
      })

      const newReleasesSorted = [...recentBooks].sort((a, b) => {
        if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore
        return (
          new Date(b.book.publishedDate!).getTime() -
          new Date(a.book.publishedDate!).getTime()
        )
      })
      recommendedNewBooks = newReleasesSorted.slice(0, SHELF_LIMIT).map((s) => s.book.id)

      logger.info('New releases filtered', {
        userId,
        totalCandidates: candidateBooks.length,
        recentBooks: recentBooks.length,
        recommended: recommendedNewBooks.length,
      })

      // Recommended Authors: authors in cache matching reader's specific genres,
      // excluding authors this reader already requested.
      const authorMap = new Map<string, {
        name: string
        bookCount: number
        specificGenreBookCount: number
        avgRating: number
        totalRating: number
        avgMatchScore: number
        totalMatchScore: number
        genres: Set<string>
        topCoverImage?: string
        topBookScore: number
      }>()

      for (const { book, matchScore } of scoredBooks) {
        const bookSpecificGenres =
          book.genres?.filter((g: string) => !broadGenres.has(g) && specificGenres.includes(g)) || []
        const hasSpecificGenres = bookSpecificGenres.length > 0
        const candidateCover =
          book.coverImage && book.coverImage !== 'null' ? book.coverImage : undefined

        for (const authorName of book.authors || [book.author]) {
          if (!authorName || authorName === 'Unknown Author') continue
          if (requestedAuthorsLower.has(authorName.trim().toLowerCase())) continue

          const existing = authorMap.get(authorName)
          if (existing) {
            existing.bookCount++
            if (hasSpecificGenres) {
              existing.specificGenreBookCount++
            }
            existing.totalRating += (book.rating || 0)
            existing.avgRating = existing.totalRating / existing.bookCount
            existing.totalMatchScore += matchScore
            existing.avgMatchScore = existing.totalMatchScore / existing.bookCount
            book.genres?.forEach((g: string) => existing.genres.add(g))
            if (candidateCover && (!existing.topCoverImage || matchScore > existing.topBookScore)) {
              existing.topCoverImage = candidateCover
              existing.topBookScore = matchScore
            }
          } else {
            authorMap.set(authorName, {
              name: authorName,
              bookCount: 1,
              specificGenreBookCount: hasSpecificGenres ? 1 : 0,
              avgRating: book.rating || 0,
              totalRating: book.rating || 0,
              avgMatchScore: matchScore,
              totalMatchScore: matchScore,
              genres: new Set(book.genres || []),
              topCoverImage: candidateCover,
              topBookScore: candidateCover ? matchScore : -Infinity,
            })
          }
        }
      }

      const rankedRecommendedAuthors = Array.from(authorMap.values())
        .filter((a) => {
          if (a.bookCount < 2) return false
          if (a.specificGenreBookCount < 2) return false
          const specificRatio = a.specificGenreBookCount / a.bookCount
          if (specificRatio < 0.5) return false
          return a.avgMatchScore >= AUTHOR_MIN_AVG_MATCH_SCORE
        })
        .sort((a, b) => {
          if (Math.abs(a.avgMatchScore - b.avgMatchScore) > 2) {
            return b.avgMatchScore - a.avgMatchScore
          }
          if (a.specificGenreBookCount !== b.specificGenreBookCount) {
            return b.specificGenreBookCount - a.specificGenreBookCount
          }
          if (Math.abs(a.avgRating - b.avgRating) > 0.5) {
            return b.avgRating - a.avgRating
          }
          return b.bookCount - a.bookCount
        })
        .slice(0, SHELF_LIMIT)

      const recommendedAuthors: Author[] = rankedRecommendedAuthors.map((authorData) => ({
        id: authorData.name.toLowerCase().replace(/\s+/g, '-'),
        name: authorData.name,
        imageUrl: authorData.topCoverImage,
        description: `Author of ${authorData.bookCount} ${authorData.bookCount === 1 ? 'book' : 'books'} in your favorite genres`,
        bookCount: authorData.bookCount,
        avgRating: authorData.avgRating,
        genres: Array.from(authorData.genres),
      }))

      recommendedAuthorsCount = recommendedAuthors.length
      recommendedAuthorBooks = JSON.stringify(recommendedAuthors)

      logger.info('Author recommendations generated', {
        userId,
        authorCount: recommendedAuthors.length,
        authors: recommendedAuthors.map((a) => a.name),
      })
    } catch (error) {
      logger.error('Failed to generate cached recommendations', { error: error instanceof Error ? error.message : error, userId })
      // Continue anyway with empty recommendations
    }

    await db
      .insert(userPreferences)
      .values({
        userId,
        genreWeights: JSON.stringify(genreWeights),
        authorPreferences: JSON.stringify(authorPreferences),
        topGenres: JSON.stringify(topGenres),
        topAuthors: JSON.stringify(topAuthors),
        topMoods: JSON.stringify(topMoods),
        topPaces: JSON.stringify(topPaces),
        totalRequests: requests.length,
        lastRequestDate,
        recommendedPopularBooks: JSON.stringify(recommendedPopularBooks),
        recommendedNewBooks: JSON.stringify(recommendedNewBooks),
        recommendedAuthorBooks: recommendedAuthorBooks, // Already a JSON string
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: {
          genreWeights: JSON.stringify(genreWeights),
          authorPreferences: JSON.stringify(authorPreferences),
          topGenres: JSON.stringify(topGenres),
          topAuthors: JSON.stringify(topAuthors),
          topMoods: JSON.stringify(topMoods),
          topPaces: JSON.stringify(topPaces),
          totalRequests: requests.length,
          lastRequestDate,
          recommendedPopularBooks: JSON.stringify(recommendedPopularBooks),
          recommendedNewBooks: JSON.stringify(recommendedNewBooks),
          recommendedAuthorBooks: recommendedAuthorBooks, // Already a JSON string
          updatedAt: new Date(),
        },
      })

    logger.info('User preferences updated', {
      userId,
      genreCount: Object.keys(genreWeights).length,
      authorCount: authorPreferences.length,
      totalRequests: requests.length,
      cachedPopular: recommendedPopularBooks.length,
      cachedNew: recommendedNewBooks.length,
      cachedAuthors: recommendedAuthorsCount,
    })
  } catch (error) {
    logger.error('Failed to update user preferences', { error: error instanceof Error ? error.message : error, userId })
    throw error
  }
}

/**
 * Get user preferences from database
 */
export async function getUserPreferences(userId: number): Promise<UserPreferences | null> {
  try {
    const [prefs] = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, userId))

    return prefs || null
  } catch (error) {
    logger.error('Failed to get user preferences', { error: error instanceof Error ? error.message : error, userId })
    return null
  }
}

