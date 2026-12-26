import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './client.js'
import {
  beginOptimistic,
  newClientId,
  rollbackOptimistic,
} from './optimistic.js'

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

// Optimistic check-in: the challenge shows done in the same frame;
// failure rolls back + error toast. Check-in is naturally idempotent
// server-side (doneDates), and carries an Idempotency-Key as well.
export function useChallengeCheckIn() {
  const queryClient = useQueryClient()
  return useMutation({
    retry: false,
    mutationFn: (kind) =>
      api('/challenges/check-in', {
        method: 'POST',
        body: { kind },
        headers: { 'Idempotency-Key': newClientId() },
      }),
    onMutate: async (kind) =>
      beginOptimistic(queryClient, [['challenges']], () => {
        queryClient.setQueriesData({ queryKey: ['challenges'] }, (old) =>
          old?.[kind]
            ? { ...old, [kind]: { ...old[kind], done: true } }
            : old,
        )
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['challenges'] })
    },
    onError: (error, _variables, context) =>
      rollbackOptimistic(queryClient, context, error, 'Could not check in.'),
  })
}
