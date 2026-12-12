'use client'

import { useState } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { BookOpen, Send } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { RequestStatusBadge } from './request-status-badge'
import type { RequestWithBook } from '@/lib/services/request.service'
import { formatCoverImageUrl } from '@/lib/utils/format-cover-image'

interface RequestCardProps {
  request: RequestWithBook
  onDelete?: (id: number) => void
  canSendToKindle?: boolean
  onKindleActionComplete?: (result: {
    type: 'success' | 'error'
    message: string
  }) => void
}

const kindleBadgeConfig: Record<
  'pending' | 'processing' | 'sent' | 'failed',
  { label: string; dotClass: string; surfaceClass: string }
> = {
  sent: {
    label: 'Sent to Kindle',
    dotClass: 'bg-accent-green',
    surfaceClass: 'border-border bg-background-deep text-foreground-secondary',
  },
  processing: {
    label: 'Sending to Kindle',
    dotClass: 'bg-accent-blue',
    surfaceClass: 'border-border bg-background-deep text-foreground-secondary',
  },
  failed: {
    label: 'Kindle failed',
    dotClass: 'bg-accent-red',
    surfaceClass: 'border-accent-red/30 bg-accent-red/10 text-accent-red',
  },
  pending: {
    label: 'Queued for Kindle',
    dotClass: 'bg-accent-yellow',
    surfaceClass: 'border-border bg-background-deep text-foreground-secondary',
  },
}

export function KindleDeliveryBadge({ request }: { request: RequestWithBook }) {
  const isEbook = (request.instance ?? 'ebook') === 'ebook'
  const status = request.kindleDeliveryStatus
  const shouldShow =
    isEbook &&
    (Boolean(request.sendToKindle) || (Boolean(status) && status !== 'none'))

  if (!shouldShow) return null

  const badgeKey: 'pending' | 'processing' | 'sent' | 'failed' =
    status === 'sent' ||
    status === 'processing' ||
    status === 'failed' ||
    status === 'pending'
      ? status
      : 'pending'

  const config = kindleBadgeConfig[badgeKey]

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11px] leading-none ${config.surfaceClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${config.dotClass}`} />
      {config.label}
    </span>
  )
}

export function RequestCard({
  request,
  onDelete,
  canSendToKindle = false,
  onKindleActionComplete,
}: RequestCardProps) {
  const router = useRouter()
  const [imageError, setImageError] = useState(false)
  const [sendingKindle, setSendingKindle] = useState(false)
  const requestDate = new Date(request.requestedAt).toLocaleDateString()
  const coverUrl = formatCoverImageUrl(request.bookCoverImage)
  const isEbook = (request.instance ?? 'ebook') === 'ebook'
  const showSendToKindleButton =
    isEbook &&
    (request.status === 'available' || request.status === 'Available') &&
    canSendToKindle
  const isResend = request.kindleDeliveryStatus === 'sent'

  async function handleSendToKindle(e: React.MouseEvent<HTMLButtonElement>) {
    e.stopPropagation()
    setSendingKindle(true)

    try {
      const response = await fetch(
        `/api/books/${encodeURIComponent(request.bookId)}/send-to-kindle`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestId: request.id,
            isResend,
          }),
        }
      )

      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || 'Failed to send book to Kindle')
      }

      const repairs =
        Array.isArray(data.repairsApplied) && data.repairsApplied.length > 0
          ? ` (${data.repairsApplied.join(', ')})`
          : ''
      onKindleActionComplete?.({
        type: 'success',
        message: `${data.message || 'Sent to your Kindle'}${repairs}`,
      })
    } catch (error) {
      onKindleActionComplete?.({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'Failed to send book to Kindle',
      })
    } finally {
      setSendingKindle(false)
    }
  }

  return (
    <Card
      onClick={() => router.push(`/book/${request.bookId}`)}
      className="overflow-hidden cursor-pointer transition-[background-color,border-color] duration-150 ease-unslop hover:bg-background-hover/60 hover:border-border-light"
    >
      <CardContent className="p-4 sm:p-5">
        <div className="flex gap-4">
          {/* Book Cover */}
          <div className="flex-shrink-0 w-16 h-24 relative rounded-md bg-background-deep ring-1 ring-inset ring-foreground/10 overflow-hidden">
            {coverUrl && !imageError ? (
              <Image
                src={coverUrl}
                alt={request.bookTitle || 'Unknown Book'}
                fill
                className="object-cover"
                sizes="64px"
                unoptimized={
                  coverUrl.startsWith('/api/mediacover/') ||
                  coverUrl.includes('openlibrary.org')
                }
                onError={() => setImageError(true)}
              />
            ) : (
              <div className="flex h-full items-center justify-center bg-background-hover border-l-2 border-foreground/10">
                <BookOpen size={16} strokeWidth={1.5} className="text-foreground-muted" />
              </div>
            )}
          </div>

          {/* Request Details */}
          <div className="flex-1 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div className="flex-1 min-w-0">
                <h3 className="text-base font-medium text-foreground truncate">
                  {request.bookTitle || 'Unknown Book'}
                </h3>
                <p className="mt-0.5 text-xs text-foreground-secondary truncate">
                  {request.bookAuthor || 'Unknown Author'}
                </p>
              </div>
              <div className="flex items-center sm:justify-end flex-wrap gap-1.5 flex-shrink-0">
                {request.profileName && (
                  <span className="inline-flex items-center rounded-md border border-border bg-background-deep px-2 py-1 font-mono text-[11px] leading-none text-foreground-secondary">
                    {request.profileName}
                  </span>
                )}
                <KindleDeliveryBadge request={request} />
                <RequestStatusBadge status={request.status} />
              </div>
            </div>

            {request.status === 'error' && request.notes && (
              <div className="mt-2.5 rounded-lg border border-accent-red/30 bg-accent-red/10 px-3 py-2 text-xs text-accent-red whitespace-pre-wrap">
                {request.notes.includes('MIMIRR_MANUAL_INTERVENTION_REQUIRED') ||
                request.notes.includes('MIMIRR_SYNC_FAILED')
                  ? 'Pending admin verification — an administrator has been notified'
                  : request.notes}
              </div>
            )}

            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-foreground-muted">
              {request.requestedBy && (
                <span>
                  Requested by{' '}
                  <span className="text-foreground-secondary">
                    {request.requestedBy === 'system_sync'
                      ? 'Manually added'
                      : request.requestedBy}
                  </span>
                </span>
              )}
              <span>
                Requested{' '}
                <span className="font-mono tabular-nums">{requestDate}</span>
              </span>
              {request.bookPublishedDate &&
                new Date(request.bookPublishedDate) > new Date() && (
                  <span className="text-primary">
                    Releases{' '}
                    <span className="font-mono tabular-nums">
                      {new Date(
                        request.bookPublishedDate
                      ).toLocaleDateString(undefined, {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      })}
                    </span>
                  </span>
                )}
            </div>

            {request.notes && request.status !== 'error' && (
              <p className="mt-1.5 text-xs text-foreground-secondary line-clamp-2">
                Note: {request.notes}
              </p>
            )}

            {isEbook &&
              request.kindleDeliveryStatus === 'failed' &&
              request.kindleError && (
                <div className="mt-2.5 rounded-lg border border-accent-red/30 bg-accent-red/10 px-3 py-2 text-xs text-accent-red whitespace-pre-wrap">
                  Kindle delivery failed: {request.kindleError}
                </div>
              )}

            {/* Actions */}
            {((request.status === 'pending' && onDelete) ||
              showSendToKindleButton) && (
              <div className="mt-3 flex flex-wrap gap-2">
                {request.status === 'pending' && onDelete && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation()
                      onDelete(request.id)
                    }}
                    className="text-accent-red hover:text-accent-red hover:border-accent-red/40 hover:bg-accent-red/10"
                  >
                    Cancel request
                  </Button>
                )}
                {showSendToKindleButton && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleSendToKindle}
                    disabled={sendingKindle}
                  >
                    <Send size={14} strokeWidth={1.5} />
                    {sendingKindle
                      ? 'Sending'
                      : isResend
                        ? 'Resend to Kindle'
                        : 'Send to Kindle'}
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
