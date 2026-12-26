'use client'
import { logToClient } from "@/lib/utils/client-logger"

import { useEffect, useState, useRef, memo } from 'react'
import Link from 'next/link'
import { formatDistanceToNow } from 'date-fns'
import { Bell, BellOff } from 'lucide-react'
import { registerServiceWorker, setAppBadgeCount } from '@/lib/client/push'

interface Notification {
  id: number
  type: string
  title: string
  message: string
  link?: string
  isRead: boolean
  createdAt: Date
}

export const NotificationBell = memo(function NotificationBell() {
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [isOpen, setIsOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    fetchNotifications()

    // Poll for new notifications every 10 seconds, but pause when tab is hidden
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchNotifications()
      }
    }, 10000)

    // Also fetch when tab becomes visible again
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchNotifications()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)

    // Keep the push service worker registered and refresh the inbox the moment a push arrives
    void registerServiceWorker()
    const handleWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type === 'mimirr:notification') {
        fetchNotifications()
      }
    }
    navigator.serviceWorker?.addEventListener('message', handleWorkerMessage)

    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      navigator.serviceWorker?.removeEventListener('message', handleWorkerMessage)
    }
  }, [])

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
      return () => document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isOpen])

  async function fetchNotifications() {
    try {
      const response = await fetch('/api/notifications')
      if (response.ok) {
        const data = await response.json()
        const list: Notification[] = data.notifications || []
        const unread = list.filter((n) => !n.isRead).length
        setNotifications(list)
        setUnreadCount(unread)
        setAppBadgeCount(unread)
      }
    } catch (error) {
      logToClient('error', 'Failed to fetch notifications:', { error: error instanceof Error ? error.message : error })
    }
  }

  async function markAsRead(id: number) {
    try {
      await fetch(`/api/notifications/${id}`, { method: 'POST' })
      await fetchNotifications()
    } catch (error) {
      logToClient('error', 'Failed to mark notification as read:', { error: error instanceof Error ? error.message : error })
    }
  }

  async function markAllAsRead() {
    setLoading(true)
    try {
      await fetch('/api/notifications/read-all', { method: 'POST' })
      await fetchNotifications()
    } catch (error) {
      logToClient('error', 'Failed to mark all as read:', { error: error instanceof Error ? error.message : error })
    } finally {
      setLoading(false)
    }
  }

  function handleNotificationClick(notification: Notification) {
    if (!notification.isRead) {
      markAsRead(notification.id)
    }
    setIsOpen(false)
  }

  const recentNotifications = notifications.slice(0, 10)

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="relative h-9 w-9 inline-flex items-center justify-center rounded-lg text-foreground-secondary hover:text-foreground hover:bg-background-hover transition-colors duration-150 ease-unslop"
        aria-label="Notifications"
      >
        <Bell size={18} strokeWidth={1.5} />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 h-4 min-w-4 px-1 inline-flex items-center justify-center rounded bg-primary text-primary-foreground font-mono text-[11px] font-medium tabular-nums leading-none">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-background-card border border-border rounded-xl shadow-2xl z-50 max-h-[28rem] overflow-hidden flex flex-col">
          {/* Header */}
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <h3 className="text-sm font-medium text-foreground">Notifications</h3>
            {unreadCount > 0 && (
              <button
                onClick={markAllAsRead}
                disabled={loading}
                className="text-xs text-primary hover:text-primary-hover transition-colors"
              >
                {loading ? 'Marking' : 'Mark all read'}
              </button>
            )}
          </div>

          {/* Notification List */}
          <div className="overflow-y-auto flex-1">
            {recentNotifications.length === 0 ? (
              <div className="py-10 px-6 text-center text-foreground-muted">
                <BellOff size={20} strokeWidth={1.5} className="mx-auto mb-2 text-foreground-muted" />
                <p className="text-sm">No notifications</p>
              </div>
            ) : (
              recentNotifications.map((notification) => {
                const content = (
                  <div className="flex items-start gap-3">
                    {!notification.isRead && (
                      <div className="w-1.5 h-1.5 mt-2 rounded-full bg-primary shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <h4 className="font-medium text-foreground text-sm">
                        {notification.title}
                      </h4>
                      <p className="text-xs text-foreground-secondary mt-1 line-clamp-2">
                        {notification.message}
                      </p>
                      <p className="font-mono text-[11px] text-foreground-muted mt-2">
                        {formatDistanceToNow(new Date(notification.createdAt), {
                          addSuffix: true,
                        })}
                      </p>
                    </div>
                  </div>
                )

                const className = `block px-4 py-3 border-b border-border last:border-b-0 hover:bg-background-hover transition-colors duration-150 cursor-pointer ${
                  !notification.isRead ? 'bg-background-hover/60' : ''
                }`

                return notification.link ? (
                  <Link
                    key={notification.id}
                    href={notification.link}
                    onClick={() => handleNotificationClick(notification)}
                    className={className}
                  >
                    {content}
                  </Link>
                ) : (
                  <div
                    key={notification.id}
                    onClick={() => handleNotificationClick(notification)}
                    className={className}
                  >
                    {content}
                  </div>
                )
              })
            )}
          </div>

          <div className="px-4 py-2.5 border-t border-border">
            <Link
              href="/settings/general#notifications"
              onClick={() => setIsOpen(false)}
              className="text-xs text-foreground-secondary hover:text-foreground transition-colors duration-150 ease-unslop"
            >
              Alert settings
            </Link>
          </div>
        </div>
      )}
    </div>
  )
})
