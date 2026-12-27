'use client'
import { logToClient } from '@/lib/utils/client-logger'

import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, GripVertical, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'

interface QualityProfile {
  id: number
  profileId: number
  profileName: string
  enabled: boolean
  orderIndex: number
}

interface SyncJobState {
  status: string
  totalBooks?: number
  processedBooks?: number
  currentLogMessage?: string | null
  activityLog?: string | null
}

interface SortableProfileProps {
  profile: QualityProfile
  onToggle: (profileId: number, enabled: boolean) => void
}

function SortableProfile({ profile, onToggle }: SortableProfileProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: profile.profileId })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex items-center gap-3 p-3 bg-background-deep rounded-lg border border-border"
    >
      <button
        type="button"
        aria-label={`Reorder ${profile.profileName}`}
        className="cursor-grab active:cursor-grabbing touch-none p-1 hover:bg-background-hover rounded-md text-foreground-muted hover:text-foreground transition-colors duration-150 ease-unslop"
        {...attributes}
        {...listeners}
      >
        <GripVertical size={16} strokeWidth={1.5} />
      </button>
      <input
        id={`profile-${profile.profileId}`}
        type="checkbox"
        checked={profile.enabled}
        onChange={(e) => onToggle(profile.profileId, e.target.checked)}
        className="h-4 w-4 shrink-0 accent-primary cursor-pointer"
      />
      <label
        htmlFor={`profile-${profile.profileId}`}
        className={`text-sm select-none cursor-pointer ${
          profile.enabled ? 'text-foreground' : 'text-foreground-muted line-through'
        }`}
      >
        {profile.profileName}
      </label>
    </div>
  )
}

interface BookshelfSettingsPanelProps {
  instance: 'ebook' | 'audiobook'
}

const INSTANCE_COPY = {
  ebook: {
    badge: 'eBook Instance',
    formatLabel: 'eBooks · EPUB, MOBI, PDF, AZW3',
    title: 'Bookshelf (eBooks)',
    description:
      'Connect the Bookshelf or Readarr server that downloads and manages your eBook library.',
    urlLabel: 'Server URL',
    urlPlaceholder: 'http://bookshelf-ebooks:8787',
    apiKeyPlaceholder: 'Paste your eBooks Bookshelf API key',
    profilesDescription:
      'Turn on the eBook formats readers can request and drag to set their display order.',
    scanTitle: 'Library sync',
    scanDescription:
      'Run a full baseline scan against your eBook Bookshelf library.',
    aboutTitle: 'About Bookshelf (eBooks)',
    aboutDescription: 'How Mimirr routes eBook requests to this server',
  },
  audiobook: {
    badge: 'Audiobook Instance',
    formatLabel: 'Audiobooks · M4B, MP3, FLAC',
    title: 'Bookshelf (Audiobooks)',
    description:
      'Connect the Bookshelf or Readarr server that downloads and manages your audiobook library.',
    urlLabel: 'Server URL',
    urlPlaceholder: 'http://bookshelf-audio:8788',
    apiKeyPlaceholder: 'Paste your Audiobooks Bookshelf API key',
    profilesDescription:
      'Turn on the audiobook formats readers can request and drag to set their display order.',
    scanTitle: 'Library sync',
    scanDescription:
      'Run a full baseline scan against your audiobook Bookshelf library.',
    aboutTitle: 'About Bookshelf (Audiobooks)',
    aboutDescription: 'How Mimirr routes audiobook requests to this server',
  },
} as const

export function BookshelfSettingsPanel({ instance }: BookshelfSettingsPanelProps) {
  const copy = INSTANCE_COPY[instance]

  const [formData, setFormData] = useState({
    url: '',
    apiKey: '',
  })
  const [initialFormData, setInitialFormData] = useState({
    url: '',
    apiKey: '',
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testStatus, setTestStatus] = useState<{
    type: 'testing' | 'success' | 'error'
    message: string
  } | null>(null)
  const [message, setMessage] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)
  const [qualityProfiles, setQualityProfiles] = useState<QualityProfile[]>([])
  const [profilesLoading, setProfilesLoading] = useState(false)
  const [showApiKeyHelp, setShowApiKeyHelp] = useState(false)
  // Whether an API key is already stored server-side (the plaintext key is never sent to the client)
  const [hasApiKey, setHasApiKey] = useState(false)

  // Sync Job State
  const [syncJob, setSyncJob] = useState<SyncJobState | null>(null)
  const [startingScan, setStartingScan] = useState(false)
  const [scanMessage, setScanMessage] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('mimirr_admin_key')
    }
  }, [])

  const hasUnsavedChanges =
    formData.url !== initialFormData.url || formData.apiKey !== initialFormData.apiKey
  const isConfigured = Boolean(initialFormData.url && hasApiKey)
  const hasUsableApiKey = Boolean(formData.apiKey || hasApiKey)

  // Reset test status when form data changes
  useEffect(() => {
    if (hasUnsavedChanges && testStatus !== null) {
      setTestStatus(null)
    }
  }, [formData, hasUnsavedChanges, testStatus])

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  )

  const fetchSettings = useCallback(async () => {
    try {
      const response = await fetch(`/api/settings/bookshelf?instance=${instance}`)
      const data = await response.json()

      if (response.ok) {
        const nextSettings = {
          url: data.url || '',
          apiKey: '', // Plaintext key is never returned; blank means "keep stored key"
        }
        setFormData(nextSettings)
        setInitialFormData(nextSettings)
        setHasApiKey(Boolean(data.hasApiKey))
      }
    } catch (error) {
      logToClient('error', 'Failed to fetch settings:', {
        instance,
        error: error instanceof Error ? error.message : error,
      })
    } finally {
      setLoading(false)
    }
  }, [instance])

  const fetchQualityProfiles = useCallback(async () => {
    try {
      setProfilesLoading(true)
      const response = await fetch(
        `/api/settings/bookshelf/quality-profiles?instance=${instance}`
      )
      const data = await response.json()

      if (response.ok) {
        setQualityProfiles(data.profiles || [])
      }
    } catch (error) {
      logToClient('error', 'Failed to fetch quality profiles:', {
        instance,
        error: error instanceof Error ? error.message : error,
      })
    } finally {
      setProfilesLoading(false)
    }
  }, [instance])

  useEffect(() => {
    fetchSettings()
    fetchQualityProfiles()
  }, [fetchSettings, fetchQualityProfiles])

  // Warn user when leaving page with unsaved changes
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault()
        e.returnValue = ''
      }
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [hasUnsavedChanges])

  // Polling for sync status
  useEffect(() => {
    const fetchStatus = async () => {
      try {
        const response = await fetch(
          `/api/admin/readarr/scan-status?instance=${instance}`
        )
        if (response.ok) {
          const data = await response.json()
          if (data.job) {
            setSyncJob(data.job)
            if (data.job.status !== 'scanning') {
              setScanMessage(null)
            }
          }
        }
      } catch {
        // Ignore errors to not spam console
      }
    }

    fetchStatus()

    const interval = setInterval(() => {
      if (!syncJob || syncJob.status === 'scanning') {
        fetchStatus()
      }
    }, 1000)

    return () => clearInterval(interval)
  }, [instance, syncJob?.status])

  async function handleStartScan() {
    setStartingScan(true)
    setScanMessage(null)
    try {
      const response = await fetch('/api/admin/readarr/start-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instance }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Failed to start scan')
      }

      setSyncJob({ status: 'scanning', currentLogMessage: 'Initializing scan' })
      setScanMessage({ type: 'success', text: 'Scan started.' })
    } catch (e) {
      const errorText = e instanceof Error ? e.message : 'Failed to start scan'
      setScanMessage({ type: 'error', text: errorText })
      logToClient('error', 'Failed to start scan:', { instance, error: errorText })
    } finally {
      setStartingScan(false)
    }
  }

  async function handleToggleProfile(profileId: number, enabled: boolean) {
    try {
      const response = await fetch('/api/settings/bookshelf/quality-profiles', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId, enabled, instance }),
      })

      if (response.ok) {
        setQualityProfiles(prev =>
          prev.map(p => (p.profileId === profileId ? { ...p, enabled } : p))
        )
      }
    } catch (error) {
      logToClient('error', 'Failed to toggle profile:', {
        instance,
        error: error instanceof Error ? error.message : error,
      })
    }
  }

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event

    if (!over || active.id === over.id) return

    const oldIndex = qualityProfiles.findIndex(p => p.profileId === active.id)
    const newIndex = qualityProfiles.findIndex(p => p.profileId === over.id)

    const newProfiles = arrayMove(qualityProfiles, oldIndex, newIndex)
    setQualityProfiles(newProfiles)

    try {
      await fetch('/api/settings/bookshelf/quality-profiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderedProfileIds: newProfiles.map(p => p.profileId),
          instance,
        }),
      })
    } catch (error) {
      logToClient('error', 'Failed to save profile order:', {
        instance,
        error: error instanceof Error ? error.message : error,
      })
      setQualityProfiles(qualityProfiles)
    }
  }

  async function handleTestConnection() {
    setTesting(true)
    setTestStatus({
      type: 'testing',
      message: 'Testing connection',
    })

    try {
      const response = await fetch('/api/settings/bookshelf/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...formData, instance }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Connection test failed')
      }

      const profileCount = data.profileCount || 0
      setTestStatus({
        type: 'success',
        message: `Connected. Found ${profileCount} quality profile${profileCount === 1 ? '' : 's'}.`,
      })
      logToClient('info', 'Bookshelf connection test successful', { instance })

      if (data.profiles) {
        setQualityProfiles(currentProfiles => {
          if (currentProfiles.length === 0) return data.profiles

          const newProfilesList = [...currentProfiles]
          const currentIds = new Set(currentProfiles.map(p => p.profileId))

          let maxOrderIndex =
            currentProfiles.length > 0
              ? Math.max(...currentProfiles.map(p => p.orderIndex))
              : -1

          data.profiles.forEach((p: QualityProfile) => {
            if (!currentIds.has(p.profileId)) {
              maxOrderIndex++
              newProfilesList.push({
                ...p,
                orderIndex: maxOrderIndex,
              })
            }
          })

          return newProfilesList.sort((a, b) => a.orderIndex - b.orderIndex)
        })
      }
    } catch (error) {
      let errorMessage =
        error instanceof Error ? error.message : 'Connection test failed'

      if (
        errorMessage.includes('Authentication failed') ||
        errorMessage.includes('401') ||
        errorMessage.includes('403')
      ) {
        errorMessage = 'Authentication failed. Please check your API key and URL.'
      }

      setTestStatus({
        type: 'error',
        message: errorMessage,
      })
      logToClient('error', 'Bookshelf connection test failed:', {
        instance,
        error: errorMessage,
      })
    } finally {
      setTesting(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setMessage(null)

    try {
      const response = await fetch('/api/settings/bookshelf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...formData, instance }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Failed to save settings')
      }

      setMessage({
        type: 'success',
        text: `${copy.title} settings saved.`,
      })

      const savedSettings = { url: formData.url, apiKey: '' }
      setFormData(savedSettings)
      setInitialFormData(savedSettings)
      setHasApiKey(true)

      setScanMessage(null)
      setStartingScan(false)
      setSyncJob({ status: 'scanning', currentLogMessage: 'Starting background sync' })

      await fetchQualityProfiles()
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Failed to save settings'
      setMessage({
        type: 'error',
        text: errorMessage,
      })
      logToClient('error', 'Failed to save Bookshelf settings:', {
        instance,
        error: errorMessage,
      })
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <p className="text-sm text-foreground-muted">Loading Bookshelf settings</p>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>{copy.title}</CardTitle>
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
              <span className="text-foreground-muted">{copy.formatLabel}</span>
              <span
                className={`inline-flex items-center gap-1.5 ${
                  isConfigured ? 'text-foreground-secondary' : 'text-foreground-muted'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isConfigured ? 'bg-accent-green' : 'bg-foreground-muted/50'
                  }`}
                />
                {isConfigured ? 'Configured' : 'Not configured'}
              </span>
            </div>
          </div>
          <CardDescription>{copy.description}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-6">
            {message && (
              <p
                role="status"
                className={`text-sm ${
                  message.type === 'success' ? 'text-accent-green' : 'text-accent-red'
                }`}
              >
                {message.text}
              </p>
            )}

            <Input
              id={`${instance}-bookshelf-url`}
              label={copy.urlLabel}
              type="url"
              placeholder={copy.urlPlaceholder}
              value={formData.url}
              onChange={(e) =>
                setFormData({ ...formData, url: e.target.value })
              }
              required
            />

            <Input
              id={`${instance}-bookshelf-api-key`}
              label="API key"
              type="password"
              autoComplete="new-password"
              placeholder={
                hasApiKey
                  ? 'Saved. Leave blank to keep it.'
                  : copy.apiKeyPlaceholder
              }
              value={formData.apiKey}
              onChange={(e) =>
                setFormData({ ...formData, apiKey: e.target.value })
              }
              required={!hasApiKey}
            />

            <div className="bg-background-deep border border-border rounded-lg overflow-hidden">
              <button
                type="button"
                aria-expanded={showApiKeyHelp}
                onClick={() => setShowApiKeyHelp(!showApiKeyHelp)}
                className="w-full px-4 py-3 flex items-center justify-between hover:bg-background-hover transition-colors duration-150 ease-unslop"
              >
                <span className="font-medium text-foreground text-sm">
                  How to find your Bookshelf API key
                </span>
                <ChevronDown
                  size={16}
                  strokeWidth={1.5}
                  className={`text-foreground-muted transition-transform duration-150 ease-unslop ${
                    showApiKeyHelp ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {showApiKeyHelp && (
                <div className="px-4 pb-4 pt-1 border-t border-border">
                  <ol className="list-decimal list-inside space-y-1.5 text-sm text-foreground-muted pt-3">
                    <li>Open this Bookshelf or Readarr web interface</li>
                    <li>Go to Settings → General</li>
                    <li>Find the API key section</li>
                    <li>Copy the key and paste it above</li>
                  </ol>
                </div>
              )}
            </div>

            {testStatus && (
              <div
                role="status"
                className={`flex items-center gap-2 text-sm ${
                  testStatus.type === 'testing'
                    ? 'text-foreground-secondary'
                    : testStatus.type === 'success'
                    ? 'text-accent-green'
                    : 'text-accent-red'
                }`}
              >
                {testStatus.type === 'testing' && (
                  <Loader2 size={14} strokeWidth={1.5} className="animate-spin motion-reduce:animate-none shrink-0" />
                )}
                <span>{testStatus.message}</span>
              </div>
            )}

            {hasUnsavedChanges && (
              <p className="text-xs text-accent-yellow">
                You have unsaved changes
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={handleTestConnection}
                disabled={testing || saving || !formData.url || !hasUsableApiKey}
              >
                {testing ? 'Testing' : 'Test connection'}
              </Button>
              <Button
                type="submit"
                disabled={saving || testing || (!hasUnsavedChanges && testStatus?.type !== 'success')}
              >
                {saving ? 'Saving' : 'Save'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {qualityProfiles.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Quality profiles</CardTitle>
            <CardDescription>{copy.profilesDescription}</CardDescription>
          </CardHeader>
          <CardContent>
            {profilesLoading ? (
              <p className="text-sm text-foreground-muted py-2">
                Loading quality profiles
              </p>
            ) : (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleDragEnd}
              >
                <SortableContext
                  items={qualityProfiles.map(p => p.profileId)}
                  strategy={verticalListSortingStrategy}
                >
                  <div className="space-y-2">
                    {qualityProfiles.map(profile => (
                      <SortableProfile
                        key={profile.profileId}
                        profile={profile}
                        onToggle={handleToggleProfile}
                      />
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{copy.scanTitle}</CardTitle>
          <CardDescription>{copy.scanDescription}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-4">
            <Button
              onClick={handleStartScan}
              disabled={
                startingScan ||
                !isConfigured ||
                hasUnsavedChanges ||
                testStatus?.type === 'error' ||
                Boolean(syncJob && syncJob.status === 'scanning')
              }
            >
              {startingScan
                ? 'Starting scan'
                : syncJob && syncJob.status === 'scanning'
                  ? 'Scan in progress'
                  : 'Scan library'}
            </Button>

            {hasUnsavedChanges ? (
              <p className="text-xs text-accent-yellow">
                Save your connection changes before scanning.
              </p>
            ) : !isConfigured ? (
              <p className="text-xs text-accent-yellow">
                Save your connection settings before scanning.
              </p>
            ) : testStatus?.type === 'error' ? (
              <p className="text-xs text-accent-red">
                Fix the connection error before scanning.
              </p>
            ) : null}

            {scanMessage && (
              <p
                role="status"
                className={`text-sm ${
                  scanMessage.type === 'success' ? 'text-accent-green' : 'text-accent-red'
                }`}
              >
                {scanMessage.text}
              </p>
            )}

            {syncJob && syncJob.status !== 'idle' && (
              <div className="bg-background-deep p-4 rounded-lg border border-border space-y-3">
                <div className="flex justify-between items-center text-sm font-medium">
                  <span className="capitalize text-foreground">{syncJob.status}</span>
                  {(syncJob.totalBooks ?? 0) > 0 && (
                    <span className="font-mono text-xs tabular-nums text-foreground-secondary">
                      {syncJob.processedBooks} / {syncJob.totalBooks}
                    </span>
                  )}
                </div>

                {(syncJob.totalBooks ?? 0) > 0 && (
                  <div className="w-full bg-background-hover rounded-full h-1.5 overflow-hidden">
                    <div
                      className="bg-primary h-1.5 w-full rounded-full origin-left transition-transform duration-200 ease-unslop motion-reduce:transition-none"
                      style={{
                        transform: `scaleX(${Math.min(
                          1,
                          Math.max(
                            0,
                            (syncJob.processedBooks ?? 0) / (syncJob.totalBooks ?? 1)
                          )
                        )})`,
                      }}
                    />
                  </div>
                )}

                <div className="font-mono text-xs text-foreground-muted bg-background-card border border-border p-3 rounded-md max-h-32 overflow-y-auto whitespace-pre-wrap flex flex-col gap-1">
                  <div>{syncJob.currentLogMessage || 'Waiting for log output'}</div>
                  {syncJob.activityLog && (
                    <div className="border-t border-border pt-2 mt-1">
                      {(() => {
                        try {
                          const logs = JSON.parse(syncJob.activityLog)
                          return Array.isArray(logs)
                            ? logs.map((log: string, i: number) => (
                                <div
                                  key={i}
                                  className={
                                    log.includes('[Partial Import]')
                                      ? 'text-accent-yellow'
                                      : ''
                                  }
                                >
                                  {log}
                                </div>
                              ))
                            : null
                        } catch {
                          return null
                        }
                      })()}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{copy.aboutTitle}</CardTitle>
          <CardDescription>{copy.aboutDescription}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-foreground-secondary">
          <p>
            When an approved request uses a profile from this server, Mimirr sends it here and tracks its progress:
          </p>
          <ul className="list-disc list-inside space-y-1.5 text-foreground-muted">
            <li>Searches your configured indexers</li>
            <li>Downloads the requested format</li>
            <li>Organizes and renames files into your library folder</li>
          </ul>
          <p className="pt-1 text-foreground-muted">
            Learn more at{' '}
            <a
              href="https://github.com/pennydreadful/bookshelf"
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary hover:text-primary-hover"
            >
              Bookshelf on GitHub
            </a>
            .
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
