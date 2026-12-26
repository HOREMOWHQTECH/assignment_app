import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './client.js'
import { newClientId, showErrorToast } from './optimistic.js'
import { errorMessage } from './client.js'

export function useDashboard({ event } = {}) {
  const params = new URLSearchParams()
  if (event) params.set('event', event)
  const query = params.toString()

  return useQuery({
    queryKey: ['dashboard', event || ''],
    queryFn: () => api(`/dashboard${query ? `?${query}` : ''}`),
  })
}

// Quick-log streak action: optimistic streak bump, rollback + error
// toast on failure, offline-queued under a stable Idempotency-Key.
export function useQuickLog() {
  const queryClient = useQueryClient()
  return useMutation({
    retry: false,
    mutationFn: (action) =>
      api('/logs', {
        method: 'POST',
        body: { action },
        headers: { 'Idempotency-Key': newClientId() },
      }),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ['dashboard'] })
      const snapshot = queryClient.getQueriesData({ queryKey: ['dashboard'] })
      queryClient.setQueriesData({ queryKey: ['dashboard'] }, (old) =>
        old && typeof old.streak === 'number'
          ? { ...old, streak: Math.max(1, old.streak) }
          : old,
      )
      return { snapshot }
    },
    onSuccess: (data) => {
      if (data?.queued) return
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['logs'] })
    },
    onError: (error, _variables, context) => {
      for (const [queryKey, data] of context?.snapshot || []) {
        queryClient.setQueryData(queryKey, data)
      }
      showErrorToast(errorMessage(error) || 'Could not log that.')
    },
  })
}
