import { RequestCard } from './request-card'
import type { RequestWithBook } from '@/lib/services/request.service'

interface RequestListProps {
  requests: RequestWithBook[]
  onDelete?: (id: number) => void
  emptyMessage?: string
  canSendToKindle?: boolean
  onKindleActionComplete?: (result: {
    type: 'success' | 'error'
    message: string
  }) => void
}

export function RequestList({
  requests,
  onDelete,
  emptyMessage = 'No requests found',
  canSendToKindle = false,
  onKindleActionComplete,
}: RequestListProps) {
  if (requests.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-background-card/50 px-6 py-8">
        <p className="text-sm text-foreground-muted">{emptyMessage}</p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {requests.map((request) => (
        <RequestCard
          key={request.id}
          request={request}
          onDelete={onDelete}
          canSendToKindle={canSendToKindle}
          onKindleActionComplete={onKindleActionComplete}
        />
      ))}
    </div>
  )
}
