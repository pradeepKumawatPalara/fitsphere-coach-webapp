import { useState } from 'react'

import { EmptyState, ErrorState, LoadingState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useMarkNotificationsRead, useNotifications, useSettings } from '@/features/app/queries'
import { cn } from '@/lib/utils'

// The pop-up panel for client activity and updates (CLAUDE.md "Notifications"). Each item opens to
// show its full text and time.
export function NotificationsPanel({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const notifications = useNotifications(open)
  const markRead = useMarkNotificationsRead()
  const settings = useSettings()
  const [expanded, setExpanded] = useState<string | null>(null)

  const timeZone = settings.data?.timeZone ?? 'Asia/Kolkata'
  const when = (iso: string) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(iso))
  const items = notifications.data?.notifications ?? []
  const unread = items.filter((item) => !item.read).length

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Notifications</SheetTitle>
          <SheetDescription>What your clients did, and updates for your team.</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-3 overflow-y-auto px-4 pb-4">
          {notifications.isPending ? <LoadingState label="Loading notifications" /> : null}
          {notifications.isError ? (
            <ErrorState title="We could not load notifications">
              <Button variant="outline" size="sm" className="mt-2" onClick={() => void notifications.refetch()}>
                Retry
              </Button>
            </ErrorState>
          ) : null}
          {notifications.isSuccess && items.length === 0 ? <EmptyState title="You are all caught up">New activity shows up here.</EmptyState> : null}
          {items.length > 0 ? (
            <>
              <Button variant="outline" size="sm" disabled={unread === 0 || markRead.isPending} onClick={() => markRead.mutate()}>
                Mark all as read
              </Button>
              <ul className="space-y-2" aria-label="Notifications">
                {items.map((item) => {
                  const isOpen = expanded === item.id
                  return (
                    <li key={item.id} className={cn('rounded-xl border border-border', item.read ? 'bg-card' : 'bg-secondary')}>
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setExpanded(isOpen ? null : item.id)}
                        className="flex w-full items-start gap-2 rounded-xl p-3 text-left text-sm focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                      >
                        <span className={cn('flex-1', !item.read && 'font-bold')}>{item.text}</span>
                        {!item.read ? <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" role="img" aria-label="Unread" /> : null}
                      </button>
                      {isOpen ? <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">{when(item.createdAt)}</p> : null}
                    </li>
                  )
                })}
              </ul>
            </>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  )
}
