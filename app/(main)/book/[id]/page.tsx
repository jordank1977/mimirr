'use client'
import { logToClient } from "@/lib/utils/client-logger"

import { useEffect, useState, use } from 'react'
import { Button } from '@/components/ui/button'
import { BookDetails } from '@/components/book/book-details'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { Book, BookshelfInstance } from '@/types/bookinfo'

interface QualityProfile {
  id: number
  name: string
  instance?: BookshelfInstance
}

interface SyncStatus {
  isBookshelfConfigured: boolean
  isSyncCompleted: boolean
  instances?: Record<
    BookshelfInstance,
    { isConfigured: boolean; isSyncCompleted: boolean }
  >
}

const getProfileKey = (p: QualityProfile) => `${p.instance || 'ebook'}:${p.id}`

export default function BookPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const resolvedParams = use(params)
  const [book, setBook] = useState<Book | null>(null)
  const [qualityProfiles, setQualityProfiles] = useState<QualityProfile[]>([])
  const [selectedProfileKey, setSelectedProfileKey] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [requesting, setRequesting] = useState(false)
  const [requestSuccess, setRequestSuccess] = useState(false)
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null)
  const [userKindleEmail, setUserKindleEmail] = useState<string | null>(null)
  const [kindleEnabled, setKindleEnabled] = useState(false)
  const [sendToKindle, setSendToKindle] = useState(false)
  const [sendingToKindle, setSendingToKindle] = useState(false)
  const [kindleFeedback, setKindleFeedback] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  useEffect(() => {
    async function fetchData() {
      try {
        // Fetch book details, quality profiles, sync status, and session in parallel
        const [bookResponse, profilesResponse, syncStatusResponse, sessionResponse] =
          await Promise.all([
            fetch(`/api/books/${resolvedParams.id}`),
            fetch('/api/settings/quality-profiles'),
            fetch('/api/settings/sync-status'),
            fetch('/api/auth/session'),
          ])

        if (!bookResponse.ok) {
          throw new Error('Book not found')
        }

        const bookData = await bookResponse.json()
        const fetchedBook: Book = bookData.book
        setBook(fetchedBook)

        // Quality profiles are optional (only if Bookshelf is configured)
        if (profilesResponse.ok) {
          const profilesData = await profilesResponse.json()
          const profiles: QualityProfile[] = profilesData.profiles || []
          setQualityProfiles(profiles)

          if (profiles.length > 0) {
            // 1. Prefer the first enabled profile whose instance is still requestable
            const requestableProfile = profiles.find((p) => {
              const inst: BookshelfInstance = p.instance || 'ebook'
              const instState = fetchedBook.instanceStates?.[inst]
              const status = instState
                ? instState.requestStatus
                : fetchedBook.requestStatus
              return !status || status === 'declined'
            })

            // 2. Otherwise prefer a profile matching an existing request's (instance, qualityProfileId)
            const matchedExistingProfile = profiles.find((p) => {
              const inst: BookshelfInstance = p.instance || 'ebook'
              const instState = fetchedBook.instanceStates?.[inst]
              const qId = instState?.qualityProfileId ?? fetchedBook.qualityProfileId
              return qId !== undefined && p.id === qId
            })

            const defaultProfile =
              requestableProfile || matchedExistingProfile || profiles[0]
            setSelectedProfileKey(getProfileKey(defaultProfile))
          }
        }

        if (syncStatusResponse.ok) {
          const syncStatusData = await syncStatusResponse.json()
          setSyncStatus(syncStatusData)
        }

        if (sessionResponse.ok) {
          const sessionData = await sessionResponse.json()
          const kEmail: string | null = sessionData.user?.kindleEmail ?? null
          setUserKindleEmail(kEmail)
          setKindleEnabled(
            Boolean(sessionData.kindle?.enabled && sessionData.kindle?.configured)
          )
          setSendToKindle(Boolean(sessionData.user?.autoSendToKindle && kEmail))
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load book')
      } finally {
        setLoading(false)
      }
    }

    fetchData()
  }, [resolvedParams.id])

  const selectedProfile =
    qualityProfiles.find((p) => getProfileKey(p) === selectedProfileKey) || null
  const selectedInstance: BookshelfInstance = selectedProfile?.instance || 'ebook'

  const activeSyncState = syncStatus?.instances?.[selectedInstance]
  const isLocked = activeSyncState
    ? !activeSyncState.isConfigured || !activeSyncState.isSyncCompleted
    : Boolean(
        syncStatus &&
          (!syncStatus.isBookshelfConfigured || !syncStatus.isSyncCompleted)
      )

  const handleRequest = async () => {
    if (!book || !selectedProfile) return
    if (isLocked) return

    setRequesting(true)
    setError('')

    try {
      const response = await fetch('/api/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookId: book.id,
          qualityProfileId: selectedProfile.id,
          instance: selectedInstance,
          foreignAuthorId: book.foreignAuthorId,
          foreignBookId: book.foreignBookId || book.id,
          ...(selectedInstance === 'ebook' && kindleEnabled && userKindleEmail
            ? { sendToKindle }
            : {}),
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Failed to create request')
      }

      setRequestSuccess(true)

      // Refetch book data to show updated status
      try {
        const bookResponse = await fetch(`/api/books/${resolvedParams.id}`)
        if (bookResponse.ok) {
          const bookData = await bookResponse.json()
          setBook(bookData.book)
        }
      } catch (refreshError) {
        // Silently fail - the main request was successful
        logToClient('error', 'Failed to refresh book data:', { error: refreshError instanceof Error ? refreshError.message : refreshError })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create request')
    } finally {
      setRequesting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <p className="text-foreground-muted">Loading...</p>
      </div>
    )
  }

  if (error || !book) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] gap-4">
        <p className="text-foreground-muted">
          {error || 'Book not found'}
        </p>
        <Button onClick={() => window.history.back()}>Go Back</Button>
      </div>
    )
  }

  const activeInstanceState = book.instanceStates?.[selectedInstance]
  const activeRequestStatus = activeInstanceState
    ? activeInstanceState.requestStatus
    : book.requestStatus
  const activeAvailableFormat = activeInstanceState
    ? activeInstanceState.availableFormat
    : book.availableFormat

  const getStatusInfo = () => {
    if (isLocked) {
      return {
        label: 'Library Sync Required',
        color: 'bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200 dark:border-yellow-800 text-yellow-600 dark:text-yellow-400',
        message: 'Library sync required before requesting books. Please ask an admin to connect Readarr and run a scan.',
      }
    }

    if (!activeRequestStatus) return null

    const statusConfig: Record<string, { label: string; color: string; message: string }> = {
      pending: {
        label: 'Pending Request',
        color: 'bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200 dark:border-yellow-800 text-yellow-600 dark:text-yellow-400',
        message: 'You already have a pending request for this book. An admin will review it soon.',
      },
      approved: {
        label: 'Request Approved',
        color: 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800 text-green-600 dark:text-green-400',
        message: 'Your request for this book has been approved and is being processed.',
      },
      declined: {
        label: 'Request Declined',
        color: 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-600 dark:text-red-400',
        message: 'Your previous request for this book was declined.',
      },
      available: {
        label: activeAvailableFormat ? `Book Available (${activeAvailableFormat})` : 'Book Available',
        color: 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400',
        message: activeAvailableFormat
          ? `This book is available in your library as ${activeAvailableFormat}.`
          : 'This book is available in the library!',
      },
      processing: {
        label: 'Being Processed',
        color: 'bg-purple-50 dark:bg-purple-900/20 border-purple-200 dark:border-purple-800 text-purple-600 dark:text-purple-400',
        message: 'This book is currently being downloaded and processed.',
      },
      unreleased: {
        label: 'Upcoming Release (Monitored)',
        color: 'bg-primary/10 border-primary/20 text-primary',
        message: 'This book has been requested and is monitored for when it is released.',
      },
    }

    const key = activeRequestStatus.toLowerCase()
    return statusConfig[key] || statusConfig[activeRequestStatus] || null
  }

  const statusInfo = getStatusInfo()
  const canRequest = (!activeRequestStatus || activeRequestStatus === 'declined') && !isLocked

  const ebookState = book.instanceStates?.ebook
  const showOnDemandKindle = Boolean(
    ebookState?.mimirrState === 'Available' && kindleEnabled && userKindleEmail
  )
  const isKindleResend = ebookState?.kindleDeliveryStatus === 'sent'

  const handleSendToKindle = async () => {
    setSendingToKindle(true)
    setKindleFeedback(null)

    try {
      const response = await fetch(
        `/api/books/${encodeURIComponent(book.id)}/send-to-kindle`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(ebookState?.requestId ? { requestId: ebookState.requestId } : {}),
            isResend: isKindleResend,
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
      setKindleFeedback({
        type: 'success',
        text: `${data.message || 'Sent to your Kindle'}${repairs}`,
      })

      try {
        const refreshedResponse = await fetch(`/api/books/${resolvedParams.id}`)
        if (refreshedResponse.ok) {
          const refreshedData = await refreshedResponse.json()
          setBook(refreshedData.book)
        }
      } catch (refreshError) {
        logToClient('error', 'Failed to refresh book data after Kindle send:', {
          error:
            refreshError instanceof Error ? refreshError.message : refreshError,
        })
      }
    } catch (err) {
      setKindleFeedback({
        type: 'error',
        text:
          err instanceof Error ? err.message : 'Failed to send book to Kindle',
      })
    } finally {
      setSendingToKindle(false)
    }
  }

  return (
    <div className="space-y-8">
      <BookDetails book={book} />

      {/* Existing Request Status */}
      {statusInfo && (
        <div className={`px-4 py-3 rounded-md border ${statusInfo.color}`}>
          <div className="flex items-start gap-3">
            <svg className="w-5 h-5 mt-0.5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
            </svg>
            <div>
              <h4 className="font-medium mb-1">{statusInfo.label}</h4>
              <p className="text-sm">{statusInfo.message}</p>
            </div>
          </div>
        </div>
      )}

      {error && !requestSuccess && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 px-4 py-3 rounded-md">
          {error}
        </div>
      )}

      {requestSuccess && (
        <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 text-green-600 dark:text-green-400 px-4 py-3 rounded-md">
          <div className="flex items-start gap-3">
            <svg className="w-5 h-5 mt-0.5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
            </svg>
            <div>
              <h4 className="font-medium mb-1">
                {book.publishedDate &&
                new Date(book.publishedDate) > new Date()
                  ? 'Added to Unreleased Requests!'
                  : 'Request Created Successfully!'}
              </h4>
              <p className="text-sm">
                Your request has been submitted and is pending admin
                approval. You can view all your requests on the My
                Requests page.
              </p>
            </div>
          </div>
        </div>
      )}

      {qualityProfiles.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Request Options</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground">
                Quality Profile
              </label>
              <select
                value={selectedProfileKey || ''}
                onChange={(e) => {
                  setSelectedProfileKey(e.target.value)
                  setRequestSuccess(false)
                  setError('')
                }}
                className="w-full px-3 py-2 bg-background border border-border rounded-md text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                disabled={requesting}
              >
                {qualityProfiles.map((profile) => {
                  const key = getProfileKey(profile)
                  const ebookState = book.instanceStates?.ebook
  const showOnDemandKindle = Boolean(
    ebookState?.mimirrState === 'Available' && kindleEnabled && userKindleEmail
  )
  const isKindleResend = ebookState?.kindleDeliveryStatus === 'sent'

  const handleSendToKindle = async () => {
    setSendingToKindle(true)
    setKindleFeedback(null)

    try {
      const response = await fetch(
        `/api/books/${encodeURIComponent(book.id)}/send-to-kindle`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(ebookState?.requestId ? { requestId: ebookState.requestId } : {}),
            isResend: isKindleResend,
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
      setKindleFeedback({
        type: 'success',
        text: `${data.message || 'Sent to your Kindle'}${repairs}`,
      })

      try {
        const refreshedResponse = await fetch(`/api/books/${resolvedParams.id}`)
        if (refreshedResponse.ok) {
          const refreshedData = await refreshedResponse.json()
          setBook(refreshedData.book)
        }
      } catch (refreshError) {
        logToClient('error', 'Failed to refresh book data after Kindle send:', {
          error:
            refreshError instanceof Error ? refreshError.message : refreshError,
        })
      }
    } catch (err) {
      setKindleFeedback({
        type: 'error',
        text:
          err instanceof Error ? err.message : 'Failed to send book to Kindle',
      })
    } finally {
      setSendingToKindle(false)
    }
  }

  return (
                    <option key={key} value={key}>
                      {profile.name}
                    </option>
                  )
                })}
              </select>
              <p className="text-xs text-foreground-muted">
                Select the quality profile to use for this book request
              </p>
            </div>

            {canRequest &&
              selectedInstance === 'ebook' &&
              kindleEnabled &&
              Boolean(userKindleEmail) && (
                <div className="border-t border-border pt-4 mt-4 flex items-start gap-3">
                  <input
                    id="request-send-to-kindle"
                    type="checkbox"
                    checked={sendToKindle}
                    onChange={(e) => setSendToKindle(e.target.checked)}
                    disabled={requesting}
                    className="mt-0.5 w-4 h-4 accent-primary cursor-pointer rounded"
                  />
                  <label
                    htmlFor="request-send-to-kindle"
                    className="text-sm text-foreground cursor-pointer"
                  >
                    Email to my Kindle automatically when available{' '}
                    <span className="text-xs text-foreground-muted">
                      ({userKindleEmail})
                    </span>
                  </label>
                </div>
              )}
          </CardContent>
        </Card>
      )}

      {kindleFeedback && (
        <div
          className={`px-4 py-3 rounded-md border text-sm ${
            kindleFeedback.type === 'success'
              ? 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800 text-green-600 dark:text-green-400'
              : 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-600 dark:text-red-400'
          }`}
        >
          {kindleFeedback.text}
        </div>
      )}

      <div className="flex flex-wrap gap-4">
        <Button
          size="lg"
          className="flex-1"
          onClick={handleRequest}
          disabled={
            !canRequest ||
            requesting ||
            requestSuccess ||
            !selectedProfile
          }
        >
          {requesting
            ? 'Requesting...'
            : requestSuccess
              ? 'Request Sent!'
              : !canRequest
                ? 'Already Requested'
                : book.publishedDate &&
                    new Date(book.publishedDate) > new Date()
                  ? 'Request Upcoming Release'
                  : 'Request Book'}
        </Button>
        {showOnDemandKindle && (
          <Button
            size="lg"
            variant="outline"
            onClick={handleSendToKindle}
            disabled={sendingToKindle}
          >
            {sendingToKindle
              ? 'Preparing & Sending...'
              : isKindleResend
                ? 'Resend to Kindle'
                : 'Send to Kindle'}
          </Button>
        )}
        <Button variant="outline" onClick={() => window.history.back()}>
          Go Back
        </Button>
      </div>
    </div>
  )
}
