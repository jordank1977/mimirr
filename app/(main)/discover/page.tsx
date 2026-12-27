'use client'
import { logToClient } from "@/lib/utils/client-logger"

import { useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Search } from 'lucide-react'
import { BookGrid } from '@/components/book/book-grid'
import { AuthorGrid } from '@/components/author/author-grid'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import type { Book, Author } from '@/types/bookinfo'

export default function DiscoverPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [personalizedBooks, setPersonalizedBooks] = useState<{
    hasRequests: boolean
    popularForYou: Book[]
    newForYou: Book[]
    authorsForYou: Author[]
  } | null>(null)
  const [searchResults, setSearchResults] = useState<Book[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [searchState, setSearchState] = useState<'idle' | 'searching' | 'loading-details' | 'success' | 'error'>('idle')
  const [hasSearched, setHasSearched] = useState(false)

  // Sync search state with URL params on mount and when params change
  useEffect(() => {
    const query = searchParams.get('q')
    if (query) {
      setSearchQuery(query)
      setHasSearched(true)
      // Perform search
      const performSearch = async () => {
        const CACHE_KEY = `mimirr_search_${query}`

        // Try to read from session storage first
        try {
          const cachedData = sessionStorage.getItem(CACHE_KEY)
          if (cachedData) {
            const parsedData = JSON.parse(cachedData)
            setSearchResults(parsedData)
            setSearchState('success')
            return
          }
        } catch (e) {
          logToClient('warn', 'Failed to parse cached search data', { error: e instanceof Error ? e.message : e })
        }

        setSearchState('searching')
        setSearchResults([])
        try {
          const { searchReadarrBooks, fetchReadarrBookDetails } = await import('@/app/actions/search')

          // Step 1: Initial Search
          const initialBooks = await searchReadarrBooks(query)

          if (!initialBooks || initialBooks.length === 0) {
            setSearchState('success')
            try {
              sessionStorage.setItem(CACHE_KEY, JSON.stringify([]))
            } catch (e) {
              logToClient('warn', 'Failed to cache search data due to storage limit', { error: e instanceof Error ? e.message : e })
            }
            return
          }

          // Step 2: Fetch Details
          setSearchState('loading-details')

          const detailedBooks = await Promise.all(
            initialBooks.map(async (book: any) => {
              return await fetchReadarrBookDetails(book)
            })
          )

          setSearchResults(detailedBooks as any)
          setSearchState('success')

          // Cache the final results
          try {
            sessionStorage.setItem(CACHE_KEY, JSON.stringify(detailedBooks))
          } catch (e) {
            logToClient('warn', 'Failed to cache search data due to storage limit', { error: e instanceof Error ? e.message : e })
          }

        } catch (error) {
          logToClient('error', 'Search error:', { error: error instanceof Error ? error.message : error })
          setSearchResults([])
          setSearchState('error')
        }
      }
      performSearch()
    } else {
      // Clear search state when no query param
      setSearchQuery('')
      setSearchResults([])
      setSearchState('idle')
      setHasSearched(false)
    }
  }, [searchParams])

  useEffect(() => {
    async function fetchBooks() {
      try {
        const personalizedResponse = await fetch('/api/discover/personalized?limit=10')
        const personalizedData = await personalizedResponse.json()

        setPersonalizedBooks(personalizedData)
      } catch (error) {
        logToClient('error', 'Failed to fetch books:', { error: error instanceof Error ? error.message : error })
      } finally {
        setLoading(false)
      }
    }

    fetchBooks()
  }, [])

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!searchQuery.trim()) return

    // Update URL with search query
    router.push(`/discover?q=${encodeURIComponent(searchQuery.trim())}`)
  }

  const clearSearch = () => {
    // Navigate to /discover without query params
    router.push('/discover')
  }

  const isSearching = searchState === 'searching' || searchState === 'loading-details'

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <p className="text-sm text-foreground-muted">Loading catalog</p>
      </div>
    )
  }

  return (
    <div className="space-y-10 md:space-y-12">
      <div className="border-b border-border pb-8 space-y-6">
        <div className="space-y-2 max-w-2xl">
          <h1 className="font-serif text-3xl md:text-4xl font-normal tracking-[-0.02em] text-foreground">
            Discover books
          </h1>
          <p className="text-sm md:text-base text-foreground-secondary">
            Search the catalog to request titles for your library, or browse shelves shaped by your reading history
          </p>
        </div>

        <form onSubmit={handleSearch} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 max-w-2xl">
          <div className="relative flex-1">
            <Search
              size={16}
              strokeWidth={1.5}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-foreground-muted"
            />
            <Input
              type="text"
              placeholder="Search by title, author, or ISBN"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-11 pl-9"
            />
          </div>
          <Button type="submit" size="lg" disabled={isSearching || !searchQuery.trim()}>
            {isSearching ? 'Searching' : 'Search'}
          </Button>
          {hasSearched && (
            <Button type="button" variant="outline" size="lg" onClick={clearSearch}>
              Clear
            </Button>
          )}
        </form>
      </div>

      {hasSearched && (
        <section>
          <div className="flex items-baseline justify-between gap-4 border-b border-border pb-3 mb-6">
            <h2 className="font-serif text-xl md:text-2xl font-normal text-foreground">
              Search results
            </h2>
            {searchState === 'success' && (
              <span className="font-mono text-xs text-foreground-muted tabular-nums">
                {searchResults.length} {searchResults.length === 1 ? 'book' : 'books'}
              </span>
            )}
          </div>

          {searchState === 'searching' && (
            <div className="rounded-xl border border-border bg-background-card/50 px-6 py-8">
              <p className="text-sm text-foreground-muted">Searching catalog</p>
            </div>
          )}
          {searchState === 'loading-details' && (
            <div className="rounded-xl border border-border bg-background-card/50 px-6 py-8">
              <p className="text-sm text-foreground-muted">Loading edition details</p>
            </div>
          )}
          {searchState === 'error' && (
            <div className="rounded-xl border border-accent-red/30 bg-accent-red/10 px-6 py-8">
              <p className="text-sm text-accent-red">Search failed — try again in a moment</p>
            </div>
          )}
          {searchState === 'success' && (
            <BookGrid
              books={searchResults}
              emptyMessage="No matching books found — try another title or author"
            />
          )}
        </section>
      )}

      {!hasSearched && personalizedBooks && (
        <>
          <section>
            <div className="flex items-baseline justify-between gap-4 border-b border-border pb-3 mb-6">
              <h2 className="font-serif text-xl md:text-2xl font-normal text-foreground">
                Popular in your library
              </h2>
              {personalizedBooks.popularForYou.length > 0 && (
                <span className="font-mono text-xs text-foreground-muted tabular-nums">
                  {personalizedBooks.popularForYou.length}{' '}
                  {personalizedBooks.popularForYou.length === 1 ? 'title' : 'titles'}
                </span>
              )}
            </div>
            <BookGrid
              books={personalizedBooks.popularForYou}
              emptyMessage={
                personalizedBooks.hasRequests
                  ? 'No unrequested library books match your reading history yet'
                  : 'Books requested in your library appear here'
              }
            />
          </section>

          <section>
            <div className="flex items-baseline justify-between gap-4 border-b border-border pb-3 mb-6">
              <h2 className="font-serif text-xl md:text-2xl font-normal text-foreground">
                New and upcoming
              </h2>
              {personalizedBooks.hasRequests && personalizedBooks.newForYou.length > 0 && (
                <span className="font-mono text-xs text-foreground-muted tabular-nums">
                  {personalizedBooks.newForYou.length}{' '}
                  {personalizedBooks.newForYou.length === 1 ? 'title' : 'titles'}
                </span>
              )}
            </div>
            <BookGrid
              books={personalizedBooks.hasRequests ? personalizedBooks.newForYou : []}
              emptyMessage={
                personalizedBooks.hasRequests
                  ? 'No new or upcoming library books match your reading history yet'
                  : 'New and upcoming books matching your reading history appear here after your first request'
              }
            />
          </section>

          <section>
            <div className="flex items-baseline justify-between gap-4 border-b border-border pb-3 mb-6">
              <h2 className="font-serif text-xl md:text-2xl font-normal text-foreground">
                Authors you might like
              </h2>
              {personalizedBooks.hasRequests && personalizedBooks.authorsForYou.length > 0 && (
                <span className="font-mono text-xs text-foreground-muted tabular-nums">
                  {personalizedBooks.authorsForYou.length}{' '}
                  {personalizedBooks.authorsForYou.length === 1 ? 'author' : 'authors'}
                </span>
              )}
            </div>
            <AuthorGrid
              authors={personalizedBooks.hasRequests ? personalizedBooks.authorsForYou : []}
              emptyMessage={
                personalizedBooks.hasRequests
                  ? 'No additional authors in your library match your reading history yet'
                  : 'Authors matching your requested books appear here after your first request'
              }
            />
          </section>
        </>
      )}
    </div>
  )
}
