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
import { prayerDelta } from '../lib/optimistic.js'
import { isQueued, removeQueued } from '../lib/offlineQueue.js'

const KEY = ['prayer', 'sessions']

// Optimistic prayer logging: session list, credited KPI minutes
// (per-day cap applied exactly), conference %, dashboard and goal
// move instantly; failure rolls back + error toast; offline queues
// under a stable Idempotency-Key and keeps the optimistic state.
export function usePrayerSessions() {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: KEY,
    queryFn: async () => (await api('/prayer/sessions')).sessions.map(withEntityId),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: KEY })
    invalidateKpi(queryClient)
  }

  const addMutation = useMutation({
    retry: false,
    mutationFn: ({ clientId, entry }) =>
      api('/prayer/sessions', {
        method: 'POST',
        body: entry,
        headers: { 'Idempotency-Key': clientId },
      }),
    onMutate: async ({ clientId, entry }) => {
      const session = {
        id: clientId,
        ...entry,
        seconds: entry.seconds ?? Math.round((entry.minutes || 0) * 60),
        minutes: entry.minutes ?? (entry.seconds || 0) / 60,
        date: entry.date || new Date().toISOString(),
        pending: true,
      }
      const before = queryClient.getQueryData(KEY) || []
      return beginOptimistic(queryClient, [KEY, ...KPI_PREFIXES], () => {
        queryClient.setQueryData(KEY, (old) => [session, ...(old || [])])
        applyKpiDelta(queryClient, 'prayers', prayerDelta(before, session, 1))
      })
    },
    onSuccess: (data, { clientId }) => {
      if (data?.queued) return
      if (data?.session) {
        queryClient.setQueryData(KEY, (old) =>
          (old || []).map((s) =>
            String(s.id) === clientId ? withEntityId(data.session) : s,
          ),
        )
      }
      invalidate()
    },
    onError: (error, _variables, context) =>
      rollbackOptimistic(queryClient, context, error, 'Could not save that prayer time.'),
  })

  const removeMutation = useMutation({
    retry: false,
    mutationFn: async (id) => {
      if (isQueued(id)) {
        removeQueued(id)
        return { queuedRemoved: true }
      }
      return api(`/prayer/sessions/${enc(id)}`, { method: 'DELETE' })
    },
    onMutate: async (id) => {
      const before = queryClient.getQueryData(KEY) || []
      const existing = before.find((s) => String(s.id) === String(id))
      return beginOptimistic(queryClient, [KEY, ...KPI_PREFIXES], () => {
        queryClient.setQueryData(KEY, (old) =>
          (old || []).filter((s) => String(s.id) !== String(id)),
        )
        if (existing) {
          applyKpiDelta(queryClient, 'prayers', prayerDelta(before, existing, -1))
        }
      })
    },
    onSuccess: (data) => {
      if (!data?.queuedRemoved) invalidate()
    },
    onError: (error, _variables, context) =>
      rollbackOptimistic(queryClient, context, error, 'Could not delete that prayer session.'),
  })

  return {
    sessions: (query.data || []).map(withEntityId),
    loading: query.isLoading,
    error: query.error,
    add: (entry) => addMutation.mutateAsync({ clientId: newClientId(), entry }),
    remove: removeMutation.mutateAsync,
  }
}
