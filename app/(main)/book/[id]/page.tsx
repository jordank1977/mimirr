'use client'
import { logToClient } from '@/lib/utils/client-logger'

import { useEffect, useState, use } from 'react'
import { Button } from '@/components/ui/button'
import { BookDetails } from '@/components/book/book-details'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { Book, BookInstanceState, BookshelfInstance } from '@/types/bookinfo'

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

interface RequestFeedback {
  type: 'success' | 'partial' | 'error'
  title: string
  message: string
}

interface ProfileRowBadge {
  label: string
  className: string
}

interface ProfileRowState {
  profile: QualityProfile
  key: string
  instance: BookshelfInstance
  requestable: boolean
  badge: ProfileRowBadge | null
}

const INSTANCES: BookshelfInstance[] = ['ebook', 'audiobook']

const getProfileKey = (p: QualityProfile) => `${p.instance || 'ebook'}:${p.id}`

const getInstanceShortLabel = (instance: BookshelfInstance) =>
  instance === 'audiobook' ? 'Audiobook' : 'eBook'

const getInstanceLibraryLabel = (instance: BookshelfInstance) =>
  instance === 'audiobook' ? 'Audiobooks' : 'eBooks'

function getAvailableFormatPills(
  instance: BookshelfInstance,
  state: BookInstanceState
): string[] {
  const shortLabel = getInstanceShortLabel(instance)
  const rawFormats =
    state.availableFormats && state.availableFormats.length > 0
      ? state.availableFormats
      : state.availableFormat
        ? [state.availableFormat]
        : []

  if (rawFormats.length === 0) {
    return [shortLabel]
  }

  const pills: string[] = []
  for (const fmt of rawFormats) {
    const trimmed = fmt.trim()
    if (!trimmed) continue
    const pill =
      trimmed.toLowerCase() === shortLabel.toLowerCase()
        ? shortLabel
        : `${shortLabel} · ${trimmed}`
    if (!pills.includes(pill)) {
      pills.push(pill)
    }
  }

  return pills.length > 0 ? pills : [shortLabel]
}

function getFallbackStatusPill(
  instance: BookshelfInstance,
  state: BookInstanceState
): ProfileRowBadge | null {
  const shortLabel = getInstanceShortLabel(instance)
  const rawStatus = state.requestStatus?.toLowerCase()

  if (state.mimirrState === 'Available' || rawStatus === 'available') {
    return null
  }
  if (rawStatus === 'pending' || state.mimirrState === 'Requested') {
    return {
      label: `${shortLabel} · Pending Request`,
      className: 'bg-amber-500/10 border border-amber-500/30 text-amber-400',
    }
  }
  if (rawStatus === 'approved') {
    return {
      label: `${shortLabel} · Approved`,
      className: 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400',
    }
  }
  if (rawStatus === 'processing' || state.mimirrState === 'Processing') {
    return {
      label: `${shortLabel} · Processing`,
      className: 'bg-purple-500/10 border border-purple-500/30 text-purple-400',
    }
  }
  if (rawStatus === 'unreleased' || state.mimirrState === 'Unreleased') {
    return {
      label: `${shortLabel} · Upcoming Release (Monitored)`,
      className: 'bg-primary/10 border border-primary/30 text-primary',
    }
  }
  if (rawStatus === 'error') {
    return {
      label: `${shortLabel} · Pending Admin Verification`,
      className: 'bg-red-500/10 border border-red-500/30 text-red-400',
    }
  }
  if (rawStatus === 'declined') {
    return {
      label: `${shortLabel} · Previously Declined`,
      className: 'bg-red-500/10 border border-red-500/30 text-red-400',
    }
  }

  return null
}

export default function BookPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const resolvedParams = use(params)
  const [book, setBook] = useState<Book | null>(null)
  const [qualityProfiles, setQualityProfiles] = useState<QualityProfile[]>([])
  const [selectedProfileKeys, setSelectedProfileKeys] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [requesting, setRequesting] = useState(false)
  const [requestFeedback, setRequestFeedback] = useState<RequestFeedback | null>(null)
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
      setLoading(true)
      setLoadError('')
      setSelectedProfileKeys([])
      setRequestFeedback(null)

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
        setLoadError(err instanceof Error ? err.message : 'Failed to load book')
      } finally {
        setLoading(false)
      }
    }

    fetchData()
  }, [resolvedParams.id])

  const toggleProfile = (profile: QualityProfile) => {
    const key = getProfileKey(profile)
    const inst: BookshelfInstance = profile.instance || 'ebook'

    setSelectedProfileKeys((prev) => {
      if (prev.includes(key)) {
        return prev.filter((k) => k !== key)
      }
      return [...prev.filter((k) => !k.startsWith(`${inst}:`)), key]
    })
    setRequestFeedback(null)
  }

  const isUpcomingRelease = Boolean(
    book?.publishedDate && new Date(book.publishedDate) > new Date()
  )

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <p className="text-foreground-muted">Loading...</p>
      </div>
    )
  }

  if (loadError || !book) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] gap-4">
        <p className="text-foreground-muted">
          {loadError || 'Book not found'}
        </p>
        <Button onClick={() => window.history.back()}>Go Back</Button>
      </div>
    )
  }

  // Always-visible library availability pills across all instances
  const availablePills: string[] = []
  for (const inst of INSTANCES) {
    const instState = book.instanceStates?.[inst]
    if (
      instState &&
      (instState.mimirrState === 'Available' ||
        instState.requestStatus?.toLowerCase() === 'available')
    ) {
      availablePills.push(...getAvailableFormatPills(inst, instState))
    }
  }

  // Fallback status pills when no request profiles are enabled
  const fallbackStatusPills: ProfileRowBadge[] =
    qualityProfiles.length === 0
      ? INSTANCES.flatMap((inst) => {
          const instState = book.instanceStates?.[inst]
          if (!instState) return []
          const pill = getFallbackStatusPill(inst, instState)
          return pill ? [pill] : []
        })
      : []

  const distinctInstances = new Set(
    qualityProfiles.map((p) => p.instance || 'ebook')
  )
  const showInstanceTag =
    distinctInstances.size > 1 || distinctInstances.has('audiobook')

  const profileRows: ProfileRowState[] = qualityProfiles.map((profile) => {
    const inst: BookshelfInstance = profile.instance || 'ebook'
    const key = getProfileKey(profile)
    const instSync = syncStatus?.instances?.[inst]
    const instLocked = instSync
      ? !instSync.isConfigured || !instSync.isSyncCompleted
      : Boolean(
          syncStatus &&
            (!syncStatus.isBookshelfConfigured || !syncStatus.isSyncCompleted)
        )
    const instState = book.instanceStates?.[inst]
    const rawStatus = instState?.requestStatus?.toLowerCase()
    const instanceProfileCount = qualityProfiles.filter(
      (p) => (p.instance || 'ebook') === inst
    ).length
    const matchesProfile =
      instState?.qualityProfileId !== undefined
        ? instState.qualityProfileId === profile.id
        : instanceProfileCount === 1
    const instShortLabel = getInstanceShortLabel(inst)
    const instLibraryLabel = getInstanceLibraryLabel(inst)
    const neutralBadgeClass =
      'bg-background-hover border border-border text-foreground-muted'

    if (instLocked) {
      return {
        profile,
        key,
        instance: inst,
        requestable: false,
        badge: {
          label: 'Sync Required',
          className: 'bg-amber-500/10 border border-amber-500/30 text-amber-400',
        },
      }
    }

    if (instState?.mimirrState === 'Available' || rawStatus === 'available') {
      const specificFormat =
        instState?.availableFormat &&
        instState.availableFormat.toLowerCase() !== instShortLabel.toLowerCase()
          ? instState.availableFormat
          : null
      return {
        profile,
        key,
        instance: inst,
        requestable: false,
        badge: matchesProfile
          ? {
              label: specificFormat
                ? `Available · ${specificFormat}`
                : 'Available',
              className:
                'bg-blue-500/10 border border-blue-500/30 text-blue-400',
            }
          : {
              label: `In ${instLibraryLabel} Library`,
              className: neutralBadgeClass,
            },
      }
    }

    if (rawStatus === 'pending' || instState?.mimirrState === 'Requested') {
      return {
        profile,
        key,
        instance: inst,
        requestable: false,
        badge: matchesProfile
          ? {
              label: 'Pending Request',
              className:
                'bg-amber-500/10 border border-amber-500/30 text-amber-400',
            }
          : {
              label: `Pending on ${instLibraryLabel}`,
              className: neutralBadgeClass,
            },
      }
    }

    if (rawStatus === 'approved') {
      return {
        profile,
        key,
        instance: inst,
        requestable: false,
        badge: matchesProfile
          ? {
              label: 'Approved',
              className:
                'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400',
            }
          : {
              label: `Active on ${instLibraryLabel}`,
              className: neutralBadgeClass,
            },
      }
    }

    if (rawStatus === 'processing' || instState?.mimirrState === 'Processing') {
      return {
        profile,
        key,
        instance: inst,
        requestable: false,
        badge: matchesProfile
          ? {
              label: 'Processing',
              className:
                'bg-purple-500/10 border border-purple-500/30 text-purple-400',
            }
          : {
              label: `Active on ${instLibraryLabel}`,
              className: neutralBadgeClass,
            },
      }
    }

    if (rawStatus === 'unreleased' || instState?.mimirrState === 'Unreleased') {
      return {
        profile,
        key,
        instance: inst,
        requestable: false,
        badge: matchesProfile
          ? {
              label: 'Upcoming Release (Monitored)',
              className: 'bg-primary/10 border border-primary/30 text-primary',
            }
          : {
              label: `Monitored on ${instLibraryLabel}`,
              className: neutralBadgeClass,
            },
      }
    }

    if (rawStatus === 'error') {
      return {
        profile,
        key,
        instance: inst,
        requestable: false,
        badge: {
          label: 'Pending Admin Verification',
          className: 'bg-red-500/10 border border-red-500/30 text-red-400',
        },
      }
    }

    if (rawStatus === 'declined') {
      return {
        profile,
        key,
        instance: inst,
        requestable: true,
        badge: {
          label: 'Previously Declined',
          className: 'bg-red-500/10 border border-red-500/30 text-red-400',
        },
      }
    }

    return {
      profile,
      key,
      instance: inst,
      requestable: true,
      badge: null,
    }
  })

  const hasAnyRequestableProfile = profileRows.some((r) => r.requestable)
  const selectedProfiles = profileRows
    .filter((row) => row.requestable && selectedProfileKeys.includes(row.key))
    .map((row) => row.profile)

  const handleRequest = async () => {
    if (!book || selectedProfiles.length === 0 || requesting) return

    setRequesting(true)
    setRequestFeedback(null)

    const succeeded: Array<{ profile: QualityProfile; autoApproved: boolean }> = []
    const failed: Array<{ profile: QualityProfile; error: string }> = []

    try {
      for (const profile of selectedProfiles) {
        const inst: BookshelfInstance = profile.instance || 'ebook'
        try {
          const response = await fetch('/api/requests', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              bookId: book.id,
              qualityProfileId: profile.id,
              instance: inst,
              foreignAuthorId: book.foreignAuthorId,
              foreignBookId: book.foreignBookId || book.id,
              ...(inst === 'ebook' && kindleEnabled && userKindleEmail
                ? { sendToKindle }
                : {}),
            }),
          })

          const data = await response.json().catch(() => ({}))

          if (!response.ok) {
            failed.push({
              profile,
              error: data.error || 'Failed to create request',
            })
          } else {
            const isAutoApproved = Boolean(
              data.autoApproved ||
                data.request?.status === 'approved' ||
                data.request?.status === 'processing'
            )
            succeeded.push({ profile, autoApproved: isAutoApproved })
          }
        } catch (err) {
          failed.push({
            profile,
            error: err instanceof Error ? err.message : 'Failed to create request',
          })
        }
      }

      if (succeeded.length > 0) {
        const succeededKeys = new Set(succeeded.map((s) => getProfileKey(s.profile)))
        setSelectedProfileKeys((prev) => prev.filter((k) => !succeededKeys.has(k)))

        try {
          const bookResponse = await fetch(`/api/books/${resolvedParams.id}`)
          if (bookResponse.ok) {
            const bookData = await bookResponse.json()
            setBook(bookData.book)
          }
        } catch (refreshError) {
          logToClient('error', 'Failed to refresh book data:', {
            error:
              refreshError instanceof Error ? refreshError.message : refreshError,
          })
        }
      }

      if (succeeded.length > 0 && failed.length === 0) {
        const names = succeeded.map((s) => s.profile.name).join(', ')
        const allAutoApproved = succeeded.every((s) => s.autoApproved)

        let successMessage: string
        if (allAutoApproved) {
          if (isUpcomingRelease) {
            successMessage =
              succeeded.length > 1
                ? `Your ${succeeded.length} requests (${names}) were automatically approved and will be monitored upon release. You can view all your requests on the My Requests page.`
                : `Your request for ${names} was automatically approved and will be monitored upon release. You can view all your requests on the My Requests page.`
          } else {
            successMessage =
              succeeded.length > 1
                ? `Your ${succeeded.length} requests (${names}) were automatically approved and sent to Bookshelf! You can track their progress on the My Requests page.`
                : `Your request for ${names} was automatically approved and sent to Bookshelf! You can track its progress on the My Requests page.`
          }
        } else {
          successMessage =
            succeeded.length > 1
              ? `Your ${succeeded.length} requests (${names}) have been submitted and are pending admin approval. You can view all your requests on the My Requests page.`
              : `Your request for ${names} has been submitted and is pending admin approval. You can view all your requests on the My Requests page.`
        }

        setRequestFeedback({
          type: 'success',
          title: isUpcomingRelease
            ? 'Added to Unreleased Requests!'
            : succeeded.length > 1
              ? 'Requests Created Successfully!'
              : 'Request Created Successfully!',
          message: successMessage,
        })
      } else if (succeeded.length > 0 && failed.length > 0) {
        const succeededNames = succeeded.map((s) => s.profile.name).join(', ')
        const failedDetails = failed
          .map((f) => `${f.profile.name} (${f.error})`)
          .join('; ')
        setRequestFeedback({
          type: 'partial',
          title: 'Partially Submitted',
          message: `Submitted: ${succeededNames}. Failed: ${failedDetails}.`,
        })
      } else if (failed.length > 0) {
        setRequestFeedback({
          type: 'error',
          title: 'Request Failed',
          message:
            failed.length === 1
              ? failed[0].error
              : failed.map((f) => `${f.profile.name}: ${f.error}`).join('; '),
        })
      }
    } finally {
      setRequesting(false)
    }
  }
  const requestableCountByInstance = profileRows.reduce<
    Record<BookshelfInstance, number>
  >(
    (acc, row) => {
      if (row.requestable) {
        acc[row.instance] += 1
      }
      return acc
    },
    { ebook: 0, audiobook: 0 }
  )
  const showSinglePerInstanceHint =
    requestableCountByInstance.ebook > 1 ||
    requestableCountByInstance.audiobook > 1

  const hasSelectedEbookProfile = selectedProfiles.some(
    (p) => (p.instance || 'ebook') === 'ebook'
  )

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

      {/* Always-Visible Library Availability Banner */}
      {availablePills.length > 0 && (
        <div className="bg-blue-500/10 border border-blue-500/30 text-blue-300 px-4 py-3 rounded-md">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <svg
                className="w-5 h-5 flex-shrink-0 text-blue-400"
                fill="currentColor"
                viewBox="0 0 20 20"
              >
                <path
                  fillRule="evenodd"
                  d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                  clipRule="evenodd"
                />
              </svg>
              <span className="font-medium text-blue-200">
                Available in Library
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {availablePills.map((pill) => (
                <span
                  key={pill}
                  className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-500/20 border border-blue-500/30 text-blue-200"
                >
                  {pill}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Fallback Non-Available Status Pills when no request profiles are enabled */}
      {qualityProfiles.length === 0 && fallbackStatusPills.length > 0 && (
        <div className="bg-background-card border border-border px-4 py-3 rounded-md">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-medium text-foreground">
              Request Status
            </span>
            <div className="flex flex-wrap gap-2">
              {fallbackStatusPills.map((pill) => (
                <span
                  key={pill.label}
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${pill.className}`}
                >
                  {pill.label}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Inline Request Feedback */}
      {requestFeedback && (
        <div
          className={`px-4 py-3 rounded-md border ${
            requestFeedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : requestFeedback.type === 'partial'
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                : 'bg-red-500/10 border-red-500/30 text-red-400'
          }`}
        >
          <div className="flex items-start gap-3">
            <svg
              className="w-5 h-5 mt-0.5 flex-shrink-0"
              fill="currentColor"
              viewBox="0 0 20 20"
            >
              {requestFeedback.type === 'success' ? (
                <path
                  fillRule="evenodd"
                  d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                  clipRule="evenodd"
                />
              ) : (
                <path
                  fillRule="evenodd"
                  d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z"
                  clipRule="evenodd"
                />
              )}
            </svg>
            <div>
              <h4 className="font-medium mb-1">{requestFeedback.title}</h4>
              <p className="text-sm">{requestFeedback.message}</p>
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
            <div className="space-y-3">
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">
                  Quality Profiles
                </p>
                {showSinglePerInstanceHint && (
                  <p className="text-xs text-foreground-muted">
                    One quality profile can be requested per library instance.
                  </p>
                )}
              </div>

              <div className="space-y-2" role="group" aria-label="Quality Profiles">
                {profileRows.map((row) => {
                  const isChecked = row.requestable && selectedProfileKeys.includes(row.key)
                  const isDisabled = !row.requestable || requesting
                  const inputId = `quality-profile-${row.key.replace(':', '-')}`

                  return (
                    <label
                      key={row.key}
                      htmlFor={inputId}
                      className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-md border transition-colors ${
                        isDisabled
                          ? 'bg-background/50 border-border/60 opacity-75 cursor-not-allowed'
                          : isChecked
                            ? 'bg-primary/10 border-primary/40 cursor-pointer'
                            : 'bg-background-card border-border hover:bg-background-hover cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          id={inputId}
                          type="checkbox"
                          checked={isChecked}
                          disabled={isDisabled}
                          onChange={() => toggleProfile(row.profile)}
                          className="w-4 h-4 accent-primary rounded cursor-pointer disabled:cursor-not-allowed flex-shrink-0"
                        />
                        <span className="text-sm font-medium text-foreground truncate">
                          {row.profile.name}
                        </span>
                        {showInstanceTag && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-background-hover border border-border text-foreground-muted flex-shrink-0">
                            {getInstanceShortLabel(row.instance)}
                          </span>
                        )}
                      </div>

                      {row.badge && (
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium flex-shrink-0 ${row.badge.className}`}
                        >
                          {row.badge.label}
                        </span>
                      )}
                    </label>
                  )
                })}
              </div>
            </div>

            {hasSelectedEbookProfile &&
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
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-400'
          }`}
        >
          {kindleFeedback.text}
        </div>
      )}

      <div className="flex flex-wrap gap-4">
        {qualityProfiles.length > 0 && (
          <Button
            size="lg"
            className="flex-1"
            onClick={handleRequest}
            disabled={
              requesting ||
              selectedProfiles.length === 0 ||
              !hasAnyRequestableProfile
            }
          >
            {requesting
              ? 'Requesting...'
              : !hasAnyRequestableProfile
                ? 'All Formats Available or Requested'
                : selectedProfiles.length > 1
                  ? `Request ${selectedProfiles.length} Formats`
                  : isUpcomingRelease
                    ? 'Request Upcoming Release'
                    : 'Request Book'}
          </Button>
        )}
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
