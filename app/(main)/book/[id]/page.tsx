'use client'
import { logToClient } from '@/lib/utils/client-logger'

import { useEffect, useState, use } from 'react'
import { AlertCircle, ArrowLeft, CheckCircle2, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BookDetails } from '@/components/book/book-details'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { PushOptInPrompt } from '@/components/notifications/push-opt-in-prompt'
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
  dotClass: string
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
      label: `${shortLabel} · Pending request`,
      dotClass: 'bg-accent-yellow',
      className: 'border-accent-yellow/30 bg-accent-yellow/10 text-foreground',
    }
  }
  if (rawStatus === 'approved') {
    return {
      label: `${shortLabel} · Approved`,
      dotClass: 'bg-accent-blue',
      className: 'border-accent-blue/30 bg-accent-blue/10 text-foreground',
    }
  }
  if (rawStatus === 'processing' || state.mimirrState === 'Processing') {
    return {
      label: `${shortLabel} · Processing`,
      dotClass: 'bg-accent-blue',
      className: 'border-accent-blue/30 bg-accent-blue/10 text-foreground',
    }
  }
  if (rawStatus === 'unreleased' || state.mimirrState === 'Unreleased') {
    return {
      label: `${shortLabel} · Upcoming release`,
      dotClass: 'bg-primary',
      className: 'border-primary/30 bg-primary/10 text-foreground',
    }
  }
  if (rawStatus === 'error') {
    return {
      label: `${shortLabel} · Pending admin verification`,
      dotClass: 'bg-accent-red',
      className: 'border-accent-red/30 bg-accent-red/10 text-foreground',
    }
  }
  if (rawStatus === 'declined') {
    return {
      label: `${shortLabel} · Previously declined`,
      dotClass: 'bg-accent-red',
      className: 'border-accent-red/30 bg-accent-red/10 text-foreground',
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
        <p className="text-sm text-foreground-muted">Loading book details</p>
      </div>
    )
  }

  if (loadError || !book) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] gap-4">
        <p className="text-sm text-foreground-muted">
          {loadError || 'Book not found'}
        </p>
        <Button variant="outline" onClick={() => window.history.back()}>
          <ArrowLeft size={16} strokeWidth={1.5} />
          Go back
        </Button>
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
      'border-border bg-background-hover text-foreground-secondary'

    if (instLocked) {
      return {
        profile,
        key,
        instance: inst,
        requestable: false,
        badge: {
          label: 'Sync required',
          dotClass: 'bg-accent-yellow',
          className: 'border-accent-yellow/30 bg-accent-yellow/10 text-foreground',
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
              dotClass: 'bg-accent-green',
              className:
                'border-accent-green/30 bg-accent-green/10 text-foreground',
            }
          : {
              label: `In ${instLibraryLabel} library`,
              dotClass: 'bg-foreground-muted',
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
              label: 'Pending request',
              dotClass: 'bg-accent-yellow',
              className:
                'border-accent-yellow/30 bg-accent-yellow/10 text-foreground',
            }
          : {
              label: `Pending on ${instLibraryLabel}`,
              dotClass: 'bg-foreground-muted',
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
              dotClass: 'bg-accent-blue',
              className:
                'border-accent-blue/30 bg-accent-blue/10 text-foreground',
            }
          : {
              label: `Active on ${instLibraryLabel}`,
              dotClass: 'bg-foreground-muted',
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
              dotClass: 'bg-accent-blue',
              className:
                'border-accent-blue/30 bg-accent-blue/10 text-foreground',
            }
          : {
              label: `Active on ${instLibraryLabel}`,
              dotClass: 'bg-foreground-muted',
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
              label: 'Upcoming release · Monitored',
              dotClass: 'bg-primary',
              className: 'border-primary/30 bg-primary/10 text-foreground',
            }
          : {
              label: `Monitored on ${instLibraryLabel}`,
              dotClass: 'bg-foreground-muted',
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
          label: 'Pending admin verification',
          dotClass: 'bg-accent-red',
          className: 'border-accent-red/30 bg-accent-red/10 text-foreground',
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
          label: 'Previously declined',
          dotClass: 'bg-accent-red',
          className: 'border-accent-red/30 bg-accent-red/10 text-foreground',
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
                ? `Your ${succeeded.length} requests (${names}) were automatically approved and will be monitored upon release. You can view all your requests on the My requests page.`
                : `Your request for ${names} was automatically approved and will be monitored upon release. You can view all your requests on the My requests page.`
          } else {
            successMessage =
              succeeded.length > 1
                ? `Your ${succeeded.length} requests (${names}) were automatically approved and sent to Bookshelf. You can track their progress on the My requests page.`
                : `Your request for ${names} was automatically approved and sent to Bookshelf. You can track its progress on the My requests page.`
          }
        } else {
          successMessage =
            succeeded.length > 1
              ? `Your ${succeeded.length} requests (${names}) have been submitted and are pending admin approval. You can view all your requests on the My requests page.`
              : `Your request for ${names} has been submitted and is pending admin approval. You can view all your requests on the My requests page.`
        }

        setRequestFeedback({
          type: 'success',
          title: isUpcomingRelease
            ? 'Added to unreleased requests'
            : succeeded.length > 1
              ? 'Requests submitted'
              : 'Request submitted',
          message: successMessage,
        })
      } else if (succeeded.length > 0 && failed.length > 0) {
        const succeededNames = succeeded.map((s) => s.profile.name).join(', ')
        const failedDetails = failed
          .map((f) => `${f.profile.name} (${f.error})`)
          .join('; ')
        setRequestFeedback({
          type: 'partial',
          title: 'Partially submitted',
          message: `Submitted: ${succeededNames}. Failed: ${failedDetails}.`,
        })
      } else if (failed.length > 0) {
        setRequestFeedback({
          type: 'error',
          title: 'Request failed',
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
        <div className="rounded-xl border border-accent-green/30 bg-accent-green/10 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 size={16} strokeWidth={1.5} className="text-accent-green flex-shrink-0" />
              <span className="text-sm font-medium text-foreground">
                Available in library
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {availablePills.map((pill) => (
                <span
                  key={pill}
                  className="inline-flex items-center gap-1.5 rounded-md border border-accent-green/30 bg-background-deep/80 px-2.5 py-1 font-mono text-xs leading-none text-foreground"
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
        <div className="rounded-xl border border-border bg-background-card px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-medium text-foreground">
              Request status
            </span>
            <div className="flex flex-wrap gap-2">
              {fallbackStatusPills.map((pill) => (
                <span
                  key={pill.label}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11px] leading-none ${pill.className}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${pill.dotClass}`} />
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
          className={`rounded-xl border px-4 py-3 ${
            requestFeedback.type === 'success'
              ? 'border-accent-green/30 bg-accent-green/10'
              : requestFeedback.type === 'partial'
                ? 'border-accent-yellow/30 bg-accent-yellow/10'
                : 'border-accent-red/30 bg-accent-red/10'
          }`}
        >
          <div className="flex items-start gap-3">
            {requestFeedback.type === 'success' ? (
              <CheckCircle2 size={16} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-accent-green" />
            ) : (
              <AlertCircle
                size={16}
                strokeWidth={1.5}
                className={`mt-0.5 flex-shrink-0 ${
                  requestFeedback.type === 'partial' ? 'text-accent-yellow' : 'text-accent-red'
                }`}
              />
            )}
            <div>
              <h4 className="text-sm font-medium text-foreground mb-1">{requestFeedback.title}</h4>
              <p className="text-sm text-foreground-secondary">{requestFeedback.message}</p>
            </div>
          </div>
        </div>
      )}

      {requestFeedback && requestFeedback.type !== 'error' && <PushOptInPrompt />}

      {qualityProfiles.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Request options</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">
                  Quality profiles
                </p>
                {showSinglePerInstanceHint && (
                  <p className="text-xs text-foreground-muted">
                    One quality profile can be selected per library instance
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
                      className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 transition-[background-color,border-color] duration-150 ease-unslop ${
                        isDisabled
                          ? 'bg-background-deep/60 border-border/60 opacity-65 cursor-not-allowed'
                          : isChecked
                            ? 'bg-primary/10 border-primary/40 cursor-pointer'
                            : 'bg-background-deep/40 border-border hover:bg-background-hover hover:border-border-light cursor-pointer'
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
                          <span className="inline-flex items-center rounded-md border border-border bg-background-deep px-2 py-0.5 font-mono text-[11px] text-foreground-muted flex-shrink-0">
                            {getInstanceShortLabel(row.instance)}
                          </span>
                        )}
                      </div>

                      {row.badge && (
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11px] leading-none flex-shrink-0 ${row.badge.className}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${row.badge.dotClass}`} />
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
                    <span className="font-mono text-xs text-foreground-muted">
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
          className={`rounded-xl border px-4 py-3 text-sm ${
            kindleFeedback.type === 'success'
              ? 'border-accent-green/30 bg-accent-green/10 text-foreground'
              : 'border-accent-red/30 bg-accent-red/10 text-accent-red'
          }`}
        >
          {kindleFeedback.text}
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        {qualityProfiles.length > 0 && (
          <Button
            size="lg"
            className="flex-1 sm:flex-initial sm:min-w-[220px]"
            onClick={handleRequest}
            disabled={
              requesting ||
              selectedProfiles.length === 0 ||
              !hasAnyRequestableProfile
            }
          >
            {requesting
              ? 'Submitting request'
              : !hasAnyRequestableProfile
                ? 'All formats available or requested'
                : selectedProfiles.length > 1
                  ? `Request ${selectedProfiles.length} formats`
                  : isUpcomingRelease
                    ? 'Request upcoming release'
                    : 'Request book'}
          </Button>
        )}
        {showOnDemandKindle && (
          <Button
            size="lg"
            variant="outline"
            onClick={handleSendToKindle}
            disabled={sendingToKindle}
          >
            <Send size={16} strokeWidth={1.5} />
            {sendingToKindle
              ? 'Sending to Kindle'
              : isKindleResend
                ? 'Resend to Kindle'
                : 'Send to Kindle'}
          </Button>
        )}
        <Button size="lg" variant="outline" onClick={() => window.history.back()}>
          <ArrowLeft size={16} strokeWidth={1.5} />
          Go back
        </Button>
      </div>
    </div>
  )
}
