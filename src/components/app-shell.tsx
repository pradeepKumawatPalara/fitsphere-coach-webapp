import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { Bell, ClipboardList, LayoutDashboard, UserCog, Users, type LucideIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'

type NavItem = { to: '/dashboard' | '/clients' | '/programs' | '/coaches'; label: string; icon: LucideIcon }

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/clients', label: 'Clients', icon: Users },
  { to: '/programs', label: 'Programs', icon: ClipboardList },
  { to: '/coaches', label: 'Coaches', icon: UserCog },
]

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <aside className="border-b border-sidebar-border bg-sidebar text-sidebar-foreground md:w-60 md:shrink-0 md:border-r md:border-b-0">
        <div className="flex items-center justify-between px-4 py-3 md:block md:px-5 md:py-6">
          <p className="text-lg font-extrabold">FitSphere Coach</p>
        </div>
        <nav aria-label="Main" className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:pb-0">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold whitespace-nowrap hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              activeProps={{
                className: 'bg-sidebar-accent text-sidebar-accent-foreground',
                'aria-current': 'page',
              }}
            >
              <Icon aria-hidden="true" className="size-4" />
              {label}
            </Link>
          ))}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-end border-b border-border bg-card px-4 py-2 md:px-8">
          <Button variant="ghost" size="icon" aria-label="Notifications">
            <Bell aria-hidden="true" />
          </Button>
        </header>
        <main id="main" className="flex-1 p-4 md:p-8">
          {children}
        </main>
      </div>
    </div>
  )
}
