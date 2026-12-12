import type { Author } from '@/types/bookinfo'
import { AuthorCard } from './author-card'

interface AuthorGridProps {
  authors: Author[]
  emptyMessage?: string
}

export function AuthorGrid({
  authors,
  emptyMessage = 'No authors found',
}: AuthorGridProps) {
  if (!authors || authors.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-background-card/50 px-6 py-8">
        <p className="text-sm text-foreground-muted">{emptyMessage}</p>
      </div>
    )
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 md:gap-5">
      {authors.map((author) => (
        <AuthorCard key={author.id} author={author} />
      ))}
    </div>
  )
}
