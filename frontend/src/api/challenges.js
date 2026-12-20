import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './client.js'

export function useChallenges({ event, audience } = {}) {
  const params = new URLSearchParams()
  if (event) params.set('event', event)
  if (audience) params.set('audience', audience)
  const query = params.toString()

  return useQuery({
    queryKey: ['challenges', event || '', audience || ''],
    queryFn: () => api(`/challenges${query ? `?${query}` : ''}`),
  })
}

export function useChallengeCheckIn() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (kind) => api('/challenges/check-in', { method: 'POST', body: { kind } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['challenges'] })
    },
  })
}
