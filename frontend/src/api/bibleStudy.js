import { useCallback, useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './client.js'
import { bibleStats, nextChapterStatus } from '../lib/bible.js'

export { bibleStats }

const BOOKS_KEY = ['bible', 'books']
const PROGRESS_KEY = ['bible', 'progress']

function useBibleBooksQuery() {
  return useQuery({
    queryKey: BOOKS_KEY,
    // Canonical 66 books + custom, plus the Admin 2027 assignment
    // (ranges/milestones, gender-filtered) from the backend.
    queryFn: async () => {
      const data = await api('/bible/books')
      return { books: data.books || [], assignment: data.assignment || null }
    },
  })
}

export function useBibleBooks() {
  return useBibleBooksQuery().data?.books || []
}

export function useBibleAssignment() {
  const query = useBibleBooksQuery()
  return { assignment: query.data?.assignment || null, loading: query.isLoading }
}

/** Fetches scripture text for a reference like "John 3:16" (cached server-side). */
export function useBibleVerse(reference, enabled = true) {
  return useQuery({
    queryKey: ['bible', 'verse', reference],
    queryFn: async () =>
      api(`/bible/verse?ref=${encodeURIComponent(reference)}`),
    enabled: enabled && Boolean(reference),
    staleTime: 24 * 60 * 60 * 1000,
    gcTime: 24 * 60 * 60 * 1000,
    retry: 1,
  })
}

export function useBibleProgress() {
  const queryClient = useQueryClient()
  const books = useBibleBooks()
  const query = useQuery({
    queryKey: PROGRESS_KEY,
    queryFn: async () => {
      const data = await api('/bible/progress')
      return {
        progress: data.progress || {},
        commentaryProgress: data.commentaryProgress || {},
        recent: data.recent || [],
        assignment: data.assignment || null,
      }
    },
  })

  const mutation = useMutation({
    mutationFn: (body) => api('/bible/progress', { method: 'POST', body }),
    onSuccess: (data) => {
      queryClient.setQueryData(PROGRESS_KEY, (old) => ({
        progress: data.progress,
        commentaryProgress: data.commentaryProgress || old?.commentaryProgress || {},
        recent: data.recent || old?.recent || [],
        assignment: data.assignment || old?.assignment || null,
      }))
      if (data.assignment) {
        queryClient.setQueryData(BOOKS_KEY, (old) =>
          old ? { ...old, assignment: data.assignment } : old,
        )
      }
      // Bible % counts in the dashboard hero/conferences and the
      // detail-page KPI cards: refetch both after every mark/unmark.
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['reports', 'summary'] })
    },
  })

  const cycleChapter = useCallback(
    (bookName, chapter, scope = 'bible') => {
      const cached = queryClient.getQueryData(PROGRESS_KEY)
      const current =
        scope === 'commentary'
          ? cached?.commentaryProgress?.[bookName]?.[chapter]
          : cached?.progress?.[bookName]?.[chapter]
      return mutation.mutateAsync({
        book: bookName,
        chapter,
        status: nextChapterStatus(current),
        scope,
      })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queryClient],
  )

  // Shortcut: mark a whole book completed (all chapters) or unmark it.
  const setBookComplete = useCallback(
    (bookName, completed, scope = 'bible') =>
      mutation.mutateAsync({ book: bookName, completed, scope }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queryClient],
  )

  const progress = query.data?.progress || {}
  const commentaryProgress = query.data?.commentaryProgress || {}
  const recent = query.data?.recent || []
  return {
    progress,
    commentaryProgress,
    recent,
    assignment: query.data?.assignment || null,
    loading: query.isLoading,
    saving: mutation.isPending,
    cycleChapter,
    setBookComplete,
    stats: useMemo(() => bibleStats(progress, books), [progress, books]),
  }
}
