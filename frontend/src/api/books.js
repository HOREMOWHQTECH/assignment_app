import { useCallback, useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, apiBlob, enc} from './client.js'

export function bookStats(progress, books = []) {
  let completed = 0
  for (const book of books) {
    if (progress[book.id]?.completed) completed += 1
  }
  return { completed }
}

const BOOKS_KEY = ['books', 'all']
const PROGRESS_KEY = ['books', 'progress']
const CATALOG_STALE_TIME_MS = 5 * 60_000
const CATALOG_GC_TIME_MS = 30 * 60_000

export function useBooksQuery() {
  return useQuery({
    queryKey: BOOKS_KEY,
    queryFn: async () => (await api('/books')).books,
    staleTime: CATALOG_STALE_TIME_MS,
    gcTime: CATALOG_GC_TIME_MS,
  })
}

// Library screen: server-side search + audience tab over ALL admin DB
// books (tabs All/General/Women/Ministers/Youth for everyone).
export function useBooksLibrary({ search = '', audience = 'all' } = {}) {
  const params = new URLSearchParams()
  if (search.trim()) params.set('search', search.trim())
  if (audience && audience !== 'all') params.set('audience', audience)
  const query = params.toString()
  return useQuery({
    queryKey: ['books', 'library', search.trim(), audience],
    queryFn: () => api(`/books${query ? `?${query}` : ''}`),
    staleTime: 30_000,
  })
}

export function useAllBooks() {
  const query = useBooksQuery()
  return query.data || []
}

// Covers are real images uploaded by an admin and served by the API. They need
// the auth header, so they are fetched as blobs instead of used as plain URLs.
export function useBookCovers(books) {
  const [covers, setCovers] = useState({})
  const urlsRef = useRef({})

  useEffect(() => {
    let active = true
    for (const book of books) {
      if (!book.coverUrl || urlsRef.current[book.id]) continue
      apiBlob(book.coverUrl)
        .then((blob) => {
          if (!active) return
          const url = URL.createObjectURL(blob)
          urlsRef.current[book.id] = url
          setCovers((current) => ({ ...current, [book.id]: url }))
        })
        .catch(() => {})
    }
    return () => { active = false }
  }, [books])

  useEffect(() => () => {
    Object.values(urlsRef.current).forEach((url) => URL.revokeObjectURL(url))
  }, [])

  return covers
}

// Cleaned structured blocks (backend/lib/book-text-cleaner.js output),
// stored on the Book document. Null until a book has been cleaned.
export function useBookContent(bookId) {
  return useQuery({
    queryKey: ['books', bookId, 'content'],
    queryFn: async () => (await api(`/books/${enc(bookId)}/content`)),
    enabled: Boolean(bookId),
    staleTime: 30 * 60_000,
    gcTime: 60 * 60_000,
    retry: false,
  })
}

export function useBookProgress() {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: PROGRESS_KEY,
    queryFn: async () => (await api('/books/progress')).progress,
  })

  const updateMutation = useMutation({
    mutationFn: ({ bookId, patch }) => api(`/books/${enc(bookId)}/progress`, {
      method: 'PATCH',
      body: patch,
    }),
    onSuccess: (data, variables) => {
      queryClient.setQueryData(PROGRESS_KEY, (old) => ({ ...old, [variables.bookId]: data }))
      queryClient.invalidateQueries({ queryKey: ['reports', 'summary'] })
    },
  })
  const completeMutation = useMutation({
    mutationFn: ({ bookId, completed }) => api(`/books/${enc(bookId)}/complete`, {
      method: 'POST',
      body: { completed },
    }),
    onSuccess: (data, variables) => {
      queryClient.setQueryData(PROGRESS_KEY, (old) => ({ ...old, [variables.bookId]: data }))
      queryClient.invalidateQueries({ queryKey: ['reports', 'summary'] })
    },
  })

  const updateMutateRef = useRef(updateMutation.mutateAsync)
  updateMutateRef.current = updateMutation.mutateAsync
  const completeMutateRef = useRef(completeMutation.mutateAsync)
  completeMutateRef.current = completeMutation.mutateAsync

  // Keep callbacks referentially stable across mutation pending/success transitions
  // so consumer effects depending on `update` never re-trigger in an infinite loop.
  const update = useCallback((bookId, patch) => updateMutateRef.current({ bookId, patch }), [])
  const markCompleted = useCallback((bookId, completed = true) => completeMutateRef.current({ bookId, completed }), [])

  return {
    progress: query.data || {},
    loading: query.isLoading,
    update,
    markCompleted,
  }
}

export function useHighlights(bookId) {
  const queryClient = useQueryClient()
  const queryKey = ['books', bookId, 'highlights']
  const query = useQuery({
    queryKey,
    queryFn: async () => (await api(`/books/${enc(bookId)}/highlights`)).highlights,
    enabled: Boolean(bookId),
  })

  const addMutation = useMutation({
    mutationFn: (highlight) => api(`/books/${enc(bookId)}/highlights`, { method: 'POST', body: highlight }),
    onSuccess: (data) => queryClient.setQueryData(queryKey, data.highlights),
  })
  const removeMutation = useMutation({
    mutationFn: (index) => api(`/books/${enc(bookId)}/highlights/${enc(index)}`, { method: 'DELETE' }),
    onSuccess: (data) => queryClient.setQueryData(queryKey, data.highlights),
  })

  return {
    highlights: query.data || [],
    loading: query.isLoading,
    add: addMutation.mutateAsync,
    remove: removeMutation.mutateAsync,
  }
}
