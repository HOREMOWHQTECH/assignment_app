import { useCallback, useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './client.js'
import { bibleStats, nextChapterStatus } from '../lib/bible.js'
import {
  KPI_PREFIXES,
  applyKpiDelta,
  beginOptimistic,
  invalidateKpi,
  newClientId,
  rollbackOptimistic,
} from './optimistic.js'
import { applyBibleAssignmentDelta, bibleDelta } from '../lib/optimistic.js'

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

  // Optimistic chapter/book marks: progress, assignment milestones,
  // per-conference Bible KPI, dashboard and goal move in the same
  // frame. Failure rolls back + error toast. Offline marks queue
  // under a stable Idempotency-Key (set-state writes, replay-safe)
  // and keep the optimistic state. One mutation scope serializes
  // marks in tap order so rapid taps cannot race the server doc.
  const mutation = useMutation({
    retry: false,
    scope: { id: 'bible-progress' },
    mutationFn: ({ clientId, ...body }) =>
      api('/bible/progress', {
        method: 'POST',
        body,
        headers: { 'Idempotency-Key': clientId },
      }),
    onMutate: async (variables) => {
      const scope = variables.scope || 'bible'
      const cached = queryClient.getQueryData(PROGRESS_KEY)
      const progressMap =
        scope === 'commentary' ? cached?.commentaryProgress : cached?.progress
      const chapters = progressMap?.[variables.book] || {}
      const change =
        variables.completed !== undefined
          ? { book: variables.book, completed: variables.completed }
          : {
              book: variables.book,
              chapterDelta:
                (variables.status === 'done' ? 1 : 0) -
                (chapters[variables.chapter] === 'done' ? 1 : 0),
            }
      return beginOptimistic(
        queryClient,
        [PROGRESS_KEY, BOOKS_KEY, ...KPI_PREFIXES],
        () => {
          queryClient.setQueryData(PROGRESS_KEY, (old) => {
            if (!old) return old
            const field = scope === 'commentary' ? 'commentaryProgress' : 'progress'
            const bookChapters = { ...(old[field]?.[variables.book] || {}) }
            if (variables.completed !== undefined) {
              const total =
                old.assignment?.milestones
                  ?.flatMap((m) => m.books || [])
                  .find((b) => b.name === variables.book)?.chapters ||
                queryClient
                  .getQueryData(BOOKS_KEY)
                  ?.books?.find((b) => b.name === variables.book)?.chapters ||
                0
              for (let ch = 1; ch <= total; ch += 1) {
                if (variables.completed) bookChapters[ch] = 'done'
                else delete bookChapters[ch]
              }
            } else if (variables.status) {
              bookChapters[variables.chapter] = variables.status
            } else {
              delete bookChapters[variables.chapter]
            }
            return {
              ...old,
              [field]: { ...(old[field] || {}), [variables.book]: bookChapters },
              assignment: applyBibleAssignmentDelta(old.assignment, change, scope),
            }
          })
          queryClient.setQueryData(BOOKS_KEY, (old) =>
            old
              ? { ...old, assignment: applyBibleAssignmentDelta(old.assignment, change, scope) }
              : old,
          )
          // Bible ticks move the Bible component; leaders' commentary
          // ticks move the commentary component — both add to the
          // conference percentage in the same frame (optimistic).
          applyKpiDelta(
            queryClient,
            scope === 'commentary' ? 'commentary' : 'bible',
            bibleDelta(change, scope),
          )
        },
      )
    },
    onSuccess: (data) => {
      if (data?.queued) return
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
      invalidateKpi(queryClient)
    },
    onError: (error, _variables, context) =>
      rollbackOptimistic(queryClient, context, error, 'Could not save that Bible progress.'),
  })

  const cycleChapter = useCallback(
    (bookName, chapter, scope = 'bible') => {
      const cached = queryClient.getQueryData(PROGRESS_KEY)
      const current =
        scope === 'commentary'
          ? cached?.commentaryProgress?.[bookName]?.[chapter]
          : cached?.progress?.[bookName]?.[chapter]
      return mutation
        .mutateAsync({
          clientId: newClientId(),
          book: bookName,
          chapter,
          status: nextChapterStatus(current),
          scope,
        })
        .catch(() => {})
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queryClient],
  )

  // Shortcut: mark a whole book completed (all chapters) or unmark it.
  const setBookComplete = useCallback(
    (bookName, completed, scope = 'bible') =>
      mutation
        .mutateAsync({ clientId: newClientId(), book: bookName, completed, scope })
        .catch(() => {}),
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
