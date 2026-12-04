import type { ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Check } from 'lucide-react'

import { cn } from '@/lib/utils'

// The sign-in screen from the design ("00 · Sign in"): a dark brand panel on the left and the
// form card on the right. Every screen before the dashboard (log in, sign up, reset, confirm
// email) uses this frame so they all look the same.

const POINTS = [
  'Head coaches set up the gym and invite their coaches.',
  'Coaches join with the invite and see only their own clients.',
  'You pay per client, not per coach.',
]

function Ring({ percent, label, className }: { percent: number; label: string; className: string }) {
  // r=23 -> circumference 144.5; the dash length is the share of the ring that is filled.
  const dash = Math.round((percent / 100) * 144.5)
  return (
    <div className="flex flex-col items-center gap-3 text-xs font-bold leading-none text-brand-panel-muted">
      <span className="relative block size-16 flex-none">
        <svg width="64" height="64" viewBox="0 0 58 58" aria-hidden="true" className="block">
          <circle cx="29" cy="29" r="23" fill="none" strokeWidth="7" className="stroke-brand-panel-line" />
          <circle
            cx="29"
            cy="29"
            r="23"
            fill="none"
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={`${dash} 145`}
            transform="rotate(-90 29 29)"
            className={className}
          />
        </svg>
        <b className="absolute inset-0 flex items-center justify-center text-[13px] text-white">{percent}%</b>
      </span>
      {label}
    </div>
  )
}

/** A made-up gym snapshot that shows what the app is for. It is decoration, so screen readers skip it. */
function ProductPreview() {
  return (
    <div
      aria-hidden="true"
      className="relative z-10 flex max-w-[520px] flex-col gap-3 rounded-[22px] border border-brand-panel-line bg-brand-panel-soft p-[18px] max-md:hidden"
    >
      <div className="flex justify-between gap-2.5 text-xs font-extrabold text-brand-panel-foreground">
        <span>Iron Gym · this week</span>
        <span className="text-brand-panel-accent">3 coaches · 18 clients</span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Ring percent={71} label="Training" className="stroke-pink-600" />
        <Ring percent={63} label="Nutrition" className="stroke-cyan-500" />
        <Ring percent={67} label="Touchpoints" className="stroke-chart-3" />
      </div>
      <div className="flex items-center gap-3 rounded-[14px] bg-brand-panel-row px-3 py-2">
        <span className="flex size-[34px] flex-none items-center justify-center rounded-full bg-pink-100 text-xs font-extrabold text-pink-800">
          AK
        </span>
        <span className="text-[13px] font-bold text-brand-panel-foreground">
          Aisha Khan
          <em className="block text-xs font-semibold text-brand-panel-muted not-italic">
            Training overdue · 24 Nov
          </em>
        </span>
        <span className="ml-auto inline-flex h-6 items-center rounded-full bg-brand-panel-bad-soft px-2.5 text-xs font-extrabold text-brand-panel-bad">
          Overdue
        </span>
      </div>
      <div className="flex items-center gap-3 rounded-[14px] bg-brand-panel-row px-3 py-2">
        <span className="flex size-[34px] flex-none items-center justify-center rounded-full bg-blue-100 text-xs font-extrabold text-blue-700">
          SA
        </span>
        <span className="text-[13px] font-bold text-brand-panel-foreground">
          Sana Ali
          <em className="block text-xs font-semibold text-brand-panel-muted not-italic">Workout due today</em>
        </span>
        <span className="ml-auto inline-flex h-6 items-center rounded-full bg-brand-panel-accent-soft px-2.5 text-xs font-extrabold text-brand-panel-accent">
          Today
        </span>
      </div>
    </div>
  )
}

function BrandPanel() {
  return (
    <section
      aria-label="About FitSphere Coach"
      className="relative flex basis-[420px] grow flex-col justify-between gap-7 overflow-hidden bg-brand-panel px-14 py-12 text-brand-panel-foreground max-md:basis-full max-md:px-6 max-md:py-8"
    >
      <div className="flex items-center gap-2 text-2xl font-extrabold tracking-tight">
        FitSphere
        <span className="rounded-[7px] bg-primary px-2 py-1 text-[11px] font-extrabold tracking-[1.4px] text-primary-foreground">
          COACH
        </span>
      </div>
      <div className="flex flex-col gap-4">
        <h2 className="max-w-[460px] text-[40px] leading-[46px] font-extrabold tracking-[-1.2px] max-md:text-3xl max-md:leading-9">
          Run your gym&apos;s coaching from one place.
        </h2>
        <p className="max-w-[440px] text-[15px] leading-[23px] text-brand-panel-muted">
          Plan workouts, track every client&apos;s training and nutrition, and see which coach needs a hand,
          all in one calendar.
        </p>
      </div>
      <ul className="m-0 flex list-none flex-col gap-3.5 p-0">
        {POINTS.map((point) => (
          <li
            key={point}
            className="flex items-start gap-3 text-sm leading-[21px] font-semibold text-brand-panel-foreground"
          >
            <span className="flex size-[26px] flex-none items-center justify-center rounded-[9px] bg-brand-panel-accent-soft text-brand-panel-accent">
              <Check aria-hidden="true" className="size-3.5" strokeWidth={3} />
            </span>
            {point}
          </li>
        ))}
      </ul>
      <ProductPreview />
      <span
        aria-hidden="true"
        className="absolute -right-[120px] -bottom-[120px] size-[360px] rounded-full border-[44px] border-primary opacity-[0.16]"
      />
    </section>
  )
}

type Tab = 'signin' | 'signup'

/** The "Sign in | Create account" switch at the top of the card. */
function Tabs({ active }: { active: Tab }) {
  const navigate = useNavigate()
  const tab = (value: Tab, label: string, to: '/login' | '/signup') => (
    <button
      type="button"
      role="tab"
      id={`auth-tab-${value}`}
      aria-selected={active === value}
      aria-controls="auth-panel"
      onClick={() => void navigate({ to })}
      className={cn(
        'h-10 rounded-[10px] text-sm font-extrabold text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
        active === value && 'bg-card text-foreground shadow-sm',
      )}
    >
      {label}
    </button>
  )
  return (
    <div
      role="tablist"
      aria-label="Sign in or create an account"
      className="grid grid-cols-2 gap-1 rounded-[14px] bg-field p-1"
    >
      {tab('signin', 'Sign in', '/login')}
      {tab('signup', 'Create account', '/signup')}
    </div>
  )
}

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
  tab,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
  /** Set on the log-in, forgot and sign-up screens to show the Sign in | Create account switch. */
  tab?: Tab
}) {
  return (
    <div className="flex min-h-screen flex-wrap bg-background text-foreground">
      <BrandPanel />
      <main className="flex basis-[520px] grow flex-col items-center justify-center gap-[18px] px-6 py-10">
        <div className="flex w-[500px] max-w-full flex-col gap-[18px] rounded-3xl border border-border bg-card p-8 shadow-[0_10px_30px_rgba(0,0,0,0.06)] max-md:p-6">
          {tab ? <Tabs active={tab} /> : null}
          <div
            id="auth-panel"
            role={tab ? 'tabpanel' : undefined}
            aria-labelledby={tab ? `auth-tab-${tab}` : undefined}
            className="flex flex-col gap-[18px]"
          >
            <div className="space-y-1">
              <h1 className="text-[28px] font-extrabold tracking-[-0.6px]">{title}</h1>
              {subtitle ? <p className="text-sm leading-5 text-muted-foreground">{subtitle}</p> : null}
            </div>
            {children}
            {footer ? (
              <div className="text-center text-sm leading-5 text-muted-foreground">{footer}</div>
            ) : null}
          </div>
        </div>
        <div className="flex w-[500px] max-w-full flex-wrap justify-between gap-2 text-xs font-semibold text-muted-foreground">
          <span>Clients sign in on the FitSphere app. This page is for coaches.</span>
          <span>
            <a href="#" className="underline">
              Help
            </a>{' '}
            ·{' '}
            <a href="#" className="underline">
              Privacy
            </a>{' '}
            ·{' '}
            <a href="#" className="underline">
              Terms
            </a>
          </span>
        </div>
      </main>
    </div>
  )
}

export function FormError({ children }: { children?: ReactNode }) {
  if (!children) return null
  return (
    <p
      role="alert"
      className="rounded-xl border border-destructive/40 p-3 text-sm font-semibold text-destructive"
    >
      {children}
    </p>
  )
}

export function FormNotice({ children }: { children?: ReactNode }) {
  if (!children) return null
  return (
    <p role="status" className="rounded-xl bg-success-soft p-3 text-sm font-semibold text-success">
      {children}
    </p>
  )
}
