import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, apiForm } from './client.js'

export function useOverseerMembers(search = '') {
  return useQuery({
    queryKey: ['overseer', 'members', search],
    queryFn: async () => api(`/overseer/members${search ? `?q=${encodeURIComponent(search)}` : ''}`),
    staleTime: 30_000,
  })
}

export function useOfflineSubmissions() {
  return useQuery({
    queryKey: ['overseer', 'offline-submissions'],
    queryFn: async () => (await api('/overseer/offline-submissions')).submissions,
    staleTime: 30_000,
  })
}

export function useSubmitOffline() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (formData) => apiForm('/overseer/offline-submissions', formData, {
      headers: {
        'Idempotency-Key': `offline-${formData.get('memberId') || ''}-${formData.get('month') || ''}`,
      },
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['overseer', 'members'] })
      queryClient.invalidateQueries({ queryKey: ['overseer', 'offline-submissions'] })
    },
  })
}
