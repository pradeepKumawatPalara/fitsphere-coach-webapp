import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { useApi } from '@/features/auth/auth-context'
import {
  ApiRequestError,
  type Conversation,
  type ConversationComment,
  type ConversationReaction,
  type ExerciseReactions,
  type ReactionKind,
} from '@/lib/api'

// The conversation of one workout (task D07.2): the thread and the reactions. Server state stays in TanStack Query
// (CLAUDE.md rule 4); the key is per workout, and a new comment also refreshes the calendar so its comment count moves.

const MESSAGES: Record<string, string> = {
  CLIENT_ARCHIVED: 'This client is archived. Restore them first.',
  NOT_FOUND: 'That workout no longer exists.',
  FORBIDDEN: 'Only the author or the head coach can delete this.',
  VALIDATION_FAILED: 'Write something first, up to 2000 characters.',
}
const failure = (error: unknown) =>
  error instanceof ApiRequestError && MESSAGES[error.code]
    ? MESSAGES[error.code]
    : 'Something went wrong. Nothing was changed.'

const keyOf = (clientId: string, id: string) => ['calendar-conversation', clientId, id] as const

export function useConversation(clientId: string, id: string) {
  const api = useApi()
  return useQuery({
    queryKey: keyOf(clientId, id),
    queryFn: () => api.get<Conversation>(`/v1/coach/clients/${clientId}/calendar/${id}/conversation`),
  })
}

export function useConversationActions(clientId: string, id: string) {
  const api = useApi()
  const qc = useQueryClient()
  const base = `/v1/coach/clients/${clientId}/calendar/${id}/conversation`
  const refreshThread = () => qc.invalidateQueries({ queryKey: keyOf(clientId, id) })
  // the calendar card shows a comment count
  const refreshCalendar = () => qc.invalidateQueries({ queryKey: ['calendar', clientId] })

  const send = useMutation({
    mutationFn: (input: { body: string; visibility: 'client' | 'private'; exerciseId?: string }) =>
      api.post<{ comment: ConversationComment }>(`${base}/comments`, input),
    onSuccess: async () => {
      await Promise.all([refreshThread(), refreshCalendar()])
    },
    onError: (error) => toast.error(failure(error)),
  })

  const remove = useMutation({
    mutationFn: (commentId: string) => api.del(`${base}/comments/${commentId}`),
    onSuccess: async () => {
      await Promise.all([refreshThread(), refreshCalendar()])
      toast.success('Comment deleted.')
    },
    onError: (error) => toast.error(failure(error)),
  })

  const react = useMutation({
    // no exerciseId = the whole workout; with one = that exercise (under the client's comment)
    mutationFn: (input: { reaction: ReactionKind; exerciseId?: string }) =>
      api.post<{ reactions: ConversationReaction[]; exerciseReactions: ExerciseReactions[] }>(`${base}/reactions`, input),
    onSuccess: (data) => {
      // the answer is every reaction on the workout, so the screen takes them as they are
      qc.setQueryData<Conversation>(keyOf(clientId, id), (old) =>
        old ? { ...old, reactions: data.reactions, exerciseReactions: data.exerciseReactions } : old,
      )
    },
    onError: (error) => toast.error(failure(error)),
  })

  return { send, remove, react }
}
