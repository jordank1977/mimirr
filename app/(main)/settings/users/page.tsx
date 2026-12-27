'use client'

import { useEffect, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { AdminUserNotificationsPanel } from '@/components/settings/admin-user-notifications-panel'
import { logToClient } from '@/lib/utils/client-logger'
import { KINDLE_EMAIL_REGEX } from '@/lib/utils/validation'

interface User {
  id: number
  username: string
  email: string
  displayName: string | null
  role: 'admin' | 'user'
  autoApprove: boolean
  kindleEmail: string | null
  autoSendToKindle: boolean
  createdAt: Date
  lastLoginAt: Date | null
}

interface KindleEditorState {
  userId: number
  kindleEmail: string
  autoSendToKindle: boolean
  error: string | null
  feedback: string | null
}

const KINDLE_EMAIL_ERROR = 'Must be a valid @kindle.com or @free.kindle.com address'

interface UserStats {
  total: number
  admins: number
  regularUsers: number
}

type DrawerTab = 'access' | 'alerts'

export default function UsersManagementPage() {
  const [users, setUsers] = useState<User[]>([])
  const [stats, setStats] = useState<UserStats>({ total: 0, admins: 0, regularUsers: 0 })
  const [currentAdminId, setCurrentAdminId] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [updatingUserId, setUpdatingUserId] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [expandedUserId, setExpandedUserId] = useState<number | null>(null)
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('access')
  const [kindleEditor, setKindleEditor] = useState<KindleEditorState | null>(null)
  const [deleteConfirm, setDeleteConfirm] = useState<{
    show: boolean
    id: number | null
    username: string
  }>({
    show: false,
    id: null,
    username: '',
  })

  const [formData, setFormData] = useState({
    username: '',
    email: '',
    password: '',
    displayName: '',
    role: 'user' as 'admin' | 'user',
    autoApprove: false,
    emailAlerts: false,
    kindleEmail: '',
    autoSendToKindle: false,
  })

  useEffect(() => {
    void Promise.all([fetchUsers(), fetchSession()])
  }, [])

  async function fetchSession() {
    try {
      const response = await fetch('/api/auth/session')
      if (!response.ok) return
      const data = await response.json()
      setCurrentAdminId(typeof data.user?.id === 'number' ? data.user.id : null)
    } catch {
      // Non-fatal: server-side checks still protect self-demotion and self-deletion
    }
  }

  async function fetchUsers() {
    try {
      const response = await fetch('/api/users')
      const data = await response.json()
      setUsers(data.users || [])
      setStats(data.stats || { total: 0, admins: 0, regularUsers: 0 })
    } catch (error) {
      logToClient('error', 'Failed to fetch users:', { error: error instanceof Error ? error.message : error })
    } finally {
      setLoading(false)
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault()
    setActionError(null)

    const kindleEmail = formData.kindleEmail.trim()
    if (kindleEmail !== '' && !KINDLE_EMAIL_REGEX.test(kindleEmail)) {
      setActionError(KINDLE_EMAIL_ERROR)
      return
    }

    try {
      const { emailAlerts, ...userPayload } = formData
      const response = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...userPayload,
          kindleEmail,
          autoSendToKindle: kindleEmail !== '' && formData.autoSendToKindle,
        }),
      })

      if (!response.ok) {
        const error = await response.json()
        setActionError(error.error || 'Failed to create user')
        logToClient('error', 'Failed to create user:', {
          error: error.error instanceof Error ? error.error.message : error.error,
        })
        return
      }

      if (emailAlerts) {
        const created = await response.json().catch(() => ({}))
        const createdId: number | undefined = created.user?.id
        if (createdId) {
          const prefsResponse = await fetch(`/api/users/${createdId}/notifications`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ emailEnabled: true }),
          })
          if (!prefsResponse.ok) {
            setActionError('User created, but email alerts could not be turned on. Open Alerts on the user to retry.')
          }
        }
      }

      setShowCreateForm(false)
      setFormData({
        username: '',
        email: '',
        password: '',
        displayName: '',
        role: 'user',
        autoApprove: false,
        emailAlerts: false,
        kindleEmail: '',
        autoSendToKindle: false,
      })
      await fetchUsers()
    } catch (error) {
      setActionError('Failed to create user')
      logToClient('error', 'Failed to create user:', { error: error instanceof Error ? error.message : error })
    }
  }

  async function handleUpdateUser(userId: number, updates: Partial<User>): Promise<boolean> {
    setActionError(null)
    setUpdatingUserId(userId)
    try {
      const response = await fetch(`/api/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      })

      if (!response.ok) {
        const error = await response.json()
        setActionError(error.error || 'Failed to update user')
        logToClient('error', 'Failed to update user:', {
          error: error.error instanceof Error ? error.error.message : error.error,
        })
        return false
      }

      await fetchUsers()
      return true
    } catch (error) {
      setActionError('Failed to update user')
      logToClient('error', 'Failed to update user:', { error: error instanceof Error ? error.message : error })
      return false
    } finally {
      setUpdatingUserId(null)
    }
  }

  function handleDeleteUser(userId: number, username: string) {
    setDeleteConfirm({ show: true, id: userId, username })
  }

  async function confirmDeleteUser() {
    if (!deleteConfirm.id) return
    setActionError(null)

    try {
      const response = await fetch(`/api/users/${deleteConfirm.id}`, {
        method: 'DELETE',
      })

      if (!response.ok) {
        const error = await response.json()
        setActionError(error.error || 'Failed to delete user')
        logToClient('error', 'Failed to delete user:', {
          error: error.error instanceof Error ? error.error.message : error.error,
        })
        return
      }

      if (expandedUserId === deleteConfirm.id) {
        setExpandedUserId(null)
        setKindleEditor(null)
      }
      await fetchUsers()
    } catch (error) {
      setActionError('Failed to delete user')
      logToClient('error', 'Failed to delete user:', { error: error instanceof Error ? error.message : error })
    }
  }

  function toggleManageUser(user: User) {
    if (expandedUserId === user.id) {
      setExpandedUserId(null)
      setKindleEditor(null)
      return
    }
    setExpandedUserId(user.id)
    setDrawerTab('access')
    setKindleEditor({
      userId: user.id,
      kindleEmail: user.kindleEmail ?? '',
      autoSendToKindle: Boolean(user.kindleEmail) && user.autoSendToKindle,
      error: null,
      feedback: null,
    })
  }

  async function handleSaveKindle(e: React.FormEvent) {
    e.preventDefault()
    if (!kindleEditor) return

    const kindleEmail = kindleEditor.kindleEmail.trim()
    if (kindleEmail !== '' && !KINDLE_EMAIL_REGEX.test(kindleEmail)) {
      setKindleEditor({ ...kindleEditor, error: KINDLE_EMAIL_ERROR, feedback: null })
      return
    }

    const nextAutoSend = kindleEmail !== '' && kindleEditor.autoSendToKindle
    const saved = await handleUpdateUser(kindleEditor.userId, {
      kindleEmail,
      autoSendToKindle: nextAutoSend,
    })
    if (saved) {
      setKindleEditor({
        ...kindleEditor,
        kindleEmail,
        autoSendToKindle: nextAutoSend,
        error: null,
        feedback: 'Kindle settings saved.',
      })
    }
  }

  async function handleClearKindle(userId: number) {
    const saved = await handleUpdateUser(userId, {
      kindleEmail: '',
      autoSendToKindle: false,
    })
    if (saved) {
      setKindleEditor({
        userId,
        kindleEmail: '',
        autoSendToKindle: false,
        error: null,
        feedback: 'Kindle address cleared.',
      })
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <p className="text-sm text-foreground-muted">Loading users</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-serif text-xl font-normal text-foreground">Users</h2>
          <p className="font-mono text-xs text-foreground-muted tabular-nums mt-1">
            {stats.total} {stats.total === 1 ? 'account' : 'accounts'} · {stats.admins}{' '}
            {stats.admins === 1 ? 'administrator' : 'administrators'} · {stats.regularUsers}{' '}
            {stats.regularUsers === 1 ? 'reader' : 'readers'}
          </p>
        </div>
        <Button
          type="button"
          variant={showCreateForm ? 'outline' : 'default'}
          size="sm"
          onClick={() => setShowCreateForm((prev) => !prev)}
        >
          {showCreateForm ? 'Close form' : 'Add user'}
        </Button>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-lg border border-accent-red/40 bg-accent-red/10 px-4 py-3 text-sm text-accent-red"
        >
          {actionError}
        </div>
      )}

      {showCreateForm && (
        <Card>
          <CardHeader>
            <CardTitle>Add user</CardTitle>
            <CardDescription>
              Create a household account and set its initial permissions and Kindle address
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateUser} className="space-y-5">
              <div className="grid gap-4 md:grid-cols-2">
                <Input
                  id="create-username"
                  label="Username"
                  type="text"
                  value={formData.username}
                  onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                  required
                  placeholder="username"
                />
                <Input
                  id="create-email"
                  label="Email"
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  required
                  placeholder="email@example.com"
                />
                <Input
                  id="create-password"
                  label="Password"
                  type="password"
                  autoComplete="new-password"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  required
                  placeholder="At least 6 characters"
                  minLength={6}
                />
                <Input
                  id="create-display-name"
                  label="Display name (optional)"
                  type="text"
                  value={formData.displayName}
                  onChange={(e) => setFormData({ ...formData, displayName: e.target.value })}
                  placeholder="Display name"
                />
                <div>
                  <label htmlFor="create-role" className="block text-sm font-medium text-foreground mb-2">
                    Role
                  </label>
                  <select
                    id="create-role"
                    value={formData.role}
                    onChange={(e) =>
                      setFormData({ ...formData, role: e.target.value as 'admin' | 'user' })
                    }
                    className="flex h-10 w-full rounded-lg border border-border bg-background-deep px-3 text-sm text-foreground hover:border-border-light focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/60 transition-[border-color,box-shadow] duration-150 ease-unslop"
                  >
                    <option value="user">Reader</option>
                    <option value="admin">Administrator</option>
                  </select>
                </div>
                <Input
                  id="create-kindle-email"
                  label="Kindle address (optional)"
                  type="email"
                  value={formData.kindleEmail}
                  onChange={(e) => setFormData({ ...formData, kindleEmail: e.target.value })}
                  placeholder="name@kindle.com"
                />
              </div>

              <div className="space-y-3 border-t border-border pt-4">
                <div className="flex items-start gap-3">
                  <input
                    id="create-auto-approve"
                    type="checkbox"
                    checked={formData.autoApprove}
                    onChange={(e) => setFormData({ ...formData, autoApprove: e.target.checked })}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-primary cursor-pointer"
                  />
                  <label htmlFor="create-auto-approve" className="cursor-pointer">
                    <span className="block text-sm font-medium text-foreground">Auto-approve requests</span>
                    <span className="block text-xs text-foreground-muted mt-0.5">
                      Send this account&apos;s book requests straight to Bookshelf without manual review
                    </span>
                  </label>
                </div>

                <div className="flex items-start gap-3">
                  <input
                    id="create-email-alerts"
                    type="checkbox"
                    checked={formData.emailAlerts}
                    onChange={(e) => setFormData({ ...formData, emailAlerts: e.target.checked })}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-primary cursor-pointer"
                  />
                  <label htmlFor="create-email-alerts" className="cursor-pointer">
                    <span className="block text-sm font-medium text-foreground">Email alerts</span>
                    <span className="block text-xs text-foreground-muted mt-0.5">
                      Email this user when a requested book is ready
                    </span>
                  </label>
                </div>

                <div className="flex items-start gap-3">
                  <input
                    id="create-auto-send-kindle"
                    type="checkbox"
                    checked={formData.kindleEmail.trim() !== '' && formData.autoSendToKindle}
                    disabled={formData.kindleEmail.trim() === ''}
                    onChange={(e) => setFormData({ ...formData, autoSendToKindle: e.target.checked })}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-primary cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <label
                    htmlFor="create-auto-send-kindle"
                    className={formData.kindleEmail.trim() === '' ? 'cursor-not-allowed opacity-65' : 'cursor-pointer'}
                  >
                    <span className="block text-sm font-medium text-foreground">Auto-send eBooks to Kindle</span>
                    <span className="block text-xs text-foreground-muted mt-0.5">
                      Email each fulfilled eBook request to this Kindle address
                    </span>
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <Button type="submit" size="sm">
                  Create user
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => setShowCreateForm(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {users.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-sm text-foreground-muted">No users found</p>
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-border">
            {users.map((user) => {
              const isSystemSync = user.username === 'system_sync'
              const isSelf = user.id === currentAdminId
              const isExpanded = expandedUserId === user.id
              const hasDistinctDisplay =
                Boolean(user.displayName && user.displayName.trim() && user.displayName.trim() !== user.username)
              const editorForUser = kindleEditor?.userId === user.id ? kindleEditor : null
              const isKindleDirty = Boolean(
                editorForUser &&
                  (editorForUser.kindleEmail.trim() !== (user.kindleEmail ?? '') ||
                    (editorForUser.kindleEmail.trim() !== '' && editorForUser.autoSendToKindle) !==
                      Boolean(user.kindleEmail && user.autoSendToKindle))
              )

              return (
                <li key={user.id}>
                  <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        {hasDistinctDisplay ? (
                          <>
                            <span className="text-sm font-medium text-foreground">{user.displayName}</span>
                            <span className="font-mono text-xs text-foreground-muted">@{user.username}</span>
                          </>
                        ) : (
                          <span className="text-sm font-medium text-foreground">{user.username}</span>
                        )}

                        {isSelf && <span className="font-mono text-[11px] text-foreground-muted">You</span>}

                        {isSystemSync ? (
                          <span className="font-mono text-[11px] text-foreground-muted">Library sync account</span>
                        ) : (
                          <>
                            {user.role === 'admin' && (
                              <span className="font-mono text-[11px] text-foreground-secondary px-1.5 py-0.5 rounded bg-background-hover border border-border leading-none">
                                Admin
                              </span>
                            )}
                            {user.autoApprove && (
                              <span className="font-mono text-[11px] text-foreground-muted">
                                Auto-approve
                              </span>
                            )}
                            {user.kindleEmail && (
                              <span className="font-mono text-[11px] text-foreground-muted">
                                {user.autoSendToKindle ? 'Kindle auto-send' : 'Kindle linked'}
                              </span>
                            )}
                          </>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-foreground-secondary">
                        <span className="break-all">{user.email}</span>
                        {user.kindleEmail && (
                          <span className="text-foreground-muted break-all">· Kindle {user.kindleEmail}</span>
                        )}
                      </div>

                      <p className="mt-1 font-mono text-[11px] text-foreground-muted tabular-nums">
                        Added {new Date(user.createdAt).toLocaleDateString()}
                        {user.lastLoginAt
                          ? ` · Last sign-in ${new Date(user.lastLoginAt).toLocaleDateString()}`
                          : ' · Never signed in'}
                      </p>
                    </div>

                    {!isSystemSync && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-expanded={isExpanded}
                        onClick={() => toggleManageUser(user)}
                      >
                        {isExpanded ? 'Done' : 'Manage'}
                      </Button>
                    )}
                  </div>

                  {isExpanded && !isSystemSync && (
                    <div className="border-t border-border bg-background-deep/50 px-5 py-5 space-y-5">
                      <div role="tablist" aria-label={`Manage ${user.username}`} className="flex gap-6 border-b border-border">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={drawerTab === 'access'}
                          onClick={() => setDrawerTab('access')}
                          className={`pb-3 -mb-px border-b-2 text-sm font-medium transition-colors duration-150 ease-unslop ${
                            drawerTab === 'access'
                              ? 'border-primary text-primary'
                              : 'border-transparent text-foreground-muted hover:text-foreground'
                          }`}
                        >
                          Access &amp; Kindle
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={drawerTab === 'alerts'}
                          onClick={() => setDrawerTab('alerts')}
                          className={`pb-3 -mb-px border-b-2 text-sm font-medium transition-colors duration-150 ease-unslop ${
                            drawerTab === 'alerts'
                              ? 'border-primary text-primary'
                              : 'border-transparent text-foreground-muted hover:text-foreground'
                          }`}
                        >
                          Alerts
                        </button>
                      </div>

                      {drawerTab === 'access' ? (
                        <div className="space-y-6">
                          <div className="grid gap-6 md:grid-cols-2">
                            <div className="space-y-4">
                              <h4 className="font-mono text-[11px] text-foreground-muted">Permissions</h4>
                              <div>
                                <label
                                  htmlFor={`user-role-${user.id}`}
                                  className="block text-sm font-medium text-foreground mb-2"
                                >
                                  Account role
                                </label>
                                <select
                                  id={`user-role-${user.id}`}
                                  value={user.role}
                                  disabled={updatingUserId === user.id || isSelf}
                                  onChange={(e) =>
                                    void handleUpdateUser(user.id, {
                                      role: e.target.value as 'admin' | 'user',
                                    })
                                  }
                                  className="flex h-10 w-full rounded-lg border border-border bg-background-deep px-3 text-sm text-foreground hover:border-border-light focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/60 transition-[border-color,box-shadow] duration-150 ease-unslop disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                  <option value="user">Reader</option>
                                  <option value="admin">Administrator</option>
                                </select>
                                <p className="text-xs text-foreground-muted mt-2">
                                  {isSelf
                                    ? 'You cannot remove your own administrator role'
                                    : 'Administrators approve requests, manage library servers, and edit accounts'}
                                </p>
                              </div>

                              <div className="flex items-start gap-3 pt-1">
                                <input
                                  id={`user-auto-approve-${user.id}`}
                                  type="checkbox"
                                  checked={user.autoApprove}
                                  disabled={updatingUserId === user.id}
                                  onChange={() =>
                                    void handleUpdateUser(user.id, { autoApprove: !user.autoApprove })
                                  }
                                  className="mt-0.5 h-4 w-4 shrink-0 accent-primary cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                                />
                                <label
                                  htmlFor={`user-auto-approve-${user.id}`}
                                  className={updatingUserId === user.id ? 'cursor-not-allowed' : 'cursor-pointer'}
                                >
                                  <span className="block text-sm font-medium text-foreground">
                                    Auto-approve requests
                                  </span>
                                  <span className="block text-xs text-foreground-muted mt-0.5">
                                    Send this account&apos;s book requests straight to Bookshelf without manual review
                                  </span>
                                </label>
                              </div>
                            </div>

                            {editorForUser && (
                              <form onSubmit={handleSaveKindle} className="space-y-4">
                                <h4 className="font-mono text-[11px] text-foreground-muted">Kindle delivery</h4>
                                <Input
                                  id={`kindle-email-${user.id}`}
                                  label="Kindle address"
                                  type="email"
                                  value={editorForUser.kindleEmail}
                                  onChange={(e) =>
                                    setKindleEditor({
                                      ...editorForUser,
                                      kindleEmail: e.target.value,
                                      error: null,
                                      feedback: null,
                                    })
                                  }
                                  placeholder="name@kindle.com"
                                  error={editorForUser.error || undefined}
                                />

                                <div className="flex items-start gap-3">
                                  <input
                                    id={`kindle-auto-send-${user.id}`}
                                    type="checkbox"
                                    checked={
                                      editorForUser.kindleEmail.trim() !== '' && editorForUser.autoSendToKindle
                                    }
                                    disabled={editorForUser.kindleEmail.trim() === ''}
                                    onChange={(e) =>
                                      setKindleEditor({
                                        ...editorForUser,
                                        autoSendToKindle: e.target.checked,
                                        feedback: null,
                                      })
                                    }
                                    className="mt-0.5 h-4 w-4 shrink-0 accent-primary cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                                  />
                                  <label
                                    htmlFor={`kindle-auto-send-${user.id}`}
                                    className={
                                      editorForUser.kindleEmail.trim() === ''
                                        ? 'cursor-not-allowed opacity-65'
                                        : 'cursor-pointer'
                                    }
                                  >
                                    <span className="block text-sm font-medium text-foreground">
                                      Auto-send eBooks to Kindle
                                    </span>
                                    <span className="block text-xs text-foreground-muted mt-0.5">
                                      Email fulfilled eBook requests to this Kindle address. Add Mimirr&apos;s sender
                                      address to Amazon&apos;s Approved Personal Document E-mail List.
                                    </span>
                                  </label>
                                </div>

                                {editorForUser.feedback && (
                                  <p role="status" className="text-xs text-accent-green">
                                    {editorForUser.feedback}
                                  </p>
                                )}

                                <div className="flex flex-wrap items-center gap-2">
                                  <Button
                                    type="submit"
                                    size="sm"
                                    disabled={updatingUserId === user.id || !isKindleDirty}
                                  >
                                    {updatingUserId === user.id ? 'Saving' : 'Save Kindle'}
                                  </Button>
                                  {user.kindleEmail && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      disabled={updatingUserId === user.id}
                                      onClick={() => void handleClearKindle(user.id)}
                                    >
                                      Clear address
                                    </Button>
                                  )}
                                </div>
                              </form>
                            )}
                          </div>

                          {!isSelf && (
                            <div className="border-t border-border pt-4 flex flex-wrap items-center justify-between gap-3">
                              <p className="text-xs text-foreground-muted">
                                Delete this account and its request history permanently
                              </p>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={updatingUserId === user.id}
                                onClick={() => handleDeleteUser(user.id, user.username)}
                                className="text-accent-red border-border hover:bg-accent-red/10 hover:text-accent-red hover:border-accent-red/40"
                              >
                                Delete user
                              </Button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <AdminUserNotificationsPanel userId={user.id} userRole={user.role} />
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </Card>
      )}

      <ConfirmDialog
        open={deleteConfirm.show}
        onOpenChange={(show) => setDeleteConfirm({ show, id: null, username: '' })}
        onConfirm={confirmDeleteUser}
        title="Delete user"
        description={`Delete ${deleteConfirm.username} and all of their request history? This cannot be undone.`}
        confirmText="Delete user"
        cancelText="Cancel"
        variant="destructive"
      />
    </div>
  )
}
