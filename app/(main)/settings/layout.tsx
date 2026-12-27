'use client'
import { logToClient } from "@/lib/utils/client-logger"

import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

interface Tab {
  name: string
  path: string
  adminOnly?: boolean
}

const tabs: Tab[] = [
  { name: 'General', path: '/settings/general' },
  { name: 'Notifications', path: '/settings/notifications', adminOnly: true },
  { name: 'Bookshelf (eBooks)', path: '/settings/bookshelf', adminOnly: true },
  { name: 'Bookshelf (Audiobooks)', path: '/settings/bookshelf-audiobooks', adminOnly: true },
  { name: 'BookLore', path: '/settings/booklore', adminOnly: true },
  { name: 'Audiobookshelf', path: '/settings/audiobookshelf', adminOnly: true },
  { name: 'Kindle', path: '/settings/kindle', adminOnly: true },
  { name: 'Users', path: '/settings/users', adminOnly: true },
  { name: 'Logs', path: '/settings/logs', adminOnly: true },
]

export default function SettingsLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const router = useRouter()
  const [userRole, setUserRole] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function fetchUserRole() {
      try {
        const response = await fetch('/api/auth/session')
        const data = await response.json()
        setUserRole(data.user?.role || 'user')
      } catch (error) {
        logToClient('error', 'Failed to fetch user role:', { error: error instanceof Error ? error.message : error })
        setUserRole('user')
      } finally {
        setLoading(false)
      }
    }

    fetchUserRole()
  }, [])

  // Redirect /settings to /settings/general
  useEffect(() => {
    if (pathname === '/settings') {
      router.push('/settings/general')
    }
  }, [pathname, router])

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <p className="text-sm text-foreground-muted">Loading settings</p>
      </div>
    )
  }

  // Filter tabs based on user role
  const visibleTabs = tabs.filter(
    (tab) => !tab.adminOnly || userRole === 'admin'
  )

  return (
    <div className="max-w-6xl mx-auto space-y-4 md:space-y-8">
      <div className="space-y-1.5">
        <h1 className="font-serif text-3xl md:text-4xl font-normal tracking-[-0.02em] text-foreground">
          Settings
        </h1>
        <p className="text-sm md:text-base text-foreground-secondary">
          {userRole === 'admin'
            ? 'Manage your account, library servers, and delivery rules'
            : 'Manage your account, Kindle delivery, and alert preferences'}
        </p>
      </div>

      {/* Tab Navigation */}
      <div className="border-b border-border overflow-x-auto overflow-y-hidden">
        <nav aria-label="Settings sections" className="-mb-px flex gap-5 md:gap-7">
          {visibleTabs.map((tab) => {
            const isActive = pathname === tab.path
            return (
              <button
                key={tab.path}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => router.push(tab.path)}
                className={`
                  py-3 px-1 md:py-3.5 md:px-1 border-b-2 font-medium text-sm transition-colors duration-150 ease-unslop whitespace-nowrap focus-visible:outline-none focus-visible:text-foreground
                  ${
                    isActive
                      ? 'border-primary text-primary'
                      : 'border-transparent text-foreground-muted hover:text-foreground hover:border-border-light'
                  }
                `}
              >
                {tab.name}
              </button>
            )
          })}
        </nav>
      </div>

      {/* Tab Content */}
      <div>{children}</div>
    </div>
  )
}
