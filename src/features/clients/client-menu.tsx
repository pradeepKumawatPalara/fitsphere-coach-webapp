import { MoreHorizontal } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { ClientActions, ClientCardData } from './client-types'

// The "⋯" menu from board "02b · D · Client row menu". For a client, Open calendar, Edit profile (D05.2), Edit tags,
// Coaching services, Move to another coach and Archive or Restore (D05.1) work; Send message is in the design but
// chat is not in the MVP, so it stays greyed out. For an invited client the menu
// is Resend invite and Cancel invite (Cancel is not on the board: without it a wrong email blocks a new
// invitation for 7 days), plus "Simulate accept" in development only.

const firstName = (name: string) => name.split(/\s+/)[0] ?? name

function Soon() {
  return <small className="ml-auto text-xs font-bold text-muted-foreground">Soon</small>
}

export function ClientMenu({ client, onOpen, actions }: { client: ClientCardData; onOpen: (client: ClientCardData) => void; actions?: ClientActions | undefined }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`More for ${firstName(client.name)}`}>
          <MoreHorizontal aria-hidden="true" className="size-[1.0625rem]" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        {client.invitation ? (
          <>
            <DropdownMenuItem disabled={!actions?.resend} onSelect={() => actions?.resend?.(client)}>
              Resend invite
              <small className="ml-auto text-xs font-bold text-muted-foreground">Invited only</small>
            </DropdownMenuItem>
            {actions?.simulateAccept ? (
              <DropdownMenuItem onSelect={() => actions.simulateAccept?.(client)}>
                Simulate accept
                <small className="ml-auto text-xs font-bold text-muted-foreground">Dev only</small>
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" disabled={!actions?.cancel} onSelect={() => actions?.cancel?.(client)}>
              Cancel invite
            </DropdownMenuItem>
          </>
        ) : (
          <>
            <DropdownMenuItem onSelect={() => onOpen(client)}>Open calendar</DropdownMenuItem>
            <DropdownMenuItem disabled={!actions?.profile} onSelect={() => actions?.profile?.(client)}>
              Edit profile
              {actions?.profile ? null : <Soon />}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!actions?.tags} onSelect={() => actions?.tags?.(client)}>
              Edit tags
              {actions?.tags ? null : <Soon />}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!actions?.services || client.archived === true} onSelect={() => actions?.services?.(client)}>
              Coaching services
              {actions?.services ? null : <Soon />}
            </DropdownMenuItem>
            {actions?.move ? (
              <DropdownMenuItem disabled={client.coachUserId === null} onSelect={() => actions.move?.(client)}>
                Move to another coach
                <small className="ml-auto text-xs font-bold text-muted-foreground">{client.coachUserId === null ? 'No coach yet' : 'Head coach'}</small>
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem disabled>
              Send message
              <Soon />
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {client.archived === true ? (
              <DropdownMenuItem disabled={!actions?.restore} onSelect={() => actions?.restore?.(client)}>
                Restore client
                {actions?.restore ? null : <Soon />}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem variant="destructive" disabled={!actions?.archive} onSelect={() => actions?.archive?.(client)}>
                Archive client
                {actions?.archive ? null : <Soon />}
              </DropdownMenuItem>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
