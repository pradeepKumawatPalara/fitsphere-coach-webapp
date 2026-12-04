import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { Bell, ChevronDown, ClipboardList, ClipboardPlus, Dumbbell, LayoutDashboard, List, LogOut, Menu, MessageCircle, Settings as SettingsIcon, UserRoundCheck, Users, type LucideIcon } from 'lucide-react'

import { NotificationsPanel } from '@/components/notifications-panel'
import { UserAvatar } from '@/components/user-avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useSettings, useSummary } from '@/features/app/queries'
import { useAuth } from '@/features/auth/auth-context'
import { useMe } from '@/features/auth/use-me'
import { useTheme } from '@/features/theme/theme'
import type { Summary, TeamRole } from '@/lib/api'
import { initials } from '@/lib/initials'
import { cn } from '@/lib/utils'

type Path = '/dashboard' | '/clients' | '/programs' | '/coaches' | '/library/exercises' | '/library/warmups' | '/library/conditioning' | '/settings'

type NavItem = {
  to: Path
  label: string
  icon: LucideIcon
  /** Roles that see this item. Missing means everyone. The API checks the same rule. */
  roles?: TeamRole[]
  count?: (summary: Summary) => number | null
}

const MAIN: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, count: (s) => (s.needsAttention > 0 ? s.needsAttention : null) },
  { to: '/clients', label: 'Clients', icon: Users, count: (s) => s.clients },
  { to: '/coaches', label: 'Coaches', icon: UserRoundCheck, roles: ['head_coach'], count: (s) => s.coaches },
  { to: '/programs', label: 'Programs', icon: Dumbbell, count: (s) => s.programs },
]

// Icons as design "01 · Dashboard … | 2" (Main2): a list for Exercises and Warm-ups, a dumbbell for Conditioning.
const LIBRARY: NavItem[] = [
  { to: '/library/exercises', label: 'Exercises', icon: List },
  { to: '/library/warmups', label: 'Warm-ups and cool-downs', icon: List },
  { to: '/library/conditioning', label: 'Conditioning', icon: Dumbbell },
]

// The aria-current variants win over the base colours whatever the order of the generated CSS: without them the
// active item showed light grey text on orange (contrast 1.96, WCAG 1.4.3).
const linkClass =
  'group flex h-11 [@media(max-height:75rem)]:h-9 items-center gap-3 rounded-[0.875rem] px-3 text-sm font-bold text-sidebar-muted hover:bg-white/10 aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground aria-[current=page]:hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none'
const activeLinkClass = 'bg-sidebar-accent text-sidebar-accent-foreground hover:bg-sidebar-accent'

function NavLink({ item, summary, onNavigate, small }: { item: NavItem; summary: Summary | undefined; onNavigate?: () => void; small?: boolean }) {
  const Icon = item.icon
  const count = summary && item.count ? item.count(summary) : null
  return (
    <Link
      to={item.to}
      onClick={onNavigate}
      className={cn(linkClass, small && 'h-[2.375rem] [@media(max-height:75rem)]:h-8 text-[0.8125rem] font-semibold')}
      activeProps={{ className: activeLinkClass, 'aria-current': 'page' }}
    >
      <Icon aria-hidden="true" className={small ? 'size-4 shrink-0' : 'size-[1.1875rem] shrink-0'} />
      <span className="flex-1">{item.label}</span>
      {count !== null ? (
        <>
          <span aria-hidden="true" className="flex h-[1.375rem] min-w-[1.375rem] items-center justify-center rounded-full bg-white/12 px-1.5 text-[0.6875rem] font-extrabold group-aria-[current=page]:bg-sidebar-accent-foreground group-aria-[current=page]:text-brand-panel-accent">
            {count}
          </span>
          <span className="sr-only"> ({count})</span>
        </>
      ) : null}
    </Link>
  )
}

/**
 * A menu item the design shows but the MVP does not have yet (chat, check-in forms; CW-D-19). It is visible, greyed
 * and does nothing; it says "coming soon" on hover and focus (Dashboard owner, 3 Dec 2026). aria-disabled, not
 * disabled, so keyboard users can reach it and hear why.
 */
function SoonNavItem({ label, icon: Icon, small }: { label: string; icon: LucideIcon; small?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-disabled="true"
          onClick={(e) => e.preventDefault()}
          className={cn(linkClass, 'cursor-default opacity-60 hover:bg-transparent', small && 'h-[2.375rem] text-[0.8125rem] font-semibold')}
        >
          <Icon aria-hidden="true" className={small ? 'size-4 shrink-0' : 'size-[1.1875rem] shrink-0'} />
          <span className="flex-1 text-left">{label}</span>
          <span aria-hidden="true" className="rounded-md bg-white/10 px-1.5 py-0.5 text-[0.625rem] font-extrabold tracking-wide">SOON</span>
          <span className="sr-only">, coming soon</span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">{label} is coming soon</TooltipContent>
    </Tooltip>
  )
}

function SidebarContent({ onNavigate, onOpenNotifications }: { onNavigate?: () => void; onOpenNotifications: () => void }) {
  const { signOut } = useAuth()
  const navigate = useNavigate()
  // inside a client's page the sidebar gets an ACTIONS group (board "02a · Client calendar | 2"): Add plan (D08.1).
  // It opens the client's plans (board 02e) when they have any, else the Add plan form (Dashboard owner, 3 Dec 2026).
  const clientId = useParams({ strict: false }).clientId
  const { data: me } = useMe()
  const summary = useSummary()
  const settings = useSettings()
  const role = me?.team?.role
  const teamName = me?.team?.name ?? ''
  const personName = settings.data?.displayName ?? me?.user.email ?? ''
  const unread = summary.data?.unreadNotifications ?? 0

  async function logOut() {
    await signOut()
    await navigate({ to: '/login' })
  }

  return (
    <div className="flex h-full flex-col gap-4 p-3 [@media(max-height:75rem)]:gap-2.5">
      <div className="flex items-center gap-2 px-2 pt-2 text-[1.3125rem] font-extrabold tracking-tight text-white">
        FitSphere
        <span className="rounded-[0.4375rem] bg-sidebar-accent px-[0.4375rem] py-1 text-[0.625rem] font-extrabold tracking-[1.4px] text-sidebar-accent-foreground">COACH</span>
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex w-full items-center gap-2.5 rounded-2xl border border-white/14 bg-white/5 p-2.5 text-left text-white focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-sidebar-accent text-[0.8125rem] font-extrabold text-sidebar-accent-foreground">
              {initials(teamName)}
            </span>
            <span className="min-w-0 flex-1 leading-[17px]">
              <span className="block truncate text-sm font-extrabold">{teamName}</span>
              <span className="block text-xs font-semibold text-sidebar-muted">{role === 'head_coach' ? "You're the head coach" : "You're a coach"}</span>
              <span className="sr-only">. Switch team</span>
            </span>
            <ChevronDown aria-hidden="true" className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuLabel>Your teams</DropdownMenuLabel>
          <DropdownMenuItem disabled>{teamName}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled>Join or create another team (coming soon)</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <nav aria-label="Main" className="flex flex-col gap-1">
        {MAIN.filter((item) => !item.roles || (role && item.roles.includes(role))).map((item) => (
          <NavLink key={item.to} item={item} summary={summary.data} onNavigate={onNavigate} />
        ))}
      </nav>

      {clientId ? (
        <nav aria-label="Actions" className="flex flex-col gap-1">
          <p className="mx-3 mt-1.5 text-[0.625rem] font-extrabold tracking-[1.4px] text-sidebar-subtle">ACTIONS</p>
          <Link
            to="/clients/$clientId/calendar"
            params={{ clientId }}
            search={{ plan: 'plans' }}
            onClick={onNavigate}
            className={cn(linkClass, 'h-[2.375rem] [@media(max-height:75rem)]:h-8 text-[0.8125rem] font-semibold')}
          >
            <ClipboardPlus aria-hidden="true" className="size-4 shrink-0" />
            <span className="flex-1">Add plan</span>
          </Link>
        </nav>
      ) : null}

      <nav aria-label="Library" className="flex flex-col gap-1">
        <p className="mx-3 mt-1.5 text-[0.625rem] font-extrabold tracking-[1.4px] text-sidebar-subtle">LIBRARY</p>
        {LIBRARY.map((item) => (
          <NavLink key={item.to} item={item} summary={undefined} onNavigate={onNavigate} small />
        ))}
        <SoonNavItem label="Check-in and intake forms" icon={ClipboardList} small />
      </nav>

      <div className="mt-auto flex flex-col gap-1 border-t border-white/12 pt-3">
        <button type="button" onClick={onOpenNotifications} className={linkClass}>
          <Bell aria-hidden="true" className="size-[1.1875rem] shrink-0" />
          <span className="flex-1 text-left">Notifications</span>
          {unread > 0 ? (
            <>
              <span aria-hidden="true" className="flex h-[1.375rem] min-w-[1.375rem] items-center justify-center rounded-full bg-sidebar-accent px-1.5 text-[0.6875rem] font-extrabold text-sidebar-accent-foreground">
                {unread}
              </span>
              <span className="sr-only"> ({unread} unread)</span>
            </>
          ) : null}
        </button>
        <SoonNavItem label="Messages" icon={MessageCircle} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex h-[3.25rem] [@media(max-height:75rem)]:h-11 w-full items-center gap-3 rounded-[0.875rem] px-3 text-left hover:bg-white/10 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <UserAvatar name={personName} photoUrl={settings.data?.photoUrl} className="size-8" tone="orange" />
              <span className="min-w-0 flex-1 leading-4">
                <span className="block truncate text-[0.8125rem] font-extrabold text-white">{personName}</span>
                <span className="block text-[0.6875rem] text-sidebar-muted">Settings</span>
                <span className="sr-only">. Account menu</span>
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuItem asChild>
              <Link to="/settings" onClick={onNavigate}>
                <SettingsIcon aria-hidden="true" />
                Settings
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void logOut()}>
              <LogOut aria-hidden="true" />
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}

/** Brings the person's saved theme into this browser once their settings load. */
function ThemeSync() {
  const { data } = useSettings()
  const { setTheme } = useTheme()
  const saved = data?.theme
  useEffect(() => {
    if (saved) setTheme(saved)
  }, [saved, setTheme])
  return null
}

export function AppShell({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)

  return (
    <div className="flex min-h-screen">
      <ThemeSync />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
      >
        Skip to content
      </a>

      <aside aria-label="Sidebar" className="hidden w-[14.75rem] shrink-0 bg-sidebar text-sidebar-foreground md:block">
        {/* The sidebar is as tall as the window and never shows a scrollbar: on a short window the spacing tightens (same design), and if it still does not fit the wheel can reach the rest. */}
        <div className="sticky top-0 h-screen overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <SidebarContent onOpenNotifications={() => setNotificationsOpen(true)} />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-border bg-card px-3 py-2 md:hidden">
          <Button variant="ghost" size="icon" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
            <Menu aria-hidden="true" />
          </Button>
          <span className="text-base font-extrabold">FitSphere</span>
          <Badge>COACH</Badge>
        </header>
        <main id="main" className="flex-1 p-4 md:p-8">
          {children}
        </main>
      </div>

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="w-72 bg-sidebar p-0 text-sidebar-foreground">
          <SheetHeader className="sr-only">
            <SheetTitle>Menu</SheetTitle>
            <SheetDescription>Move around the app.</SheetDescription>
          </SheetHeader>
          <SidebarContent
            onNavigate={() => setMenuOpen(false)}
            onOpenNotifications={() => {
              setMenuOpen(false)
              setNotificationsOpen(true)
            }}
          />
        </SheetContent>
      </Sheet>

      <NotificationsPanel open={notificationsOpen} onOpenChange={setNotificationsOpen} />
    </div>
  )
}
