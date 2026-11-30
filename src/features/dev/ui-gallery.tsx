import { useState, type ReactNode } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { toast } from 'sonner'

import { TextField } from '@/components/form-field'
import { EmptyState, ErrorState, LoadingState } from '@/components/page-states'
import { UserAvatar } from '@/components/user-avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { useTheme, type Theme } from '@/features/theme/theme'
import { cn } from '@/lib/utils'

const SWATCHES = [
  ['Background', 'bg-background'],
  ['Card', 'bg-card'],
  ['Primary', 'bg-primary'],
  ['Secondary', 'bg-secondary'],
  ['Muted', 'bg-muted'],
  ['Border', 'bg-border'],
  ['Success', 'bg-success'],
  ['Destructive', 'bg-destructive'],
] as const

function Block({ title, scope, children }: { title: string; scope: string; children: ReactNode }) {
  return (
    // The light and dark panels show the same blocks, so each region's name says which panel it is in.
    <section aria-label={`${title} (${scope})`} className="space-y-3">
      <h3 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  )
}

function Components({ scope }: { scope: 'light' | 'dark' }) {
  const [undoable, setUndoable] = useState(['Upper A', 'Lower A', 'Engine'])

  function remove(name: string) {
    const index = undoable.indexOf(name)
    setUndoable((items) => items.filter((item) => item !== name))
    // The toast with undo (design: calendar delete): putting it back puts it where it was.
    toast(`${name} deleted`, {
      action: {
        label: 'Undo',
        onClick: () =>
          setUndoable((items) => {
            const next = [...items]
            next.splice(index, 0, name)
            return next
          }),
      },
    })
  }

  return (
    <div className="space-y-8">
      <Block title="Colours" scope={scope}>
        <div className="grid grid-cols-4 gap-2">
          {SWATCHES.map(([name, className]) => (
            <div key={name} className="space-y-1 text-xs font-semibold">
              <div className={cn('h-10 rounded-lg border border-border', className)} />
              {name}
            </div>
          ))}
        </div>
      </Block>

      <Block title="Type (Manrope)" scope={scope}>
        <p className="text-3xl font-extrabold">Heading 30</p>
        <p className="text-xl font-bold">Heading 20</p>
        <p className="text-sm">Body 14: the quick brown fox jumps over the lazy dog.</p>
        <p className="text-xs text-muted-foreground">Caption 12, muted.</p>
      </Block>

      <Block title="Buttons and badges" scope={scope}>
        <div className="flex flex-wrap items-center gap-2">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Destructive</Button>
          <Button disabled>Disabled</Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge>Head coach</Badge>
          <Badge variant="secondary">Coach</Badge>
          <Badge variant="outline">Invited</Badge>
          <UserAvatar name="Priya Nair" />
        </div>
      </Block>

      <Block title="Fields" scope={scope}>
        <div className="grid max-w-sm gap-3">
          <TextField label="Email" type="email" placeholder="coach@example.com" hint="A hint under the field." />
          <TextField label="With an error" defaultValue="oops" error="This is what an error looks like." />
        </div>
      </Block>

      <Block title="Card and states" scope={scope}>
        <Card>
          <CardHeader>
            <CardTitle>Card title</CardTitle>
            <CardDescription>Supporting text.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <LoadingState label="Loading example" />
            <Skeleton className="h-4 w-1/2" />
            <EmptyState title="Empty state">Nothing here yet.</EmptyState>
            <ErrorState title="Error state">Something went wrong.</ErrorState>
          </CardContent>
        </Card>
      </Block>

      <Block title="Overlays" scope={scope}>
        <div className="flex flex-wrap gap-2">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline">Open modal</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Modal</DialogTitle>
                <DialogDescription>Focus stays inside. Esc closes it.</DialogDescription>
              </DialogHeader>
              <TextField label="A field to focus" />
              <DialogFooter>
                <Button variant="outline">Cancel</Button>
                <Button>Save</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Sheet>
            <SheetTrigger asChild>
              <Button variant="outline">Open drawer</Button>
            </SheetTrigger>
            <SheetContent>
              <SheetHeader>
                <SheetTitle>Drawer</SheetTitle>
                <SheetDescription>Slides in from the side. Esc closes it.</SheetDescription>
              </SheetHeader>
              <div className="px-4">
                <TextField label="A field to focus" />
              </div>
            </SheetContent>
          </Sheet>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                <MoreHorizontal aria-hidden="true" />
                Open menu
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem>Edit</DropdownMenuItem>
              <DropdownMenuItem>Copy</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive">Delete</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button variant="outline" onClick={() => toast.success('Saved')}>
            Show toast
          </Button>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-bold">Toast with undo: delete a workout</p>
          <ul className="flex flex-wrap gap-2" aria-label="Workouts">
            {undoable.map((name) => (
              <li key={name}>
                <Button variant="secondary" size="sm" onClick={() => remove(name)} aria-label={`Delete ${name}`}>
                  {name} ×
                </Button>
              </li>
            ))}
          </ul>
        </div>
      </Block>
    </div>
  )
}

// A developer page (/dev/ui) that shows every building block in light and dark side by side.
export function UiGallery() {
  const { theme, setTheme } = useTheme()
  return (
    <main className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">UI gallery</h1>
          <p className="text-sm text-muted-foreground">Style A, light and dark. Developer page, not shown in production.</p>
        </div>
        <fieldset className="flex items-center gap-2">
          <legend className="sr-only">Theme for this page</legend>
          {(['system', 'light', 'dark'] as Theme[]).map((option) => (
            <label key={option} className="flex cursor-pointer items-center gap-1 text-sm font-semibold">
              <input type="radio" name="gallery-theme" checked={theme === option} onChange={() => setTheme(option)} className="accent-primary" />
              {option === 'system' ? 'Same as device' : option[0]?.toUpperCase() + option.slice(1)}
            </label>
          ))}
        </fieldset>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-border bg-background p-4 text-foreground">
          <h2 className="mb-4 text-lg font-extrabold">Light</h2>
          <Components scope="light" />
        </div>
        <div className="dark rounded-2xl border border-border bg-background p-4 text-foreground">
          <h2 className="mb-4 text-lg font-extrabold">Dark</h2>
          <Components scope="dark" />
        </div>
      </div>
    </main>
  )
}
