import { useState } from 'react'

import { ClientCard } from './client-card'
import type { ClientActions, ClientCardData } from './client-types'

/** The cards view: an auto-filling grid, one card's Details open at a time. */
export function ClientCards({ clients, onOpen, actions }: { clients: ClientCardData[]; onOpen: (client: ClientCardData) => void; actions?: ClientActions | undefined }) {
  const [openId, setOpenId] = useState<string | null>(null)
  return (
    <ul aria-label="Clients" className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,270px),1fr))] items-start gap-3.5">
      {clients.map((c) => (
        <li key={c.id} className="min-w-0">
          <ClientCard client={c} open={openId === c.id} onToggle={() => setOpenId(openId === c.id ? null : c.id)} onOpen={onOpen} actions={actions} />
        </li>
      ))}
    </ul>
  )
}
