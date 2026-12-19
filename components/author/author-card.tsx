import Image from 'next/image'
import { Star } from 'lucide-react'
import type { Author } from '@/types/bookinfo'
import { htmlToPlainText } from '@/lib/utils/rich-text'

interface AuthorCardProps {
  author: Author
}

export function AuthorCard({ author }: AuthorCardProps) {
  return (
    <div className="flex flex-col h-full rounded-xl border border-border bg-background-card p-3">
      <div className="aspect-[3/4] relative overflow-hidden rounded-md bg-background-deep ring-1 ring-inset ring-foreground/10">
        {author.imageUrl && author.imageUrl !== 'null' ? (
          <Image
            src={author.imageUrl}
            alt={author.name}
            fill
            className="object-cover"
            sizes="(max-width: 768px) 50vw, (max-width: 1200px) 33vw, 20vw"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-background-hover">
            <span className="font-serif text-4xl font-normal text-foreground-muted">
              {author.name.charAt(0)}
            </span>
          </div>
        )}
      </div>

      <div className="pt-3 flex-1 flex flex-col">
        <h3 className="text-sm font-medium leading-snug text-foreground line-clamp-1">
          {author.name}
        </h3>

        {author.description ? (
          <p className="mt-1 text-xs text-foreground-secondary line-clamp-2">
            {htmlToPlainText(author.description)}
          </p>
        ) : author.genres && author.genres.length > 0 ? (
          <p className="mt-1 text-xs text-foreground-muted truncate">
            {author.genres.slice(0, 2).join(', ')}
          </p>
        ) : null}

        {(author.avgRating !== undefined && author.avgRating !== null) || author.bookCount > 0 ? (
          <div className="mt-auto pt-3 flex items-center justify-between gap-2 font-mono text-xs text-foreground-muted tabular-nums">
            {author.avgRating !== undefined && author.avgRating !== null ? (
              <span className="inline-flex items-center gap-1">
                <Star size={12} strokeWidth={1.5} className="text-foreground-muted" />
                {author.avgRating.toFixed(1)}
              </span>
            ) : (
              <span />
            )}
            {author.bookCount > 0 && (
              <span>
                {author.bookCount} {author.bookCount === 1 ? 'book' : 'books'}
              </span>
            )}
          </div>
        ) : null}
      </div>
    </div>
  )
}
