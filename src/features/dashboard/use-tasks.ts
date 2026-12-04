import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'

import { useApi } from '@/features/auth/auth-context'
import type { DashboardTask, DashboardTaskPage } from '@/lib/api'
import type { DateRange } from './needs'

// Server state of "This week's to-do" (D09.3, spec section 7.1). Every change refetches both lists, so the
// To do and Done counts always match what the API holds.

export type TaskStatus = 'todo' | 'done'
export type TaskInput = { text: string; dueDate: string | null; clientId: string | null }

/** Rows shown first in each list, and added by each "Show more". */
export const TASK_PAGE_SIZE = 20

const TASKS = ['dashboard', 'tasks'] as const
const URL_BASE = '/v1/coach/dashboard/tasks'

/**
 * The person's tasks over the Dashboard's dates; `coaches` (the "Showing" switcher) narrows only the automatic ones.
 * To do: open tasks due by the last day; Done: what was done inside the dates.
 */
export function useTasks(status: TaskStatus, coaches: string[], range: DateRange) {
  const api = useApi()
  return useInfiniteQuery({
    queryKey: [...TASKS, status, coaches, range.from, range.to],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams({ status, limit: String(TASK_PAGE_SIZE), offset: String(pageParam) })
      if (coaches.length > 0) qs.set('coaches', coaches.join(','))
      qs.set('from', range.from)
      qs.set('to', range.to)
      return api.get<DashboardTaskPage>(`${URL_BASE}?${qs.toString()}`)
    },
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((sum, page) => sum + page.tasks.length, 0)
      return loaded < last.total && last.tasks.length > 0 ? loaded : undefined
    },
  })
}

function useRefreshTasks() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: TASKS })
}

export function useAddTask() {
  const api = useApi()
  const refresh = useRefreshTasks()
  return useMutation({
    mutationFn: (input: TaskInput & { done?: boolean }) => api.post<DashboardTask>(URL_BASE, input),
    onSuccess: refresh,
  })
}

export function useEditTask() {
  const api = useApi()
  const refresh = useRefreshTasks()
  return useMutation({
    mutationFn: ({ id, ...input }: Partial<TaskInput> & { id: string }) =>
      api.patch<DashboardTask>(`${URL_BASE}/${id}`, input),
    onSuccess: refresh,
  })
}

/** Deletes a task and answers it, so Undo can add it back. */
export function useDeleteTask() {
  const api = useApi()
  const refresh = useRefreshTasks()
  return useMutation({
    mutationFn: (id: string) => api.del<DashboardTask>(`${URL_BASE}/${id}`),
    onSuccess: refresh,
  })
}

/** Mark as done, or Move back to To do, for many tasks at once. */
export function useSetTaskStatus() {
  const api = useApi()
  const refresh = useRefreshTasks()
  return useMutation({
    mutationFn: (input: { ids: string[]; done: boolean }) =>
      api.post<{ updated: number }>(`${URL_BASE}/status`, input),
    onSuccess: refresh,
  })
}
