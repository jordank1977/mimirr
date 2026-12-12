'use client'

import { useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { BookOpen, Star } from 'lucide-react'
import type { Book } from '@/types/bookinfo'
import { formatCoverImageUrl } from '@/lib/utils/format-cover-image'

interface BookCardProps {
  book: Book
}

// Exclude overly broad genre categories from display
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
  'Biography Memoir',
])

const statusConfig: Record<string, { label: string; dotClass: string }> = {
  Available: { label: 'Available', dotClass: 'bg-accent-green' },
  Requested: { label: 'Requested', dotClass: 'bg-accent-yellow' },
  Processing: { label: 'Processing', dotClass: 'bg-primary' },
  Unreleased: { label: 'Unreleased', dotClass: 'bg-foreground-muted' },
}

export function BookCard({ book }: BookCardProps) {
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

  const specificGenres = book.genres?.filter((g) => !broadGenres.has(g)) || []
  const status =
    book.mimirrState && book.mimirrState !== 'Unowned'
      ? statusConfig[book.mimirrState as string]
      : undefined

  return (
    <Link
      href={`/book/${book.id}`}
      className="group block h-full rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
    >
      <div className="flex flex-col h-full rounded-xl border border-border bg-background-card p-3 transition-[background-color,border-color] duration-150 ease-unslop group-hover:bg-background-hover group-hover:border-border-light">
        <div className="aspect-[2/3] relative overflow-hidden rounded-md bg-background-deep ring-1 ring-inset ring-foreground/10">
          {activeCoverUrl && !imageError ? (
            <Image
              src={activeCoverUrl}
              alt={book.title}
              fill
              className="object-cover"
              sizes="(max-width: 768px) 50vw, (max-width: 1200px) 33vw, 25vw"
              unoptimized={
                activeCoverUrl.startsWith('/api/mediacover/') ||
                activeCoverUrl.includes('openlibrary.org')
              }
              onError={handleImageError}
            />
          ) : (
            <div className="flex h-full flex-col justify-between bg-background-hover p-4 border-l-4 border-foreground/10">
              <BookOpen size={16} strokeWidth={1.5} className="text-foreground-muted" />
              <div className="space-y-1">
                <p className="font-serif text-sm leading-snug text-foreground line-clamp-3">
                  {book.title}
                </p>
                <p className="font-mono text-[11px] text-foreground-muted line-clamp-1">
                  {book.author}
                </p>
              </div>
            </div>
          )}

          {status && (
            <div className="absolute top-2 right-2 inline-flex items-center gap-1.5 rounded-md bg-background-deep/90 border border-border px-2 py-1 font-mono text-[11px] leading-none text-foreground backdrop-blur-[2px]">
              <span className={`h-1.5 w-1.5 rounded-full ${status.dotClass}`} />
              {status.label}
            </div>
          )}
        </div>

        <div className="pt-3 flex-1 flex flex-col">
          <h3 className="text-sm font-medium leading-snug text-foreground line-clamp-2">
            {book.title}
          </h3>
          <p className="mt-1 text-xs text-foreground-secondary line-clamp-1">
            {book.author}
          </p>

          {(book.rating !== undefined && book.rating !== null) || specificGenres.length > 0 ? (
            <div className="mt-auto pt-3 flex items-center justify-between gap-2 text-xs text-foreground-muted">
              {book.rating !== undefined && book.rating !== null ? (
                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                  <Star size={12} strokeWidth={1.5} className="text-foreground-muted" />
                  {book.rating.toFixed(1)}
                </span>
              ) : (
                <span />
              )}
              {specificGenres.length > 0 && (
                <span className="truncate text-xs text-foreground-muted">
                  {specificGenres[0]}
                </span>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </Link>
  )
}
