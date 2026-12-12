import { cn } from '@/lib/utils/cn'

interface RequestStatusBadgeProps {
  status: string
}

const statusConfig: Record<
  string,
  { label: string; dotClass: string; surfaceClass: string }
> = {
  pending: {
    label: 'Pending',
    dotClass: 'bg-accent-yellow',
    surfaceClass: 'border-border bg-background-deep text-foreground',
  },
  approved: {
    label: 'Approved',
    dotClass: 'bg-accent-blue',
    surfaceClass: 'border-border bg-background-deep text-foreground',
  },
  declined: {
    label: 'Declined',
    dotClass: 'bg-accent-red',
    surfaceClass: 'border-border bg-background-deep text-foreground-secondary',
  },
  available: {
    label: 'Available',
    dotClass: 'bg-accent-green',
    surfaceClass: 'border-border bg-background-deep text-foreground',
  },
  Available: {
    label: 'Available',
    dotClass: 'bg-accent-green',
    surfaceClass: 'border-border bg-background-deep text-foreground',
  },
  processing: {
    label: 'Processing',
    dotClass: 'bg-accent-blue',
    surfaceClass: 'border-border bg-background-deep text-foreground',
  },
  Processing: {
    label: 'Processing',
    dotClass: 'bg-accent-blue',
    surfaceClass: 'border-border bg-background-deep text-foreground',
  },
  unreleased: {
    label: 'Unreleased',
    dotClass: 'bg-primary',
    surfaceClass: 'border-border bg-background-deep text-foreground',
  },
  Unreleased: {
    label: 'Unreleased',
    dotClass: 'bg-primary',
    surfaceClass: 'border-border bg-background-deep text-foreground',
  },
  unowned: {
    label: 'Unowned',
    dotClass: 'bg-foreground-muted',
    surfaceClass: 'border-border bg-background-deep text-foreground-secondary',
  },
  requested: {
    label: 'Requested',
    dotClass: 'bg-accent-yellow',
    surfaceClass: 'border-border bg-background-deep text-foreground',
  },
  error: {
    label: 'Error',
    dotClass: 'bg-accent-red',
    surfaceClass: 'border-accent-red/30 bg-accent-red/10 text-accent-red',
  },
}

export function RequestStatusBadge({ status }: RequestStatusBadgeProps) {
  const config = statusConfig[status] || {
    label: status ? status.charAt(0).toUpperCase() + status.slice(1) : 'Unknown',
    dotClass: 'bg-foreground-muted',
    surfaceClass: 'border-border bg-background-deep text-foreground-secondary',
  }

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11px] leading-none',
        config.surfaceClass
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', config.dotClass)} />
      {config.label}
    </span>
  )
}
