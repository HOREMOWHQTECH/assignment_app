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
import { countDelta } from '../lib/optimistic.js'
import { isQueued, removeQueued } from '../lib/offlineQueue.js'

const KEY = ['fasting', 'entries']

// Optimistic fasting logging: entry, conference KPI, dashboard and
// goal move instantly; a duplicate-day 400 (or any failure) rolls
// back + error toast; offline queues with a stable Idempotency-Key.
export function useFastingEntries() {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: KEY,
    queryFn: async () => (await api('/fasting/entries')).entries.map(withEntityId),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: KEY })
    invalidateKpi(queryClient)
  }

  const addMutation = useMutation({
    retry: false,
    mutationFn: ({ clientId, entry }) =>
      api('/fasting/entries', {
        method: 'POST',
        body: entry,
        headers: { 'Idempotency-Key': clientId },
      }),
    onMutate: async ({ clientId, entry }) => {
      const date = entry.date || new Date().toISOString()
      return beginOptimistic(queryClient, [KEY, ...KPI_PREFIXES], () => {
        queryClient.setQueryData(KEY, (old) => [
          { id: clientId, ...entry, date, pending: true },
          ...(old || []),
        ])
        applyKpiDelta(queryClient, 'fasting', countDelta(1, date))
      })
    },
    onSuccess: (data, { clientId }) => {
      if (data?.queued) return
      if (data?.entry) {
        queryClient.setQueryData(KEY, (old) =>
          (old || []).map((e) =>
            String(e.id) === clientId ? withEntityId(data.entry) : e,
          ),
        )
      }
      invalidate()
    },
    onError: (error, _variables, context) =>
      rollbackOptimistic(queryClient, context, error, 'Could not log that fast.'),
  })

  const removeMutation = useMutation({
    retry: false,
    mutationFn: async (id) => {
      if (isQueued(id)) {
        removeQueued(id)
        return { queuedRemoved: true }
      }
      return api(`/fasting/entries/${enc(id)}`, { method: 'DELETE' })
    },
    onMutate: async (id) => {
      const existing = (queryClient.getQueryData(KEY) || []).find(
        (e) => String(e.id) === String(id),
      )
      return beginOptimistic(queryClient, [KEY, ...KPI_PREFIXES], () => {
        queryClient.setQueryData(KEY, (old) =>
          (old || []).filter((e) => String(e.id) !== String(id)),
        )
        applyKpiDelta(queryClient, 'fasting', countDelta(-1, existing?.date))
      })
    },
    onSuccess: (data) => {
      if (!data?.queuedRemoved) invalidate()
    },
    onError: (error, _variables, context) =>
      rollbackOptimistic(queryClient, context, error, 'Could not delete that fast.'),
  })

  return {
    entries: (query.data || []).map(withEntityId),
    loading: query.isLoading,
    error: query.error,
    add: (entry) => addMutation.mutateAsync({ clientId: newClientId(), entry }),
    remove: removeMutation.mutateAsync,
  }
}
