'use client'
import { logToClient } from "@/lib/utils/client-logger"

import { useEffect, useState } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { RequestStatusBadge } from '@/components/request/request-status-badge'
import { KindleDeliveryBadge } from '@/components/request/request-card'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { BookOpen, CheckCircle2, RefreshCw, X, XCircle } from 'lucide-react'
import type { RequestWithBook } from '@/lib/services/request.service'
import { formatCoverImageUrl } from '@/lib/utils/format-cover-image'

function AdminRequestCover({ coverImage, title }: { coverImage?: string | null; title?: string | null }) {
  const [imageError, setImageError] = useState(false)
  const coverUrl = formatCoverImageUrl(coverImage)

  if (!coverUrl || imageError) {
    return (
      <div className="flex h-full items-center justify-center bg-background-hover border-l-2 border-foreground/10">
        <BookOpen size={16} strokeWidth={1.5} className="text-foreground-muted" />
      </div>
    )
  }

  return (
    <Image
      src={coverUrl}
      alt={title || 'Unknown Book'}
      fill
      className="object-cover"
      sizes="64px"
      unoptimized={
        coverUrl.startsWith('/api/mediacover/') ||
        coverUrl.includes('openlibrary.org')
      }
      onError={() => setImageError(true)}
    />
  )
}

export default function AllRequestsPage() {
  const router = useRouter()
  const [requests, setRequests] = useState<RequestWithBook[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<string>('pending')
  const [polling, setPolling] = useState(false)
  const [declineConfirm, setDeclineConfirm] = useState<{ show: boolean; id: number | null }>({
    show: false,
    id: null,
  })
  const [deleteConfirm, setDeleteConfirm] = useState<{ show: boolean; id: number | null }>({
    show: false,
    id: null,
  })
  const [approvingId, setApprovingId] = useState<number | null>(null)
  const [toast, setToast] = useState<{
    show: boolean
    message: string
    type: 'success' | 'error'
  }>({
    show: false,
    message: '',
    type: 'success',
  })

  useEffect(() => {
    fetchRequests()
  }, [])

  // Auto-refresh requests every 10 seconds to show new/updated requests, but pause when tab is hidden
  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchRequests()
      }
    }, 10000) // 10 seconds

    // Also fetch when tab becomes visible again
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchRequests()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [])

  async function fetchRequests() {
    try {
      const response = await fetch('/api/requests/all')
      const data = await response.json()
      setRequests(data.requests || [])
    } catch (error) {
      logToClient('error', 'Failed to fetch requests:', { error: error instanceof Error ? error.message : error })
      setRequests([])
    } finally {
      setLoading(false)
    }
  }

  async function handleApprove(id: number) {
    setApprovingId(id)
    try {
      const response = await fetch(`/api/requests/${id}/approve`, {
        method: 'POST',
      })

      if (!response.ok) {
        throw new Error('Failed to approve request')
      }

      await fetchRequests()
    } catch (error) {
      logToClient('error', 'Failed to approve request:', { error: error instanceof Error ? error.message : error })
    } finally {
      setApprovingId(null)
    }
  }

  function handleDecline(id: number) {
    setDeclineConfirm({ show: true, id })
  }

  async function confirmDecline() {
    if (!declineConfirm.id) return

    try {
      const response = await fetch(`/api/requests/${declineConfirm.id}/decline`, {
        method: 'POST',
      })

      if (!response.ok) {
        throw new Error('Failed to decline request')
      }

      await fetchRequests()
      setDeclineConfirm({ show: false, id: null })
    } catch (error) {
      logToClient('error', 'Failed to decline request:', { error: error instanceof Error ? error.message : error })
    }
  }

  function handleDelete(id: number) {
    setDeleteConfirm({ show: true, id })
  }

  async function confirmDelete() {
    if (!deleteConfirm.id) return

    try {
      const response = await fetch(`/api/requests/${deleteConfirm.id}`, {
        method: 'DELETE',
      })

      if (!response.ok) {
        throw new Error('Failed to delete request')
      }

      await fetchRequests()
      setDeleteConfirm({ show: false, id: null })
    } catch (error) {
      logToClient('error', 'Failed to delete request:', { error: error instanceof Error ? error.message : error })
    }
  }

  async function handlePollStatus() {
    setPolling(true)
    try {
      const response = await fetch('/api/requests/poll', {
        method: 'POST',
      })

      if (!response.ok) {
        throw new Error('Failed to poll status')
      }

      // Refresh requests to show updated statuses
      await fetchRequests()
    } catch (error) {
      logToClient('error', 'Failed to poll status:', { error: error instanceof Error ? error.message : error })
    } finally {
      setPolling(false)
    }
  }

  const isUnreleased = (r: RequestWithBook) =>
    r.bookPublishedDate && new Date(r.bookPublishedDate) > new Date()

  const filteredRequests =
    filter === 'all'
      ? requests
      : filter === 'unreleased'
        ? requests.filter(
            (r) =>
              (r.status === 'processing' || r.status === 'approved') &&
              isUnreleased(r)
          )
        : filter === 'processing'
          ? requests.filter(
              (r) => r.status === 'processing' && !isUnreleased(r)
            )
          : requests.filter((r) => r.status === filter)

  const stats = {
    total: requests.length,
    pending: requests.filter((r) => r.status === 'pending').length,
    unreleased: requests.filter(
      (r) =>
        (r.status === 'processing' || r.status === 'approved') &&
        isUnreleased(r)
    ).length,
    processing: requests.filter(
      (r) => r.status === 'processing' && !isUnreleased(r)
    ).length,
    available: requests.filter((r) => r.status === 'available').length,
    declined: requests.filter((r) => r.status === 'declined').length,
    error: requests.filter((r) => r.status === 'error').length,
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <p className="text-sm text-foreground-muted">Loading requests</p>
      </div>
    )
  }

  const statItems = [
    { label: 'Total', value: stats.total, dotClass: '' },
    { label: 'Pending', value: stats.pending, dotClass: 'bg-accent-yellow' },
    { label: 'Unreleased', value: stats.unreleased, dotClass: 'bg-primary' },
    { label: 'Processing', value: stats.processing, dotClass: 'bg-accent-blue' },
    { label: 'Available', value: stats.available, dotClass: 'bg-accent-green' },
    { label: 'Declined', value: stats.declined, dotClass: 'bg-accent-red' },
  ]

  const filterItems = [
    { key: 'pending', label: 'Pending', count: stats.pending },
    { key: 'unreleased', label: 'Unreleased', count: stats.unreleased },
    { key: 'processing', label: 'Processing', count: stats.processing },
    { key: 'available', label: 'Available', count: stats.available },
    { key: 'declined', label: 'Declined', count: stats.declined },
    { key: 'error', label: 'Error', count: stats.error },
    { key: 'all', label: 'All', count: stats.total },
  ]

  return (
    <div className="space-y-8">
      <div className="border-b border-border pb-6 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="font-serif text-3xl md:text-4xl font-normal tracking-[-0.02em] text-foreground">
            All requests
          </h1>
          <p className="text-sm md:text-base text-foreground-secondary">
            Review, approve, and manage household book requests
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={handlePollStatus}
          disabled={polling || (stats.processing === 0 && stats.unreleased === 0 && stats.error === 0)}
          className="w-full sm:w-auto"
        >
          <RefreshCw size={14} strokeWidth={1.5} />
          {polling ? 'Checking status' : 'Check status'}
        </Button>
      </div>

      {/* Statistics */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {statItems.map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-border bg-background-card px-4 py-3.5"
          >
            <p className="flex items-center gap-1.5 text-xs text-foreground-muted">
              {item.dotClass && (
                <span className={`h-1.5 w-1.5 rounded-full ${item.dotClass}`} />
              )}
              {item.label}
            </p>
            <p className="mt-1.5 font-mono text-2xl font-normal tabular-nums text-foreground">
              {item.value}
            </p>
          </div>
        ))}
      </div>

      {/* Segmented Filter Bar */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl border border-border bg-background-deep p-1 w-fit max-w-full">
        {filterItems.map((item) => {
          const active = filter === item.key
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              className={`h-8 px-3 rounded-lg inline-flex items-center gap-2 text-sm transition-colors duration-150 ease-unslop focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 ${
                active
                  ? 'bg-background-hover text-foreground font-medium border border-border-light'
                  : 'text-foreground-secondary hover:text-foreground border border-transparent hover:bg-background-card/60'
              }`}
            >
              <span>{item.label}</span>
              <span className="font-mono text-xs text-foreground-muted tabular-nums">
                {item.count}
              </span>
            </button>
          )
        })}
      </div>

      {/* Requests List */}
      <div className="space-y-3">
        {filteredRequests.length === 0 ? (
          <div className="rounded-xl border border-border bg-background-card/50 px-6 py-8">
            <p className="text-sm text-foreground-muted">
              {filter === 'all'
                ? 'No requests yet'
                : `No ${filter} requests`}
            </p>
          </div>
        ) : (
          filteredRequests.map((request) => (
            <Card
              key={request.id}
              onClick={() => router.push(`/book/${request.bookId}`)}
              className="overflow-hidden cursor-pointer transition-[background-color,border-color] duration-150 ease-unslop hover:bg-background-hover/60 hover:border-border-light"
            >
              <CardContent className="p-4 sm:p-5">
                <div className="flex gap-4">
                  {/* Book Cover */}
                  <div className="flex-shrink-0 w-16 h-24 relative rounded-md bg-background-deep ring-1 ring-inset ring-foreground/10 overflow-hidden">
                    <AdminRequestCover coverImage={request.bookCoverImage} title={request.bookTitle} />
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
                        <span className="font-mono tabular-nums">
                          {new Date(request.requestedAt).toLocaleDateString()}
                        </span>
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

                    {(request.instance ?? 'ebook') === 'ebook' &&
                      request.kindleDeliveryStatus === 'failed' &&
                      request.kindleError && (
                        <div className="mt-2.5 rounded-lg border border-accent-red/30 bg-accent-red/10 px-3 py-2 text-xs text-accent-red whitespace-pre-wrap">
                          Kindle delivery failed: {request.kindleError}
                        </div>
                      )}

                    {/* Admin Actions */}
                    {(request.status === 'pending' || request.status === 'error') && (
                      <div className="mt-3 flex gap-2 flex-wrap items-center">
                        <Button
                          variant="default"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleApprove(request.id)
                          }}
                          disabled={approvingId === request.id}
                        >
                          {approvingId === request.id
                            ? request.status === 'error'
                              ? 'Retrying'
                              : 'Approving'
                            : request.status === 'error'
                              ? 'Retry import'
                              : 'Approve'}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleDecline(request.id)
                          }}
                          disabled={approvingId === request.id}
                        >
                          Decline
                        </Button>
                        {request.status === 'error' && request.notes && (
                          <div className="mt-1 sm:mt-0 rounded-lg border border-accent-red/30 bg-accent-red/10 px-3 py-1.5 text-xs text-accent-red max-w-md whitespace-pre-wrap">
                            {request.notes}
                          </div>
                        )}
                      </div>
                    )}

                    {(request.status === 'approved' ||
                      request.status === 'declined' ||
                      request.status === 'processing' ||
                      request.status === 'error' ||
                      request.status === 'available') && (
                      <div className="mt-3">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleDelete(request.id)
                          }}
                          className="text-accent-red hover:text-accent-red hover:border-accent-red/40 hover:bg-accent-red/10"
                        >
                          Delete
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      <ConfirmDialog
        open={declineConfirm.show}
        onOpenChange={(show) => setDeclineConfirm({ show, id: null })}
        onConfirm={confirmDecline}
        title="Decline request"
        description="Are you sure you want to decline this request? The user will not be notified."
        confirmText="Decline"
        cancelText="Cancel"
        variant="destructive"
      />

      <ConfirmDialog
        open={deleteConfirm.show}
        onOpenChange={(show) => setDeleteConfirm({ show, id: null })}
        onConfirm={confirmDelete}
        title="Delete request"
        description="Are you sure you want to delete this request? This action cannot be undone."
        confirmText="Delete"
        cancelText="Cancel"
        variant="destructive"
      />

      {/* Toast Notification */}
      {toast.show && (
        <div className="fixed bottom-4 right-4 z-50">
          <div
            className={`flex items-center gap-3 rounded-xl border bg-background-card px-4 py-3 shadow-xl ${
              toast.type === 'success'
                ? 'border-accent-green/40'
                : 'border-accent-red/40'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 size={16} strokeWidth={1.5} className="text-accent-green flex-shrink-0" />
            ) : (
              <XCircle size={16} strokeWidth={1.5} className="text-accent-red flex-shrink-0" />
            )}
            <span className="text-sm text-foreground">{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast((prev) => ({ ...prev, show: false }))}
              aria-label="Dismiss notification"
              className="ml-1 rounded-md p-1 text-foreground-muted hover:text-foreground hover:bg-background-hover transition-colors duration-150 ease-unslop"
            >
              <X size={14} strokeWidth={1.5} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
