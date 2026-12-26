'use client'

import { useState } from 'react'
import Image from 'next/image'
import { BookOpen, Star } from 'lucide-react'
import { RichText } from '@/components/ui/rich-text'
import type { Book } from '@/types/bookinfo'
import { formatCoverImageUrl } from '@/lib/utils/format-cover-image'

interface BookDetailsProps {
  book: Book
}

export function BookDetails({ book }: BookDetailsProps) {
  const [imageError, setImageError] = useState(false)
  const [fallbackAttempted, setFallbackAttempted] = useState(false)
  const isbn = book.isbn13 || book.isbn
  const openLibraryFallback = isbn
    ? `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(isbn)}-L.jpg?default=false`
    : null

  const primaryCoverUrl = formatCoverImageUrl(book.coverImage)
  const [activeCoverUrl, setActiveCoverUrl] = useState<string | null | undefined>(
    primaryCoverUrl || openLibraryFallback
  )

  const handleImageError = () => {
    if (!fallbackAttempted && openLibraryFallback && activeCoverUrl !== openLibraryFallback) {
      setFallbackAttempted(true)
      setActiveCoverUrl(openLibraryFallback)
    } else {
      setImageError(true)
    }
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-8 md:gap-10 items-start">
      {/* Cover Image */}
      <div className="md:col-span-4 lg:col-span-3">
        <div className="max-w-[220px] sm:max-w-[240px] md:max-w-none">
          <div className="aspect-[2/3] relative overflow-hidden rounded-xl bg-background-deep ring-1 ring-inset ring-foreground/10">
            {activeCoverUrl && !imageError ? (
              <Image
                src={activeCoverUrl}
                alt={book.title}
                fill
                className="object-cover"
                priority
                unoptimized={activeCoverUrl.startsWith('/api/mediacover/') || activeCoverUrl.includes('openlibrary.org')}
                onError={handleImageError}
              />
            ) : (
              <div className="flex h-full flex-col justify-between bg-background-hover p-6 border-l-4 border-foreground/10">
                <BookOpen size={20} strokeWidth={1.5} className="text-foreground-muted" />
                <div className="space-y-1.5">
                  <p className="font-serif text-lg leading-snug text-foreground line-clamp-4">
                    {book.title}
                  </p>
                  <p className="font-mono text-xs text-foreground-muted line-clamp-2">
                    {book.authors.join(', ')}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Book Information */}
      <div className="md:col-span-8 lg:col-span-9 space-y-6">
        <div>
          {book.publishedDate &&
            new Date(book.publishedDate) > new Date() && (
              <div className="mb-3 inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-2.5 py-1 font-mono text-xs leading-none text-primary">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                Upcoming release
              </div>
            )}
          <h1 className="font-serif text-3xl md:text-4xl font-normal tracking-[-0.02em] text-foreground">
            {book.title}
          </h1>
          {book.subtitle && (
            <p className="mt-2 text-base md:text-lg text-foreground-secondary">
              {book.subtitle}
            </p>
          )}
          <p className="mt-3 text-base text-foreground">
            by {book.authors.join(', ')}
          </p>
          {book.series && (
            <p className="mt-1.5 font-mono text-xs text-foreground-muted tabular-nums">
              {book.series}
              {book.seriesPosition ? ` · #${book.seriesPosition}` : ''}
            </p>
          )}
        </div>

        {/* Catalog Metadata Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-4 border-y border-border py-4">
          {book.rating !== undefined && book.rating !== null && (
            <div>
              <p className="text-xs text-foreground-muted">Rating</p>
              <div className="mt-1 inline-flex items-center gap-1.5 font-mono text-sm text-foreground tabular-nums">
                <Star size={14} strokeWidth={1.5} className="text-primary" />
                <span>{book.rating.toFixed(1)} / 5</span>
              </div>
            </div>
          )}
          {book.pageCount !== undefined && book.pageCount !== null && book.pageCount > 0 && (
            <div>
              <p className="text-xs text-foreground-muted">Pages</p>
              <p className="mt-1 font-mono text-sm text-foreground tabular-nums">
                {book.pageCount.toLocaleString()}
              </p>
            </div>
          )}
          {book.publishedDate && (
            <div>
              <p className="text-xs text-foreground-muted">
                {new Date(book.publishedDate) > new Date()
                  ? 'Releases'
                  : 'Published'}
              </p>
              <p className="mt-1 font-mono text-sm text-foreground tabular-nums">
                {new Date(book.publishedDate).toLocaleDateString(
                  undefined,
                  {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  }
                )}
              </p>
            </div>
          )}
          {book.publisher && (
            <div>
              <p className="text-xs text-foreground-muted">Publisher</p>
              <p className="mt-1 text-sm font-medium text-foreground">{book.publisher}</p>
            </div>
          )}
          {book.isbn13 && (
            <div>
              <p className="text-xs text-foreground-muted">ISBN-13</p>
              <p className="mt-1 font-mono text-sm text-foreground tabular-nums">{book.isbn13}</p>
            </div>
          )}
        </div>

        {/* Description */}
        {book.description && (
          <div className="space-y-2.5">
            <h2 className="font-serif text-xl font-normal text-foreground">Description</h2>
            <RichText
              text={book.description}
              className="text-sm md:text-base leading-relaxed text-foreground-secondary max-w-3xl"
            />
          </div>
        )}

        {/* Genres */}
        {book.genres.length > 0 && (
          <div>
            <h2 className="text-xs text-foreground-muted mb-2">Genres</h2>
            <div className="flex flex-wrap gap-2">
              {book.genres.map((genre) => (
                <span
                  key={genre}
                  className="px-2.5 py-1 rounded-md bg-background-card border border-border text-xs text-foreground-secondary"
                >
                  {genre}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
