'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter, usePathname } from 'next/navigation'
import {
  BookMarked,
  BookOpen,
  Compass,
  Inbox,
  LogOut,
  Menu,
  Search,
  Settings,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NotificationBell } from '@/components/layout/notification-bell'
import { getCurrentSubscription, setAppBadgeCount } from '@/lib/client/push'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'

interface HeaderProps {
  user?: {
    username: string
    role: string
  }
}

export function Header({ user }: HeaderProps) {
  const router = useRouter()
  const pathname = usePathname()
  const [searchQuery, setSearchQuery] = useState('')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false)

  const handleLogout = async () => {
    // Drop this browser's push subscription so the next person on a shared device gets no private alerts
    let pushEndpoint: string | undefined
    try {
      const subscription = await getCurrentSubscription()
      if (subscription) {
        pushEndpoint = subscription.endpoint
        await subscription.unsubscribe()
      }
    } catch {
      // Push unsupported or already removed
    }
    setAppBadgeCount(0)

    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(pushEndpoint ? { pushEndpoint } : {}),
    })
    router.push('/login')
  }

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    if (searchQuery.trim()) {
      router.push(`/discover?q=${encodeURIComponent(searchQuery.trim())}`)
      setSearchQuery('')
      setMobileSearchOpen(false)
    }
  }

  const showSearchBar = pathname !== '/discover'

  const navItems = [
    { href: '/discover', label: 'Discover', icon: Compass, active: pathname === '/discover' },
    { href: '/requests', label: 'My requests', icon: BookMarked, active: pathname === '/requests' },
    ...(user?.role === 'admin'
      ? [{ href: '/requests/all', label: 'All requests', icon: Inbox, active: pathname === '/requests/all' }]
      : []),
    {
      href: '/settings',
      label: 'Settings',
      icon: Settings,
      active: pathname.startsWith('/settings'),
    },
  ]

  return (
    <header className="sticky top-0 z-50 border-b border-border bg-background-deep/95 backdrop-blur-sm">
      <div className="w-full max-w-[1440px] mx-auto px-6 md:px-8 h-14 flex items-center justify-between gap-6">
        <div className="flex items-center gap-6">
          <Link
            href="/discover"
            className="inline-flex items-center gap-2 text-foreground hover:opacity-90 transition-opacity duration-150 ease-unslop"
          >
            <BookOpen size={18} strokeWidth={1.5} className="text-primary shrink-0" />
            <span className="font-serif text-lg font-medium tracking-[-0.01em] text-foreground">
              Mimirr
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-1">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`h-8 px-3 rounded-md inline-flex items-center text-sm transition-colors duration-150 ease-unslop ${
                  item.active
                    ? 'bg-background-hover text-foreground font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                    : 'text-foreground-secondary hover:text-foreground hover:bg-background-hover/50'
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>

        {user && (
          <div className="flex items-center gap-2 sm:gap-3">
            {showSearchBar && (
              <form onSubmit={handleSearch} className="hidden lg:flex items-center">
                <div className="relative">
                  <Search
                    size={16}
                    strokeWidth={1.5}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-foreground-muted"
                  />
                  <input
                    type="text"
                    placeholder="Search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    aria-label="Search books"
                    className="h-9 w-52 xl:w-64 pl-9 pr-3 rounded-lg border border-border bg-background-card text-sm text-foreground placeholder:text-foreground-muted hover:border-border-light focus:outline-none focus:border-primary transition-colors duration-150 ease-unslop"
                  />
                </div>
              </form>
            )}

            {showSearchBar && !mobileSearchOpen && (
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden"
                onClick={() => setMobileSearchOpen(true)}
                aria-label="Open search"
              >
                <Search size={18} strokeWidth={1.5} />
              </Button>
            )}

            <NotificationBell />

            <div className="hidden sm:inline-flex items-center gap-2 pl-1 text-sm text-foreground-secondary">
              <span>{user.username}</span>
              {user.role === 'admin' && (
                <span className="font-mono text-[11px] text-foreground-muted px-1.5 py-0.5 rounded bg-background-hover border border-border leading-none">
                  Admin
                </span>
              )}
            </div>

            <Button
              variant="ghost"
              size="sm"
              onClick={handleLogout}
              className="hidden sm:inline-flex"
            >
              Log out
            </Button>

            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
            >
              <Menu size={18} strokeWidth={1.5} />
            </Button>
          </div>
        )}
      </div>

      {showSearchBar && mobileSearchOpen && (
        <div className="lg:hidden border-t border-border bg-background-card">
          <div className="w-full max-w-[1440px] mx-auto px-6 py-3">
            <form onSubmit={handleSearch} className="flex items-center gap-2">
              <Input
                type="text"
                placeholder="Search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="flex-1 h-9"
                autoFocus
              />
              <Button type="submit" size="sm" disabled={!searchQuery.trim()}>
                Search
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setMobileSearchOpen(false)}
                aria-label="Close search"
              >
                <X size={18} strokeWidth={1.5} />
              </Button>
            </form>
          </div>
        </div>
      )}

      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent side="left">
          <SheetHeader>
            <SheetTitle>Navigation</SheetTitle>
          </SheetHeader>
          <nav className="flex flex-col gap-1 mt-6">
            {navItems.map((item) => {
              const Icon = item.icon
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`h-9 px-3 rounded-lg flex items-center gap-2 text-sm transition-colors duration-150 ease-unslop ${
                    item.active
                      ? 'bg-background-hover text-foreground font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                      : 'text-foreground-secondary hover:text-foreground hover:bg-background-hover/50'
                  }`}
                >
                  <Icon size={16} strokeWidth={1.5} className="w-4 shrink-0 text-foreground-muted" />
                  <span>{item.label}</span>
                </Link>
              )
            })}

            <div className="border-t border-border my-3" />

            {user && (
              <div className="px-3 pb-2 flex items-center justify-between text-xs text-foreground-muted font-mono">
                <span>{user.username}</span>
                {user.role === 'admin' && <span>Admin</span>}
              </div>
            )}

            <button
              onClick={() => {
                setMobileMenuOpen(false)
                handleLogout()
              }}
              className="h-9 px-3 rounded-lg flex items-center gap-2 text-sm text-foreground-secondary hover:text-accent-red hover:bg-background-hover transition-colors duration-150 ease-unslop text-left"
            >
              <LogOut size={16} strokeWidth={1.5} className="w-4 shrink-0" />
              <span>Log out</span>
            </button>
          </nav>
        </SheetContent>
      </Sheet>
    </header>
  )
}
