'use client'
import { logToClient } from "@/lib/utils/client-logger"

import { useEffect, useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { BookOpen } from 'lucide-react'

export function SetupChecker() {
  const router = useRouter()
  const pathname = usePathname()
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    // Don't check if already on setup page or API routes
    if (pathname.startsWith('/setup') || pathname.startsWith('/api')) {
      setChecking(false)
      return
    }

    async function checkSetup() {
      try {
        const response = await fetch('/api/setup')

        // If API fails, assume setup is needed (fail-safe)
        if (!response.ok) {
          logToClient('error', 'Setup API failed, redirecting to setup')
          router.push('/setup')
          return
        }

        const data = await response.json()

        if (data.needsSetup) {
          router.push('/setup')
        }
      } catch (error) {
        logToClient('error', 'Failed to check setup status:', { error: error instanceof Error ? error.message : error })
        // On error, redirect to setup as fail-safe
        router.push('/setup')
      } finally {
        setChecking(false)
      }
    }

    checkSetup()
  }, [pathname, router])

  // Quiet Warm Literary cover screen while verifying first-run status
  if (checking) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-background px-4"
      >
        <div className="inline-flex items-center gap-2 text-foreground">
          <BookOpen size={18} strokeWidth={1.5} className="text-primary shrink-0" />
          <span className="font-serif text-lg font-medium tracking-[-0.01em] text-foreground">
            Mimirr
          </span>
        </div>
        <p className="font-mono text-xs text-foreground-muted">
          Opening catalog
        </p>
      </div>
    )
  }

  return null
}
