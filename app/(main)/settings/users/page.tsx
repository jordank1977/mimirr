'use client'
import { logToClient } from "@/lib/utils/client-logger"

import { useEffect, useState } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { AdminUserNotificationsPanel } from '@/components/settings/admin-user-notifications-panel'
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
}

const KINDLE_EMAIL_ERROR = 'Must be a valid @kindle.com or @free.kindle.com address'

interface UserStats {
  total: number
  admins: number
  regularUsers: number
}

export default function UsersManagementPage() {
  const [users, setUsers] = useState<User[]>([])
  const [stats, setStats] = useState<UserStats>({
    total: 0,
    admins: 0,
    regularUsers: 0,
  })
  const [loading, setLoading] = useState(true)
  const [updatingUserId, setUpdatingUserId] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [editingUser, setEditingUser] = useState<User | null>(null)
  const [alertsUserId, setAlertsUserId] = useState<number | null>(null)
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

  // Form state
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
    fetchUsers()
  }, [])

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
        logToClient('error', 'Failed to create user:', { error: error.error instanceof Error ? error.error.message : error.error })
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
        logToClient('error', 'Failed to update user:', { error: error.error instanceof Error ? error.error.message : error.error })
        return false
      }

      setEditingUser(null)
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
        logToClient('error', 'Failed to delete user:', { error: error.error instanceof Error ? error.error.message : error.error })
        return
      }

      await fetchUsers()
    } catch (error) {
      setActionError('Failed to delete user')
      logToClient('error', 'Failed to delete user:', { error: error instanceof Error ? error.message : error })
    }
  }

  async function handleToggleRole(userId: number, currentRole: string) {
    const newRole = currentRole === 'admin' ? 'user' : 'admin'
    await handleUpdateUser(userId, { role: newRole as 'admin' | 'user' })
  }

  async function handleToggleAutoApprove(userId: number, currentAutoApprove: boolean) {
    await handleUpdateUser(userId, { autoApprove: !currentAutoApprove })
  }

  function openKindleEditor(user: User) {
    setKindleEditor({
      userId: user.id,
      kindleEmail: user.kindleEmail ?? '',
      autoSendToKindle: Boolean(user.kindleEmail) && user.autoSendToKindle,
      error: null,
    })
  }

  async function handleSaveKindle(e: React.FormEvent) {
    e.preventDefault()
    if (!kindleEditor) return

    const kindleEmail = kindleEditor.kindleEmail.trim()
    if (kindleEmail !== '' && !KINDLE_EMAIL_REGEX.test(kindleEmail)) {
      setKindleEditor({ ...kindleEditor, error: KINDLE_EMAIL_ERROR })
      return
    }

    const saved = await handleUpdateUser(kindleEditor.userId, {
      kindleEmail,
      autoSendToKindle: kindleEmail !== '' && kindleEditor.autoSendToKindle,
    })
    if (saved) {
      setKindleEditor(null)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <p className="text-foreground-muted">Loading...</p>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold text-foreground">User Management</h1>
          <p className="text-foreground-muted mt-2">
            Manage user accounts and permissions
          </p>
        </div>
        <Button onClick={() => setShowCreateForm(true)}>Create User</Button>
      </div>

      {/* Statistics */}
      {actionError && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400">
          {actionError}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-background-card border border-border rounded-lg p-4">
          <p className="text-sm text-foreground-muted">Total Users</p>
          <p className="text-2xl font-bold">{stats.total}</p>
        </div>
        <div className="bg-background-card border border-border rounded-lg p-4">
          <p className="text-sm text-foreground-muted">Administrators</p>
          <p className="text-2xl font-bold text-primary">{stats.admins}</p>
        </div>
        <div className="bg-background-card border border-border rounded-lg p-4">
          <p className="text-sm text-foreground-muted">Regular Users</p>
          <p className="text-2xl font-bold text-blue-600">{stats.regularUsers}</p>
        </div>
      </div>

      {/* Create User Form */}
      {showCreateForm && (
        <Card>
          <CardContent className="p-6">
            <h2 className="text-xl font-semibold mb-4">Create New User</h2>
            <form onSubmit={handleCreateUser} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">
                  Username *
                </label>
                <Input
                  type="text"
                  value={formData.username}
                  onChange={(e) =>
                    setFormData({ ...formData, username: e.target.value })
                  }
                  required
                  placeholder="username"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Email *</label>
                <Input
                  type="email"
                  value={formData.email}
                  onChange={(e) =>
                    setFormData({ ...formData, email: e.target.value })
                  }
                  required
                  placeholder="email@example.com"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">
                  Password *
                </label>
                <Input
                  type="password"
                  value={formData.password}
                  onChange={(e) =>
                    setFormData({ ...formData, password: e.target.value })
                  }
                  required
                  placeholder="••••••••"
                  minLength={6}
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">
                  Display Name
                </label>
                <Input
                  type="text"
                  value={formData.displayName}
                  onChange={(e) =>
                    setFormData({ ...formData, displayName: e.target.value })
                  }
                  placeholder="Optional display name"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Role *</label>
                <select
                  value={formData.role}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      role: e.target.value as 'admin' | 'user',
                    })
                  }
                  className="w-full px-3 py-2 border border-border rounded-md bg-background"
                >
                  <option value="user">User</option>
                  <option value="admin">Administrator</option>
                </select>
              </div>
              <div className="flex items-start gap-2.5 pt-1">
                <input
                  id="create-auto-approve"
                  type="checkbox"
                  checked={formData.autoApprove}
                  onChange={(e) =>
                    setFormData({ ...formData, autoApprove: e.target.checked })
                  }
                  className="mt-1 h-4 w-4 rounded border-border accent-primary"
                />
                <label htmlFor="create-auto-approve" className="text-sm">
                  <span className="font-medium block">Auto-approve book requests</span>
                  <span className="text-foreground-muted">
                    Automatically approve and send this user&apos;s book requests to Bookshelf without manual admin review.
                  </span>
                </label>
              </div>
              <div className="flex items-start gap-2.5">
                <input
                  id="create-email-alerts"
                  type="checkbox"
                  checked={formData.emailAlerts}
                  onChange={(e) =>
                    setFormData({ ...formData, emailAlerts: e.target.checked })
                  }
                  className="mt-1 h-4 w-4 rounded border-border accent-primary"
                />
                <label htmlFor="create-email-alerts" className="text-sm">
                  <span className="font-medium block">Email alerts</span>
                  <span className="text-foreground-muted">
                    Email this user when a requested book is ready. Inbox alerts are always on by default.
                  </span>
                </label>
              </div>
              <div>
                <label htmlFor="create-kindle-email" className="block text-sm font-medium mb-1">
                  Kindle Email
                </label>
                <Input
                  id="create-kindle-email"
                  type="email"
                  value={formData.kindleEmail}
                  onChange={(e) =>
                    setFormData({ ...formData, kindleEmail: e.target.value })
                  }
                  placeholder="name@kindle.com (optional)"
                />
              </div>
              <div className="flex items-start gap-2.5 pt-1">
                <input
                  id="create-auto-send-kindle"
                  type="checkbox"
                  checked={formData.kindleEmail.trim() !== '' && formData.autoSendToKindle}
                  disabled={formData.kindleEmail.trim() === ''}
                  onChange={(e) =>
                    setFormData({ ...formData, autoSendToKindle: e.target.checked })
                  }
                  className="mt-1 h-4 w-4 rounded border-border accent-primary disabled:opacity-50"
                />
                <label htmlFor="create-auto-send-kindle" className="text-sm">
                  <span className="font-medium block">Auto-send to Kindle</span>
                  <span className="text-foreground-muted">
                    Email each fulfilled eBook request to this Kindle address. Requires a Kindle email.
                  </span>
                </label>
              </div>
              <div className="flex gap-2 pt-2">
                <Button type="submit">Create User</Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowCreateForm(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Users List */}
      <div className="space-y-4">
        {users.length === 0 ? (
          <div className="text-center py-12">
            <p className="text-foreground-muted">No users found</p>
          </div>
        ) : (
          users.map((user) => (
            <Card key={user.id}>
              <CardContent className="p-4">
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-semibold">{user.username}</h3>
                      <span
                        className={`text-xs px-2 py-1 rounded-full font-medium ${
                          user.role === 'admin'
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200'
                        }`}
                      >
                        {user.role === 'admin' ? 'Admin' : 'User'}
                      </span>
                      {user.autoApprove && (
                        <span className="text-xs px-2 py-1 rounded-full font-medium bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                          Auto-Approve
                        </span>
                      )}
                      {user.autoSendToKindle && user.kindleEmail && (
                        <span className="text-xs px-2 py-1 rounded-full font-medium bg-primary/15 text-primary border border-primary/30">
                          Auto-Send to Kindle
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-foreground-muted mt-1">
                      {user.email}
                    </p>
                    {user.kindleEmail && (
                      <p className="text-sm text-foreground-muted">
                        Kindle: {user.kindleEmail}
                      </p>
                    )}
                    {user.displayName && (
                      <p className="text-sm text-foreground-muted">
                        Display: {user.displayName}
                      </p>
                    )}
                    <p className="text-xs text-foreground-muted mt-2">
                      Created: {new Date(user.createdAt).toLocaleDateString()}
                      {user.lastLoginAt && (
                        <>
                          {' '}
                          · Last login:{' '}
                          {new Date(user.lastLoginAt).toLocaleDateString()}
                        </>
                      )}
                    </p>
                  </div>
                  {user.username !== 'system_sync' && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        aria-expanded={alertsUserId === user.id}
                        onClick={() =>
                          setAlertsUserId(alertsUserId === user.id ? null : user.id)
                        }
                      >
                        {alertsUserId === user.id ? 'Close alerts' : 'Alerts'}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={updatingUserId === user.id}
                        onClick={() => handleToggleAutoApprove(user.id, user.autoApprove)}
                      >
                        {user.autoApprove ? 'Disable Auto-Approve' : 'Enable Auto-Approve'}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={updatingUserId === user.id}
                        onClick={() =>
                          kindleEditor?.userId === user.id
                            ? setKindleEditor(null)
                            : openKindleEditor(user)
                        }
                      >
                        Kindle
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={updatingUserId === user.id}
                        onClick={() => handleToggleRole(user.id, user.role)}
                      >
                        {user.role === 'admin' ? 'Make User' : 'Make Admin'}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={updatingUserId === user.id}
                        onClick={() => handleDeleteUser(user.id, user.username)}
                        className="text-red-600 hover:text-red-700"
                      >
                        Delete
                      </Button>
                    </div>
                  )}
                </div>
                {alertsUserId === user.id && user.username !== 'system_sync' && (
                  <AdminUserNotificationsPanel userId={user.id} />
                )}
                {kindleEditor?.userId === user.id && (
                  <form
                    onSubmit={handleSaveKindle}
                    className="mt-4 space-y-3 border-t border-border pt-4"
                  >
                    <div>
                      <label
                        htmlFor={`kindle-email-${user.id}`}
                        className="block text-sm font-medium mb-1"
                      >
                        Kindle Email
                      </label>
                      <Input
                        id={`kindle-email-${user.id}`}
                        type="email"
                        value={kindleEditor.kindleEmail}
                        onChange={(e) =>
                          setKindleEditor({
                            ...kindleEditor,
                            kindleEmail: e.target.value,
                            error: null,
                          })
                        }
                        placeholder="name@kindle.com (leave blank to remove)"
                      />
                      {kindleEditor.error && (
                        <p className="mt-1 text-sm text-red-600 dark:text-red-400">
                          {kindleEditor.error}
                        </p>
                      )}
                    </div>
                    <div className="flex items-start gap-2.5">
                      <input
                        id={`kindle-auto-send-${user.id}`}
                        type="checkbox"
                        checked={kindleEditor.kindleEmail.trim() !== '' && kindleEditor.autoSendToKindle}
                        disabled={kindleEditor.kindleEmail.trim() === ''}
                        onChange={(e) =>
                          setKindleEditor({
                            ...kindleEditor,
                            autoSendToKindle: e.target.checked,
                          })
                        }
                        className="mt-1 h-4 w-4 rounded border-border accent-primary disabled:opacity-50"
                      />
                      <label htmlFor={`kindle-auto-send-${user.id}`} className="text-sm">
                        <span className="font-medium block">Auto-send to Kindle</span>
                        <span className="text-foreground-muted">
                          The sender address must be on this person&apos;s Amazon Approved Personal Document E-mail List.
                        </span>
                      </label>
                    </div>
                    <div className="flex gap-2">
                      <Button type="submit" size="sm" disabled={updatingUserId === user.id}>
                        Save Kindle Settings
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setKindleEditor(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                )}
              </CardContent>
            </Card>
          ))
        )}
      </div>

      <ConfirmDialog
        open={deleteConfirm.show}
        onOpenChange={(show) =>
          setDeleteConfirm({ show, id: null, username: '' })
        }
        onConfirm={confirmDeleteUser}
        title="Delete User"
        description={`Are you sure you want to delete user "${deleteConfirm.username}"? This action cannot be undone.`}
        confirmText="Delete User"
        cancelText="Cancel"
        variant="destructive"
      />
    </div>
  )
}
