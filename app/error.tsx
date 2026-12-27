'use client'

import { useEffect } from 'react'
import { BookOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from '@/components/ui/card'

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    // Log the error to our client-telemetry endpoint
    fetch('/api/logs/client', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        level: 'error',
        message: error.message || 'Unhandled UI Error',
        url: window.location.href,
        stack: error.stack,
        data: {
          digest: error.digest,
          name: error.name,
        },
      }),
    }).catch(() => {}) // Fail silently if logging fails
  }, [error])

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4 py-12">
      <Card className="w-full max-w-md shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
        <CardHeader className="space-y-3 p-6 sm:p-8 pb-4">
          <div className="flex items-center justify-between gap-4">
            <div className="inline-flex items-center gap-2 text-foreground">
              <BookOpen size={18} strokeWidth={1.5} className="text-primary shrink-0" />
              <span className="font-serif text-lg font-medium tracking-[-0.01em] text-foreground">
                Mimirr
              </span>
            </div>
            <span className="inline-flex items-center gap-2 font-mono text-xs text-foreground-muted">
              <span className="h-1.5 w-1.5 rounded-full bg-accent-red shrink-0" aria-hidden="true" />
              <span>View error</span>
            </span>
          </div>
          <h1 className="font-serif text-2xl sm:text-[28px] font-normal leading-tight tracking-[-0.01em] text-foreground">
            This page failed to load
          </h1>
        </CardHeader>

        <CardContent className="space-y-3 px-6 sm:px-8 pb-6">
          <p className="text-sm text-foreground-secondary">
            Mimirr could not render this screen and recorded the failure in the server logs. Reload the view or return to the catalog.
          </p>
          {error.digest && (
            <p className="font-mono text-xs text-foreground-muted tabular-nums">
              Log reference · {error.digest}
            </p>
          )}
        </CardContent>

        <CardFooter className="flex flex-wrap items-center gap-3 px-6 sm:px-8 pb-6 sm:pb-8 pt-0">
          <Button onClick={() => reset()} variant="default">
            Try again
          </Button>
          <Button onClick={() => window.location.href = '/'} variant="outline">
            Return to catalog
          </Button>
        </CardFooter>
      </Card>
    </div>
  )
}
