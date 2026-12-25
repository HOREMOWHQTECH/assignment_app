import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, withEntityId, enc } from './client.js'

const KEY = ['messages']

export function useMessages() {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: KEY,
    queryFn: () => api('/messages'),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: KEY })
    queryClient.invalidateQueries({ queryKey: ['reports', 'summary'] })
    queryClient.invalidateQueries({ queryKey: ['dashboard'] })
  }

  const addMutation = useMutation({
    mutationFn: (entry) => api('/messages', { method: 'POST', body: entry }),
    onSuccess: invalidate,
  })
  const removeMutation = useMutation({
    mutationFn: (id) => api(`/messages/${enc(id)}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  })

  return {
    entries: (query.data?.entries || []).map(withEntityId),
    summary: query.data?.summary || null,
    loading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
    add: addMutation.mutateAsync,
    adding: addMutation.isPending,
    remove: removeMutation.mutateAsync,
  }
}
