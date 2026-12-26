'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { logToClient } from '@/lib/utils/client-logger'

interface Library {
  id: string
  name: string
  mediaType: string
}

interface FormState {
  enabled: boolean
  url: string
  apiKey: string
  libraryId: string
  publicUrl: string
}

type Status = { type: 'success' | 'error'; text: string } | null

const EMPTY: FormState = { enabled: false, url: '', apiKey: '', libraryId: '', publicUrl: '' }

export default function AudiobookshelfSettingsPage() {
  const [form, setForm] = useState<FormState>(EMPTY)
  const [hasStoredKey, setHasStoredKey] = useState(false)
  const [libraries, setLibraries] = useState<Library[]>([])
  const [loading, setLoading] = useState(true)
  const [testing, setTesting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<Status>(null)

  useEffect(() => {
    async function load() {
      try {
        const response = await fetch('/api/settings/audiobookshelf')
        if (!response.ok) throw new Error('Failed to load settings')
        const data = await response.json()
        setForm({
          enabled: Boolean(data.enabled),
          url: data.url || '',
          apiKey: '',
          libraryId: data.libraryId || '',
          publicUrl: data.publicUrl || '',
        })
        setHasStoredKey(Boolean(data.hasApiKey))
        if (data.libraryId) {
          setLibraries([{ id: data.libraryId, name: data.libraryId, mediaType: 'book' }])
        }
      } catch (error) {
        logToClient('error', 'Failed to load Audiobookshelf settings', {
          error: error instanceof Error ? error.message : error,
        })
        setStatus({ type: 'error', text: 'Could not load Audiobookshelf settings.' })
      } finally {
        setLoading(false)
      }
    }
    void load()
  }, [])

  async function handleTest() {
    setTesting(true)
    setStatus(null)
    try {
      const response = await fetch('/api/settings/audiobookshelf/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: form.url, ...(form.apiKey ? { apiKey: form.apiKey } : {}) }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setStatus({ type: 'error', text: data.error || 'Connection test failed.' })
        return
      }
      const found: Library[] = data.libraries || []
      const bookLibraries = found.filter((l) => l.mediaType === 'book')
      setLibraries(bookLibraries.length > 0 ? bookLibraries : found)
      if (!form.libraryId && bookLibraries.length === 1) {
        setForm((prev) => ({ ...prev, libraryId: bookLibraries[0].id }))
      }
      setStatus({
        type: 'success',
        text: `Connected. Found ${found.length} librar${found.length === 1 ? 'y' : 'ies'}.`,
      })
    } finally {
      setTesting(false)
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setStatus(null)
    try {
      const response = await fetch('/api/settings/audiobookshelf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: form.enabled,
          url: form.url,
          libraryId: form.libraryId,
          publicUrl: form.publicUrl,
          ...(form.apiKey ? { apiKey: form.apiKey } : {}),
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setStatus({ type: 'error', text: data.error || 'Could not save settings.' })
        return
      }
      setHasStoredKey(Boolean(data.hasApiKey))
      setForm((prev) => ({ ...prev, apiKey: '' }))
      setStatus({ type: 'success', text: 'Audiobookshelf settings saved.' })
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <p className="text-sm text-foreground-muted">Loading Audiobookshelf settings</p>
      </div>
    )
  }

  const canTest = Boolean(form.url && (form.apiKey || hasStoredKey))

  return (
    <div className="space-y-8">
      <Card>
        <CardHeader>
          <CardTitle>Audiobookshelf</CardTitle>
          <CardDescription>
            Mimirr asks Audiobookshelf to scan after an audiobook downloads, then alerts the reader once the title
            appears in the library. Mimirr only scans and reads; it never edits or deletes anything in
            Audiobookshelf.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-6">
            <div className="flex items-start gap-3">
              <input
                id="abs-enabled"
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
                className="mt-0.5 h-4 w-4 accent-primary cursor-pointer"
              />
              <label htmlFor="abs-enabled" className="cursor-pointer">
                <span className="block text-sm font-medium text-foreground">Confirm audiobooks in Audiobookshelf</span>
                <span className="block text-xs text-foreground-muted mt-0.5">
                  When off, Mimirr alerts readers as soon as Bookshelf finds the audiobook files.
                </span>
              </label>
            </div>

            <Input
              label="Server URL"
              type="url"
              placeholder="http://audiobookshelf:13378"
              value={form.url}
              onChange={(e) => setForm({ ...form, url: e.target.value })}
              required
            />

            <div className="space-y-2">
              <Input
                label="API key"
                type="password"
                autoComplete="new-password"
                placeholder={hasStoredKey ? 'Saved. Leave blank to keep it.' : 'Paste an Audiobookshelf API key'}
                value={form.apiKey}
                onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
              />
              <p className="text-xs text-foreground-muted">
                Create the key in Audiobookshelf under Settings → API Keys, and assign it to an admin user so it can
                start scans.
              </p>
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[14rem]">
                <label htmlFor="abs-library" className="block text-sm font-medium text-foreground mb-2">
                  Library
                </label>
                <select
                  id="abs-library"
                  value={form.libraryId}
                  onChange={(e) => setForm({ ...form, libraryId: e.target.value })}
                  className="flex h-10 w-full rounded-lg border border-border bg-background-deep px-3 text-sm text-foreground hover:border-border-light focus:outline-none focus:border-primary"
                >
                  <option value="">Test the connection to load libraries</option>
                  {libraries.map((library) => (
                    <option key={library.id} value={library.id}>
                      {library.name}
                    </option>
                  ))}
                </select>
              </div>
              <Button type="button" variant="outline" onClick={handleTest} disabled={!canTest || testing || saving}>
                {testing ? 'Testing' : 'Test connection'}
              </Button>
            </div>

            <div className="space-y-2">
              <Input
                label="Public URL (optional)"
                type="url"
                placeholder="https://audiobooks.example.org"
                value={form.publicUrl}
                onChange={(e) => setForm({ ...form, publicUrl: e.target.value })}
              />
              <p className="text-xs text-foreground-muted">
                The address readers use outside your network. Alert emails link straight to the audiobook here.
              </p>
            </div>

            {status && (
              <p role="status" className={`text-sm ${status.type === 'success' ? 'text-accent-green' : 'text-accent-red'}`}>
                {status.text}
              </p>
            )}

            <Button type="submit" disabled={saving || testing}>
              {saving ? 'Saving' : 'Save'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
