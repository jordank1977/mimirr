import type { Book } from '@/types/bookinfo'
import { BookCard } from './book-card'

interface BookGridProps {
  books: Book[]
  emptyMessage?: string
}

export function BookGrid({
  books,
  emptyMessage = 'No books found',
}: BookGridProps) {
  if (!books || books.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-background-card/50 px-6 py-8">
        <p className="text-sm text-foreground-muted">{emptyMessage}</p>
      </div>
    )
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 md:gap-5">
      {books.map((book) => (
        <BookCard key={book.id} book={book} />
      ))}
    </div>
  )
}
