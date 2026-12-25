import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './client.js'

export function useDashboard({ event } = {}) {
  const params = new URLSearchParams()
  if (event) params.set('event', event)
  const query = params.toString()

  return useQuery({
    queryKey: ['dashboard', event || ''],
    queryFn: () => api(`/dashboard${query ? `?${query}` : ''}`),
  })
}

export function useQuickLog() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (action) => api('/logs', { method: 'POST', body: { action } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['logs'] })
    },
  })
}
