'use client'

import { useState } from 'react'
import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { BookGrid } from '@/components/book/book-grid'
import type { Book } from '@/types/bookinfo'
import { logToClient } from '@/lib/utils/client-logger'

export default function SearchPage() {
  const [query, setQuery] = useState('')
  const [books, setBooks] = useState<Book[]>([])
  const [searchState, setSearchState] = useState<'idle' | 'searching' | 'loading-details' | 'success' | 'error'>('idle')

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!query.trim()) return

    setSearchState('searching')
    setBooks([])

    try {
      const { searchReadarrBooks, fetchReadarrBookDetails } = await import('@/app/actions/search')

      // Step 1: Initial Search
      const initialBooks = await searchReadarrBooks(query)

      if (!initialBooks || initialBooks.length === 0) {
        setSearchState('success')
        return
      }

      // Step 2: Fetch Details
      setSearchState('loading-details')

      // We will map these concurrently, but handle failures so that one missing edition doesn't break the whole list.
      const detailedBooks = await Promise.all(
        initialBooks.map(async (book: any) => {
          return await fetchReadarrBookDetails(book)
        })
      )

      setBooks(detailedBooks as any)
      setSearchState('success')
    } catch (error) {
      logToClient('error', 'Search error', { error: error instanceof Error ? error.message : error })
      setSearchState('error')
    }
  }

  const isLoading = searchState === 'searching' || searchState === 'loading-details'
  const isComplete = searchState === 'success'

  return (
    <div className="space-y-10">
      <div className="border-b border-border pb-8 space-y-6">
        <div className="space-y-2 max-w-2xl">
          <h1 className="font-serif text-3xl md:text-4xl font-normal tracking-[-0.02em] text-foreground">
            Search catalog
          </h1>
          <p className="text-sm md:text-base text-foreground-secondary">
            Find books and audiobooks by title, author, or ISBN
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
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-11 pl-9"
            />
          </div>
          <Button type="submit" size="lg" disabled={isLoading || !query.trim()}>
            {isLoading ? 'Searching' : 'Search'}
          </Button>
        </form>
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

      {isComplete && (
        <section>
          <div className="flex items-baseline justify-between gap-4 border-b border-border pb-3 mb-6">
            <h2 className="font-serif text-xl md:text-2xl font-normal text-foreground">
              Search results
            </h2>
            <span className="font-mono text-xs text-foreground-muted tabular-nums">
              {books.length} {books.length === 1 ? 'book' : 'books'}
            </span>
          </div>
          <BookGrid
            books={books}
            emptyMessage="No matching books found — try another title or author"
          />
        </section>
      )}

      {searchState === 'idle' && (
        <div className="rounded-xl border border-border bg-background-card/50 px-6 py-8">
          <p className="text-sm text-foreground-muted">
            Enter a title, author, or ISBN above to search the catalog
          </p>
        </div>
      )}
    </div>
  )
}
