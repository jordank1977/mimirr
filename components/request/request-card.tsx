'use client'

import { useState } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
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
  { label: string; className: string }
> = {
  sent: {
    label: 'Sent to Kindle',
    className:
      'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800',
  },
  processing: {
    label: 'Sending...',
    className:
      'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300 border border-blue-200 dark:border-blue-800',
  },
  failed: {
    label: 'Kindle Failed',
    className:
      'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300 border border-red-200 dark:border-red-800',
  },
  pending: {
    label: 'Queued for Kindle',
    className:
      'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800',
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
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${config.className}`}
    >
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
      className="overflow-hidden cursor-pointer hover:shadow-md hover:border-primary/40 transition-all"
    >
      <CardContent className="p-4">
        <div className="flex gap-4">
          {/* Book Cover */}
          <div className="flex-shrink-0 w-16 h-24 relative bg-background-hover rounded overflow-hidden">
            {coverUrl && !imageError ? (
              <Image
                src={coverUrl}
                alt={request.bookTitle || 'Unknown Book'}
                fill
                className="object-cover"
                sizes="64px"
                unoptimized={coverUrl.startsWith('/api/mediacover/')}
                onError={() => setImageError(true)}
              />
            ) : (
              <div className="flex items-center justify-center h-full text-foreground-muted">
                <span className="text-2xl">📚</span>
              </div>
            )}
          </div>

          {/* Request Details */}
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div className="flex-1 min-w-0">
                <h3 className="font-semibold text-sm truncate">
                  {request.bookTitle || 'Unknown Book'}
                </h3>
                <p className="text-xs text-foreground-muted truncate">
                  {request.bookAuthor || 'Unknown Author'}
                </p>
              </div>
              <div className="flex items-center justify-end flex-wrap gap-1.5 flex-shrink-0">
                {request.profileName && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-primary/10 text-primary border border-primary/20">
                    {request.profileName}
                  </span>
                )}
                <KindleDeliveryBadge request={request} />
                <RequestStatusBadge status={request.status} />
              </div>
            </div>
            {request.status === 'error' && request.notes && (
              <div className="mt-2 p-2 bg-red-100 dark:bg-red-900/20 text-red-600 dark:text-red-400 text-xs rounded border border-red-200 dark:border-red-800/30 whitespace-pre-wrap">
                {request.notes.includes('MIMIRR_MANUAL_INTERVENTION_REQUIRED') ||
                request.notes.includes('MIMIRR_SYNC_FAILED')
                  ? 'Pending Admin Verification — our team has been notified.'
                  : request.notes}
              </div>
            )}

            <div className="mt-2 space-y-1 text-xs text-foreground-muted">
              {request.requestedBy && (
                <p className="font-medium text-foreground">
                  Requested by: {request.requestedBy === 'system_sync' ? 'Manually Added' : request.requestedBy}
                </p>
              )}
              <p>Requested: {requestDate}</p>
              {request.bookPublishedDate &&
                new Date(request.bookPublishedDate) > new Date() && (
                  <p className="text-primary font-medium">
                    Releases:{' '}
                    {new Date(
                      request.bookPublishedDate
                    ).toLocaleDateString(undefined, {
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
                    })}
                  </p>
                )}
              {request.notes && request.status !== 'error' && (
                <p className="italic line-clamp-2">Note: {request.notes}</p>
              )}
            </div>

            {isEbook &&
              request.kindleDeliveryStatus === 'failed' &&
              request.kindleError && (
                <div className="mt-2 p-2 bg-red-100 dark:bg-red-900/20 text-red-600 dark:text-red-400 text-xs rounded border border-red-200 dark:border-red-800/30 whitespace-pre-wrap">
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
                    className="text-red-600 hover:text-red-700"
                  >
                    Cancel Request
                  </Button>
                )}
                {showSendToKindleButton && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleSendToKindle}
                    disabled={sendingKindle}
                  >
                    {sendingKindle
                      ? 'Sending...'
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
