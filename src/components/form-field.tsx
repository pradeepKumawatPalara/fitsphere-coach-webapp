import { useId, useState, type ComponentProps, type ReactNode } from 'react'
import { Eye, EyeOff } from 'lucide-react'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

type FieldProps = Omit<ComponentProps<typeof Input>, 'id'> & {
  label: string
  error?: string | undefined
  hint?: ReactNode
  /** 'auth' is the larger sign-in screen style from the design; everything else uses the default. */
  variant?: 'default' | 'auth'
  /** Shown on the right of the label, e.g. a "Forgot password?" link. */
  labelAction?: ReactNode
}

const AUTH_LABEL = 'text-[13px] font-extrabold'
const AUTH_INPUT =
  'h-12 rounded-[14px] bg-background px-3.5 text-[15px] font-semibold placeholder:font-medium md:text-[15px]'

/** A labelled input with its error read out by screen readers (WCAG 3.3.1, 3.3.2). */
export function TextField({
  label,
  error,
  hint,
  variant = 'default',
  labelAction,
  className,
  ...props
}: FieldProps) {
  const id = useId()
  const auth = variant === 'auth'
  const describedBy =
    [error ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id} className={cn(auth && AUTH_LABEL)}>
          {label}
        </Label>
        {labelAction}
      </div>
      <Input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cn(auth && AUTH_INPUT, className)}
        {...props}
      />
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-semibold text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/** A password field with a Show / Hide button, so people can check what they typed (WCAG 3.3.8). */
export function PasswordField({
  label,
  error,
  hint,
  variant = 'default',
  labelAction,
  className,
  ...props
}: Omit<FieldProps, 'type'>) {
  const id = useId()
  const [shown, setShown] = useState(false)
  const auth = variant === 'auth'
  const describedBy =
    [error ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id} className={cn(auth && AUTH_LABEL)}>
          {label}
        </Label>
        {labelAction}
      </div>
      <div className="relative">
        <Input
          id={id}
          type={shown ? 'text' : 'password'}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(auth ? `${AUTH_INPUT} pr-[76px]` : 'pr-10', className)}
          {...props}
        />
        <button
          type="button"
          aria-label={shown ? 'Hide password' : 'Show password'}
          aria-pressed={shown}
          onClick={() => setShown((value) => !value)}
          className={cn(
            'absolute flex items-center justify-center text-muted-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
            auth
              ? 'top-1.5 right-1.5 h-9 rounded-[10px] bg-field px-3 text-xs font-extrabold text-foreground'
              : 'inset-y-0 right-0 w-10 rounded-r-lg',
          )}
        >
          {auth ? (
            shown ? (
              'Hide'
            ) : (
              'Show'
            )
          ) : shown ? (
            <EyeOff aria-hidden="true" className="size-4" />
          ) : (
            <Eye aria-hidden="true" className="size-4" />
          )}
        </button>
      </div>
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-semibold text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

type CheckProps = Omit<ComponentProps<'input'>, 'id' | 'type'> & {
  label: ReactNode
  error?: string | undefined
}

export function CheckField({ label, error, ...props }: CheckProps) {
  const id = useId()
  return (
    <div className="space-y-1">
      <div className="flex items-start gap-2">
        <input
          id={id}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="mt-0.5 size-4 accent-primary"
          {...props}
        />
        <Label htmlFor={id} className="leading-snug font-medium">
          {label}
        </Label>
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-sm font-semibold text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}
