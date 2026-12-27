import * as React from 'react'
import { cn } from '@/lib/utils/cn'

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, label, error, ...props }, ref) => {
    return (
      <div className="w-full">
        {label && (
          <label
            htmlFor={props.id}
            className="block text-sm font-medium text-foreground mb-2"
          >
            {label}
          </label>
        )}
        <input
          type={type}
          suppressHydrationWarning
          className={cn(
            'flex h-10 w-full rounded-lg border border-border bg-background-deep px-3 py-2 text-sm text-foreground',
            'placeholder:text-foreground-muted',
            'hover:border-border-light focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/60',
            'transition-[border-color,box-shadow] duration-150 ease-unslop',
            'disabled:cursor-not-allowed disabled:opacity-50',
            error && 'border-accent-red focus:border-accent-red focus:ring-accent-red/60',
            className
          )}
          ref={ref}
          {...props}
        />
        {error && <p className="mt-2 text-xs text-accent-red">{error}</p>}
      </div>
    )
  }
)
Input.displayName = 'Input'

export { Input }
