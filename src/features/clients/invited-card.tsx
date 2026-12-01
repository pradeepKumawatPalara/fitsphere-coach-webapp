import { UserAvatar } from '@/components/user-avatar'
import { ClientMenu } from './client-menu'
import { ClientPill } from './client-pill'
import type { ClientActions, ClientCardData, InvitationInfo } from './client-types'

// An invited client on the cards view: no calendar yet (they have not accepted), so the card is not a
// link. It shows who, which coach, the email the invitation went to, the invite status and when it ends.

export function InvitedCard({ client, invitation, actions }: { client: ClientCardData; invitation: InvitationInfo; actions?: ClientActions | undefined }) {
  return (
    <article className="flex min-w-0 flex-col gap-2.5 rounded-[1.375rem] border border-border bg-card p-4">
      <div className="flex items-center gap-3">
        <UserAvatar name={client.name} tone={client.tone} className="size-12 text-[0.9375rem] shadow-[0_0_0_3px_var(--card),0_0_0_5px_var(--border)]" />
        <div className="min-w-0 flex-1">
          <b className="block truncate text-base font-extrabold">{client.name}</b>
          <span className="block truncate text-xs font-semibold text-muted-foreground" title={invitation.email}>
            {client.coach} · {invitation.email}
          </span>
        </div>
      </div>
      <ClientPill pill={client.status} dot className="self-start" />
      <div className="flex items-center gap-1.5 border-t border-border pt-2">
        <span className="flex-1 text-xs font-bold text-muted-foreground">{invitation.expiryLabel}</span>
        <ClientMenu client={client} onOpen={() => undefined} actions={actions} />
      </div>
    </article>
  )
}
