import { useState } from 'react'

import { Button } from '@/components/ui/button'
import type { InviteResult } from '@/lib/api'

/** Shown when no email went out: the head coach copies the link and sends it themselves. */
export function InviteLinkNotice({ result }: { result: { delivery: InviteResult['delivery'] | 'none'; inviteLink?: string | undefined } }) {
  const [copied, setCopied] = useState(false)
  if (result.delivery === 'email' || !result.inviteLink) return null
  const link = result.inviteLink

  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div role="status" className="space-y-2 rounded-xl bg-muted p-3 text-sm">
      <p className="font-bold">
        {result.delivery === 'failed' ? 'We could not send the email.' : 'Email is not set up yet.'} Send them this link yourself:
      </p>
      <div className="flex items-center gap-2">
        <input
          readOnly
          aria-label="Invitation link"
          value={link}
          onFocus={(event) => event.currentTarget.select()}
          className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-card px-2 text-xs"
        />
        <Button type="button" size="sm" variant="outline" onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy link'}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">It works once, only for that email address, and expires in 7 days.</p>
    </div>
  )
}
