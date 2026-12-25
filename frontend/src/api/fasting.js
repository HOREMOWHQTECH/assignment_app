import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, withEntityId, enc} from './client.js'

const KEY = ['fasting', 'entries']

export function useFastingEntries() {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: KEY,
    queryFn: async () => (await api('/fasting/entries')).entries.map(withEntityId),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: KEY })
    queryClient.invalidateQueries({ queryKey: ['reports', 'summary'] })
  }

  const addMutation = useMutation({
    mutationFn: (entry) => api('/fasting/entries', { method: 'POST', body: entry }),
    onSuccess: invalidate,
  })
  const removeMutation = useMutation({
    mutationFn: (id) => api(`/fasting/entries/${enc(id)}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  })

  return {
    entries: (query.data || []).map(withEntityId),
    loading: query.isLoading,
    error: query.error,
    add: addMutation.mutateAsync,
    remove: removeMutation.mutateAsync,
  }
}
