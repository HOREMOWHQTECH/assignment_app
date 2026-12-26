import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, withEntityId, enc } from './client.js'
import {
  KPI_PREFIXES,
  applyKpiDelta,
  beginOptimistic,
  invalidateKpi,
  newClientId,
  rollbackOptimistic,
} from './optimistic.js'
import { applyMessagesSummaryDelta, countDelta } from '../lib/optimistic.js'
import { isQueued, removeQueued } from '../lib/offlineQueue.js'

const KEY = ['messages']

export function useMessages() {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: KEY,
    queryFn: () => api('/messages'),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: KEY })
    invalidateKpi(queryClient)
  }

  // Optimistic: the message, every conference KPI card (General
  // 2/100, Ministers/Youth 2/60, …), dashboard and goal move in the
  // same frame. Failure rolls everything back + error toast. Offline
  // resolves { queued } and keeps the optimistic entry (stable
  // Idempotency-Key = temp id, so replay never duplicates).
  const addMutation = useMutation({
    retry: false,
    mutationFn: ({ clientId, entry }) =>
      api('/messages', {
        method: 'POST',
        body: entry,
        headers: { 'Idempotency-Key': clientId },
      }),
    onMutate: async ({ clientId, entry }) => {
      const date = entry.date || new Date().toISOString()
      return beginOptimistic(queryClient, [KEY, ...KPI_PREFIXES], () => {
        queryClient.setQueryData(KEY, (old) =>
          old
            ? {
                entries: [
                  { id: clientId, ...entry, date, pending: true },
                  ...(old.entries || []),
                ],
                summary: applyMessagesSummaryDelta(old.summary, 1, date),
              }
            : old,
        )
        applyKpiDelta(queryClient, 'messages', countDelta(1, date))
      })
    },
    onSuccess: (data, { clientId }) => {
      if (data?.queued) {
        queryClient.setQueryData(KEY, (old) =>
          old
            ? {
                ...old,
                entries: (old.entries || []).map((e) =>
                  String(e.id ?? e._id) === clientId ? { ...e, pending: true, queued: true } : e,
                ),
              }
            : old,
        )
        return
      }
      if (data?.entry) {
        queryClient.setQueryData(KEY, (old) =>
          old
            ? {
                entries: (old.entries || []).map((e) =>
                  String(e.id ?? e._id) === clientId ? withEntityId(data.entry) : e,
                ),
                summary: data.summary || old.summary,
              }
            : old,
        )
      }
      invalidate()
    },
    onError: (error, _variables, context) =>
      rollbackOptimistic(queryClient, context, error, 'Could not log that message.'),
  })

  const removeMutation = useMutation({
    retry: false,
    mutationFn: async (id) => {
      // Deleting a still-queued offline entry just drops it from the
      // queue — it never reached the server.
      if (isQueued(id)) {
        removeQueued(id)
        return { queuedRemoved: true }
      }
      return api(`/messages/${enc(id)}`, { method: 'DELETE' })
    },
    onMutate: async (id) => {
      const existing = (queryClient.getQueryData(KEY)?.entries || []).find(
        (e) => String(e.id ?? e._id) === String(id),
      )
      return beginOptimistic(queryClient, [KEY, ...KPI_PREFIXES], () => {
        queryClient.setQueryData(KEY, (old) =>
          old
            ? {
                entries: (old.entries || []).filter(
                  (e) => String(e.id ?? e._id) !== String(id),
                ),
                summary: applyMessagesSummaryDelta(old.summary, -1, existing?.date),
              }
            : old,
        )
        applyKpiDelta(queryClient, 'messages', countDelta(-1, existing?.date))
      })
    },
    onSuccess: (data) => {
      if (data?.queuedRemoved) return
      if (data?.summary) {
        queryClient.setQueryData(KEY, (old) =>
          old ? { ...old, summary: data.summary } : old,
        )
      }
      invalidate()
    },
    onError: (error, _variables, context) =>
      rollbackOptimistic(queryClient, context, error, 'Could not delete that message.'),
  })

  return {
    entries: (query.data?.entries || []).map(withEntityId),
    summary: query.data?.summary || null,
    loading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
    add: (entry) => addMutation.mutateAsync({ clientId: newClientId(), entry }),
    adding: addMutation.isPending,
    remove: removeMutation.mutateAsync,
  }
}
