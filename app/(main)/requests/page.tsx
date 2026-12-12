'use client'
import { logToClient } from "@/lib/utils/client-logger"

import { useEffect, useState } from 'react'
import { RequestCard } from '@/components/request/request-card'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { CheckCircle2, RefreshCw, X, XCircle } from 'lucide-react'
import type { RequestWithBook } from '@/lib/services/request.service'

export default function RequestsPage() {
  const [requests, setRequests] = useState<RequestWithBook[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<string>('pending')
  const [polling, setPolling] = useState(false)
  const [canSendToKindle, setCanSendToKindle] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState<{ show: boolean; id: number | null }>({
    show: false,
    id: null,
  })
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
    fetchKindleSession()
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

  async function fetchKindleSession() {
    try {
      const response = await fetch('/api/auth/session')
      if (!response.ok) return
      const data = await response.json()
      setCanSendToKindle(
        Boolean(
          data.kindle?.enabled &&
            data.kindle?.configured &&
            data.user?.kindleEmail
        )
      )
    } catch (error) {
      logToClient('error', 'Failed to fetch Kindle session info:', {
        error: error instanceof Error ? error.message : error,
      })
    }
  }

  async function handleKindleActionComplete(result: {
    type: 'success' | 'error'
    message: string
  }) {
    setToast({
      show: true,
      type: result.type,
      message: result.message,
    })
    setTimeout(() => {
      setToast((prev) => ({ ...prev, show: false }))
    }, 5000)
    await fetchRequests()
  }

  async function fetchRequests() {
    try {
      const response = await fetch('/api/requests')
      const data = await response.json()
      setRequests(data.requests || [])
    } catch (error) {
      logToClient('error', 'Failed to fetch requests:', { error: error instanceof Error ? error.message : error })
      setRequests([])
    } finally {
      setLoading(false)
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

      // Refresh requests
      await fetchRequests()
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
    { label: 'Error', value: stats.error, dotClass: 'bg-accent-red' },
  ]

  const filterItems = [
    { key: 'pending', label: 'Pending', count: stats.pending },
    { key: 'unreleased', label: 'Unreleased', count: stats.unreleased },
    { key: 'processing', label: 'Processing', count: stats.processing },
    { key: 'available', label: 'Available', count: stats.available },
    { key: 'error', label: 'Error', count: stats.error },
    { key: 'all', label: 'All', count: stats.total },
  ]

  return (
    <div className="space-y-8">
      <div className="border-b border-border pb-6 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="font-serif text-3xl md:text-4xl font-normal tracking-[-0.02em] text-foreground">
            My requests
          </h1>
          <p className="text-sm md:text-base text-foreground-secondary">
            Track books and audiobooks requested for your library
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={handlePollStatus}
          disabled={
            polling || (stats.processing === 0 && stats.unreleased === 0 && stats.error === 0)
          }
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
      {filteredRequests.length === 0 ? (
        <div className="rounded-xl border border-border bg-background-card/50 px-6 py-8">
          <p className="text-sm text-foreground-muted">
            {filter === 'all'
              ? 'No requests yet — search the catalog to request your first book'
              : `No ${filter} requests`}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRequests.map((request) => (
            <RequestCard
              key={request.id}
              request={request}
              onDelete={handleDelete}
              canSendToKindle={canSendToKindle}
              onKindleActionComplete={handleKindleActionComplete}
            />
          ))}
        </div>
      )}

      <ConfirmDialog
        open={deleteConfirm.show}
        onOpenChange={(show) => setDeleteConfirm({ show, id: null })}
        onConfirm={confirmDelete}
        title="Cancel request"
        description="Are you sure you want to cancel this request? This action cannot be undone."
        confirmText="Cancel request"
        cancelText="Keep request"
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
