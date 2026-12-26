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

const KEY = ['souls']

// Souls delta with the abiding (tag=standing) sub-count moving too.
const soulsDelta = (amount, entry) => (conference, component) => {
  const delta = countDelta(amount, entry?.date)(conference)
  if (!delta) return 0
  return {
    delta,
    patch:
      entry?.tag === 'standing'
        ? { abiding: Math.max(0, (component.abiding || 0) + amount) }
        : undefined,
  }
}

// Optimistic soul logging/editing/deleting: list, conference KPI,
// dashboard and goal move instantly; failure rolls back + error
// toast; offline creates/edits queue with a stable Idempotency-Key.
export function useSouls() {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: KEY,
    queryFn: async () => (await api('/souls')).souls.map(withEntityId),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: KEY })
    invalidateKpi(queryClient)
  }

  const addMutation = useMutation({
    retry: false,
    mutationFn: ({ clientId, entry }) =>
      api('/souls', {
        method: 'POST',
        body: entry,
        headers: { 'Idempotency-Key': clientId },
      }),
    onMutate: async ({ clientId, entry }) => {
      const soul = {
        id: clientId,
        ...entry,
        date: entry.date || new Date().toISOString(),
        pending: true,
      }
      return beginOptimistic(queryClient, [KEY, ...KPI_PREFIXES], () => {
        queryClient.setQueryData(KEY, (old) => [soul, ...(old || [])])
        applyKpiDelta(queryClient, 'souls', soulsDelta(1, soul))
      })
    },
    onSuccess: (data, { clientId }) => {
      if (data?.queued) return
      if (data?.soul) {
        queryClient.setQueryData(KEY, (old) =>
          (old || []).map((s) =>
            String(s.id) === clientId ? withEntityId(data.soul) : s,
          ),
        )
      }
      invalidate()
    },
    onError: (error, _variables, context) =>
      rollbackOptimistic(queryClient, context, error, 'Could not save that soul.'),
  })

  const updateMutation = useMutation({
    retry: false,
    mutationFn: ({ id, patch, clientId }) =>
      api(`/souls/${enc(id)}`, {
        method: 'PUT',
        body: patch,
        headers: { 'Idempotency-Key': clientId },
      }),
    onMutate: async ({ id, patch }) => {
      const existing = (queryClient.getQueryData(KEY) || []).find(
        (s) => String(s.id) === String(id),
      )
      return beginOptimistic(queryClient, [KEY, ...KPI_PREFIXES], () => {
        queryClient.setQueryData(KEY, (old) =>
          (old || []).map((s) =>
            String(s.id) === String(id) ? { ...s, ...patch } : s,
          ),
        )
        // Tag change moves the abiding sub-count only.
        if (existing && patch.tag !== undefined && patch.tag !== existing.tag) {
          if (existing.tag === 'standing') {
            applyKpiDelta(queryClient, 'souls', (conference, component) => ({
              delta: 0,
              patch: { abiding: Math.max(0, (component.abiding || 0) - 1) },
            }))
          }
          if (patch.tag === 'standing') {
            applyKpiDelta(queryClient, 'souls', (conference, component) => ({
              delta: 0,
              patch: { abiding: (component.abiding || 0) + 1 },
            }))
          }
        }
      })
    },
    onSuccess: (data) => {
      if (data?.queued) return
      invalidate()
    },
    onError: (error, _variables, context) =>
      rollbackOptimistic(queryClient, context, error, 'Could not save those changes.'),
  })

  const removeMutation = useMutation({
    retry: false,
    mutationFn: async (id) => {
      if (isQueued(id)) {
        removeQueued(id)
        return { queuedRemoved: true }
      }
      return api(`/souls/${enc(id)}`, { method: 'DELETE' })
    },
    onMutate: async (id) => {
      const existing = (queryClient.getQueryData(KEY) || []).find(
        (s) => String(s.id) === String(id),
      )
      return beginOptimistic(queryClient, [KEY, ...KPI_PREFIXES], () => {
        queryClient.setQueryData(KEY, (old) =>
          (old || []).filter((s) => String(s.id) !== String(id)),
        )
        applyKpiDelta(queryClient, 'souls', soulsDelta(-1, existing))
      })
    },
    onSuccess: (data) => {
      if (!data?.queuedRemoved) invalidate()
    },
    onError: (error, _variables, context) =>
      rollbackOptimistic(queryClient, context, error, 'Could not delete that record.'),
  })

  return {
    souls: (query.data || []).map(withEntityId),
    loading: query.isLoading,
    error: query.error,
    add: (entry) => addMutation.mutateAsync({ clientId: newClientId(), entry }),
    update: (id, patch) =>
      updateMutation.mutateAsync({ id, patch, clientId: newClientId() }),
    remove: removeMutation.mutateAsync,
  }
}
