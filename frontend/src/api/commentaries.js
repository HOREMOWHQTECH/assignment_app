import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, apiForm, enc} from './client.js'

const KEY = ['commentaries']
const CATALOG_STALE_TIME_MS = 5 * 60_000
const CATALOG_GC_TIME_MS = 30 * 60_000

export function useCommentaries() {
  return useQuery({
    queryKey: KEY,
    queryFn: async () => (await api('/commentaries')).commentaries,
    staleTime: CATALOG_STALE_TIME_MS,
    gcTime: CATALOG_GC_TIME_MS,
  })
}

export function useCommentarySearch(queryText) {
  const q = (queryText || '').trim()
  return useQuery({
    queryKey: [...KEY, 'search', q],
    queryFn: async () => (await api(`/commentaries/search?q=${encodeURIComponent(q)}`)).results,
    enabled: q.length >= 2,
  })
}

export function useAdminCommentaries() {
  const queryClient = useQueryClient()
  const queryKey = ['admin', 'commentaries']
  const query = useQuery({
    queryKey,
    queryFn: async () => (await api('/admin/commentaries')).commentaries,
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey })
    queryClient.invalidateQueries({ queryKey: KEY })
  }

  const addMutation = useMutation({
    mutationFn: ({ title, author, file }) => {
      const form = new FormData()
      form.append('title', title)
      form.append('author', author)
      if (file) form.append('file', file)
      return apiForm('/admin/commentaries', form)
    },
    onSuccess: invalidate,
  })

  const removeMutation = useMutation({
    mutationFn: (id) => api(`/admin/commentaries/${enc(id)}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  })

  return {
    commentaries: query.data || [],
    loading: query.isLoading,
    addCommentary: addMutation.mutateAsync,
    removeCommentary: removeMutation.mutateAsync,
  }
}
