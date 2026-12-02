import {
  Dumbbell,
  Flame,
  Heart,
  PartyPopper,
  SendHorizontal,
  Smile,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import type { ConversationComment, ConversationReaction, ReactionKind } from '@/lib/api'
import { cn } from '@/lib/utils'
import { initials, whenText } from './conversation-format'
import { useConversation, useConversationActions } from './conversation-queries'

// The conversation of the workout drawer (task D07.2, board "02c"): reactions to the workout, the thread of comments
// the client sees and private notes only coaches see, and the composer at the foot of the drawer. Files, video and
// voice are not here yet: they wait for media upload (CW-ADR-013). Reactions are on the whole workout only (owner's
// decision, 2 Dec 2026): a reaction tied to one exercise would vanish when a published workout's exercise rows are
// rewritten on Publish. The client's phone shows the thread through the client repo's read path, not through this app.

const REACTIONS: Array<{ kind: ReactionKind; label: string; Icon: LucideIcon }> = [
  { kind: 'thumbs_up', label: 'Thumbs up', Icon: ThumbsUp },
  { kind: 'thumbs_down', label: 'Thumbs down', Icon: ThumbsDown },
  { kind: 'strong', label: 'Strong', Icon: Dumbbell },
  { kind: 'fire', label: 'On fire', Icon: Flame },
  { kind: 'love', label: 'Love', Icon: Heart },
  { kind: 'celebrate', label: 'Celebrate', Icon: PartyPopper },
]
const EMOJIS = ['👍', '💪', '🔥', '🎉', '❤️', '👏', '🙌', '😊', '🏋️', '✅', '👀', '🙏'] as const
const MAX = 2000

function ReactionBar({
  reactions,
  busy,
  onReact,
}: {
  reactions: ConversationReaction[]
  busy: boolean
  onReact: (kind: ReactionKind) => void
}) {
  return (
    <div
      role="toolbar"
      aria-label="React to this workout"
      className="flex items-center gap-0.5 rounded-full border border-border bg-card px-1.5 py-[0.1875rem] shadow-[0_8px_20px_rgba(0,0,0,0.18)]"
    >
      {REACTIONS.map(({ kind, label, Icon }) => {
        const r = reactions.find((x) => x.reaction === kind)
        const count = r?.count ?? 0
        const who = [...(r?.fromClient ? ['the client'] : []), ...(r?.names ?? [])].join(', ')
        return (
          <button
            key={kind}
            type="button"
            disabled={busy}
            aria-pressed={r?.mine ?? false}
            aria-label={count > 0 ? `${label}, ${count}` : label}
            title={who ? `${label}: ${who}` : label}
            onClick={() => onReact(kind)}
            className={cn(
              'inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-full px-1.5 text-xs font-extrabold focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60',
              r?.mine ? 'bg-accent text-accent-foreground' : 'text-foreground hover:bg-field',
            )}
          >
            <Icon className="size-[1.0625rem]" aria-hidden="true" />
            {count > 0 ? count : null}
          </button>
        )
      })}
    </div>
  )
}

function Message({
  comment,
  clientName,
  onDelete,
  deleting,
}: {
  comment: ConversationComment
  clientName: string
  onDelete: () => void
  deleting: boolean
}) {
  const fromClient = comment.author?.fromClient ?? false
  const name = fromClient ? clientName : (comment.author?.name ?? 'Former coach')
  const privateNote = comment.visibility === 'private'
  return (
    <li className="flex gap-2.5">
      <span
        aria-hidden="true"
        className={cn(
          'flex size-8 flex-none items-center justify-center rounded-full text-[0.6875rem] font-extrabold',
          // as on the board: the coach's initials on green, the client's on pink
          fromClient ? 'bg-av-pink text-av-pink-ink' : 'bg-success-soft text-success',
        )}
      >
        {initials(name)}
      </span>
      <div
        className={cn(
          'min-w-0 flex-1 rounded-[0.875rem] px-3 py-2',
          privateNote ? 'border border-dashed border-border bg-card' : 'bg-field',
        )}
      >
        <div className="flex flex-wrap items-center gap-x-1.5">
          <b className="text-[0.8125rem]">{name}</b>
          <span className="text-xs text-muted-foreground">· {whenText(comment.createdAt)}</span>
          {privateNote ? (
            <span className="text-xs font-extrabold text-muted-foreground">· Private note, only coaches see it</span>
          ) : null}
          {comment.mine ? (
            <Button
              variant="ghost"
              size="icon-sm"
              className="ml-auto size-6 text-muted-foreground"
              aria-label="Delete comment"
              disabled={deleting}
              onClick={onDelete}
            >
              <Trash2 aria-hidden="true" className="size-3.5" />
            </Button>
          ) : null}
        </div>
        <p className="m-0 mt-0.5 text-sm break-words whitespace-pre-wrap">{comment.body}</p>
      </div>
    </li>
  )
}

function Composer({
  clientName,
  sending,
  onSend,
}: {
  clientName: string
  sending: boolean
  onSend: (body: string, visibility: 'client' | 'private') => Promise<boolean>
}) {
  const [mode, setMode] = useState<'client' | 'private'>('client')
  const [text, setText] = useState('')
  const labelId = useId()
  const empty = text.trim() === ''

  async function submit() {
    if (empty || sending) return
    if (await onSend(text.trim(), mode)) setText('')
  }

  return (
    <div className="sticky bottom-0 border-t border-border bg-popover px-[1.375rem] pt-3 pb-4">
      <div role="group" aria-label="Who sees this" className="mb-2 inline-flex gap-0.5 rounded-[0.875rem] bg-field p-1">
        {(
          [
            ['client', `Comment to ${clientName}`],
            ['private', 'Private note'],
          ] as const
        ).map(([value, text]) => (
          <button
            key={value}
            type="button"
            aria-pressed={mode === value}
            onClick={() => setMode(value)}
            className={cn(
              'rounded-[0.625rem] px-3.5 py-2 text-[0.8125rem] font-bold focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
              mode === value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground',
            )}
          >
            {text}
          </button>
        ))}
      </div>
      <div className="overflow-hidden rounded-2xl border-[1.5px] border-primary bg-card">
        <label id={labelId} htmlFor={`${labelId}-box`} className="sr-only">
          {mode === 'client' ? `Write a comment to ${clientName}` : 'Write a private note'}
        </label>
        <Textarea
          id={`${labelId}-box`}
          value={text}
          maxLength={MAX}
          rows={2}
          placeholder={mode === 'client' ? 'Write a comment…' : 'Write a note only coaches can see…'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              void submit()
            }
          }}
          className="h-16 resize-none rounded-none border-0 shadow-none focus-visible:ring-0"
        />
        <div className="flex items-center gap-1 border-t border-border px-2 py-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Add an emoji">
                <Smile aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="grid grid-cols-6 gap-0.5 p-1.5">
              {EMOJIS.map((emoji) => (
                <DropdownMenuItem
                  key={emoji}
                  aria-label={`Add ${emoji}`}
                  className="justify-center text-lg"
                  onSelect={() => setText((t) => (t.length + emoji.length <= MAX ? t + emoji : t))}
                >
                  {emoji}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="ml-1 text-xs text-muted-foreground">Ctrl + Enter to send</span>
          <Button size="sm" className="ml-auto" disabled={empty || sending} onClick={() => void submit()}>
            <SendHorizontal aria-hidden="true" />
            {sending ? 'Sending…' : 'Send'}
          </Button>
        </div>
      </div>
    </div>
  )
}

export function WorkoutConversation({
  clientId,
  id,
  clientName,
}: {
  clientId: string
  id: string
  clientName: string
}) {
  const thread = useConversation(clientId, id)
  const { send, remove, react } = useConversationActions(clientId, id)
  const comments = thread.data?.comments ?? []

  return (
    <>
      <section aria-label="Conversation" className="flex flex-col gap-3 px-[1.375rem] pb-4">
        <div className="mt-1.5 flex items-center justify-between gap-3">
          <h3 className="m-0 text-base font-extrabold">Conversation</h3>
          {thread.data ? (
            <ReactionBar
              reactions={thread.data.reactions}
              busy={react.isPending}
              onReact={(kind) => react.mutate(kind)}
            />
          ) : null}
        </div>
        {thread.isPending ? (
          <div role="status" aria-live="polite" className="flex flex-col gap-2">
            <span className="sr-only">Loading conversation</span>
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : thread.isError ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-destructive/40 px-3 py-2.5 text-sm">
            <span className="font-bold text-destructive">We could not load the conversation.</span>
            <Button variant="outline" size="sm" onClick={() => void thread.refetch()}>
              Try again
            </Button>
          </div>
        ) : comments.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">
            No comments yet. Write to {clientName} below, or keep a private note.
          </p>
        ) : (
          <ul aria-label="Comments" className="m-0 flex list-none flex-col gap-2.5 p-0">
            {comments.map((c) => (
              <Message
                key={c.id}
                comment={c}
                clientName={clientName}
                deleting={remove.isPending}
                onDelete={() => remove.mutate(c.id)}
              />
            ))}
          </ul>
        )}
      </section>
      <Composer
        clientName={clientName}
        sending={send.isPending}
        onSend={async (body, visibility) => {
          try {
            await send.mutateAsync({ body, visibility })
            return true
          } catch {
            return false // the toast already says why; the text stays so nothing is lost
          }
        }}
      />
    </>
  )
}
