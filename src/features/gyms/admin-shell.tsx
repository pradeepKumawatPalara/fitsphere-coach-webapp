import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { Building2, LogOut, Menu, Monitor, Moon, Pencil, Sun } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { z } from 'zod'

import { UserAvatar } from '@/components/user-avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useSettings, useUpdateSettings } from '@/features/app/queries'
import { useAuth } from '@/features/auth/auth-context'
import { useMe } from '@/features/auth/use-me'
import { useTheme, type Theme } from '@/features/theme/theme'
import { DEFAULT_GYM_FILTERS, useAdminGyms } from './gym-queries'

// The FitSphere admin's frame (board "06 · Admin · Gyms", CW-ADR-052): the same sidebar look as the coach app,
// with one item, Gyms, and a profile menu (name, theme, log out). No clients, programs or library here.

const linkClass =
  'group flex h-11 items-center gap-3 rounded-[0.875rem] px-3 text-sm font-bold text-sidebar-muted hover:bg-white/10 aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground aria-[current=page]:hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none'

const nameSchema = z.object({ displayName: z.string().trim().min(1, 'Enter your name.').max(80, 'Use at most 80 characters.') })
type NameValues = z.infer<typeof nameSchema>

function EditNameDialog({ open, onOpenChange, current }: { open: boolean; onOpenChange: (open: boolean) => void; current: string }) {
  const update = useUpdateSettings()
  const form = useForm<NameValues>({ resolver: zodResolver(nameSchema), defaultValues: { displayName: current } })
  useEffect(() => {
    if (open) form.reset({ displayName: current })
  }, [open, current, form])
  const error = form.formState.errors.displayName?.message

  async function save(values: NameValues) {
    try {
      await update.mutateAsync({ displayName: values.displayName.trim() })
      toast.success('Name saved')
      onOpenChange(false)
    } catch {
      toast.error('We could not save your name. Try again.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Your name</DialogTitle>
          <DialogDescription>Shown in the sidebar and in the gyms' audit records.</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={(e) => void form.handleSubmit(save)(e)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="admin-display-name">Name</Label>
            <Input id="admin-display-name" autoComplete="name" aria-invalid={error ? true : undefined} aria-describedby={error ? 'admin-display-name-error' : undefined} {...form.register('displayName')} />
            {error ? (
              <p id="admin-display-name-error" className="text-sm text-danger-text">
                {error}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function AdminSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const { data: me } = useMe()
  const settings = useSettings()
  const update = useUpdateSettings()
  const { theme, setTheme } = useTheme()
  const gyms = useAdminGyms(DEFAULT_GYM_FILTERS, 1)
  const [editing, setEditing] = useState(false)
  const personName = settings.data?.displayName ?? me?.user.email ?? ''
  const count = gyms.data?.counts.all

  async function logOut() {
    await signOut()
    await navigate({ to: '/login' })
  }

  function chooseTheme(value: string) {
    if (value !== 'system' && value !== 'light' && value !== 'dark') return
    const next: Theme = value
    setTheme(next)
    update.mutate({ theme: next })
  }

  return (
    <div className="flex h-full flex-col gap-4 p-3">
      <div className="flex items-center gap-2 px-2 pt-2 text-[1.3125rem] font-extrabold tracking-tight text-white">
        FitSphere
        <span className="rounded-[0.4375rem] bg-sidebar-accent px-[0.4375rem] py-1 text-[0.625rem] font-extrabold tracking-[1.4px] text-sidebar-accent-foreground">ADMIN</span>
      </div>

      <div className="flex items-center gap-2.5 rounded-2xl border border-white/14 bg-white/5 p-2.5 text-white">
        <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-sidebar-accent text-[0.8125rem] font-extrabold text-sidebar-accent-foreground">
          AT
        </span>
        <span className="min-w-0 flex-1 leading-[17px]">
          <span className="block truncate text-sm font-extrabold">Appbay Technology</span>
          <span className="block text-xs font-semibold text-sidebar-muted">FitSphere admin</span>
        </span>
      </div>

      <nav aria-label="Main" className="flex flex-col gap-1">
        <Link to="/gyms" onClick={onNavigate} className={linkClass} activeProps={{ 'aria-current': 'page' }}>
          <Building2 aria-hidden="true" className="size-[1.1875rem] shrink-0" />
          <span className="flex-1">Gyms</span>
          {count !== undefined ? (
            <>
              <span
                aria-hidden="true"
                className="flex h-[1.375rem] min-w-[1.375rem] items-center justify-center rounded-full bg-white/12 px-1.5 text-[0.6875rem] font-extrabold group-aria-[current=page]:bg-sidebar-accent-foreground group-aria-[current=page]:text-brand-panel-accent"
              >
                {count}
              </span>
              <span className="sr-only"> ({count})</span>
            </>
          ) : null}
        </Link>
      </nav>

      <div className="mt-auto flex flex-col gap-1 border-t border-white/12 pt-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex h-[3.25rem] w-full items-center gap-3 rounded-[0.875rem] px-3 text-left hover:bg-white/10 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <UserAvatar name={personName} photoUrl={settings.data?.photoUrl} className="size-8" tone="orange" />
              <span className="min-w-0 flex-1 leading-4">
                <span className="block truncate text-[0.8125rem] font-extrabold text-white">{personName}</span>
                <span className="block text-[0.6875rem] text-sidebar-muted">Profile</span>
                <span className="sr-only">. Account menu</span>
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-60">
            <DropdownMenuLabel className="truncate">{me?.user.email}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => setEditing(true)}>
              <Pencil aria-hidden="true" />
              Edit name
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Theme</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={theme} onValueChange={chooseTheme}>
              <DropdownMenuRadioItem value="system">
                <Monitor aria-hidden="true" />
                Same as device
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="light">
                <Sun aria-hidden="true" />
                Light
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark">
                <Moon aria-hidden="true" />
                Dark
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void logOut()}>
              <LogOut aria-hidden="true" />
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <EditNameDialog open={editing} onOpenChange={setEditing} current={settings.data?.displayName ?? ''} />
    </div>
  )
}

/** Brings the admin's saved theme into this browser once their settings load. */
function ThemeSync() {
  const { data } = useSettings()
  const { setTheme } = useTheme()
  const saved = data?.theme
  useEffect(() => {
    if (saved) setTheme(saved)
  }, [saved, setTheme])
  return null
}

export function AdminShell({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false)
  return (
    <div className="flex min-h-screen">
      <ThemeSync />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <aside aria-label="Sidebar" className="hidden w-[14.75rem] shrink-0 bg-sidebar text-sidebar-foreground md:block">
        <div className="sticky top-0 h-screen overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <AdminSidebar />
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-border bg-card px-3 py-2 md:hidden">
          <Button variant="ghost" size="icon" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
            <Menu aria-hidden="true" />
          </Button>
          <span className="text-base font-extrabold">FitSphere</span>
          <Badge>ADMIN</Badge>
        </header>
        <main id="main" className="flex-1 p-4 md:p-8">
          {children}
        </main>
      </div>
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="w-72 bg-sidebar p-0 text-sidebar-foreground">
          <SheetHeader className="sr-only">
            <SheetTitle>Menu</SheetTitle>
            <SheetDescription>Move around the admin app.</SheetDescription>
          </SheetHeader>
          <AdminSidebar onNavigate={() => setMenuOpen(false)} />
        </SheetContent>
      </Sheet>
    </div>
  )
}
