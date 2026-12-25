import { normalizeAudiences } from './books.js'

export function serializeUserEntry(entry) {
  if (!entry) return null
  const data = typeof entry.toObject === 'function' ? entry.toObject() : entry
  return { ...data, id: String(data._id ?? data.id) }
}

export function serializeBook(book) {
  if (!book) return null
  const data = typeof book.toObject === 'function' ? book.toObject() : book
  return {
    id: data.id,
    title: data.title,
    author: data.author,
    // Missing/empty audiences serialize as General; legacy spellings
    // (ministers/woman) canonicalize. Cover/author are the real stored ones.
    audiences: normalizeAudiences(data.audiences),
    custom: Boolean(data.custom),
    pdf: Boolean(data.pdf),
    pages: data.pages || 0,
    fileUrl: data.pdf ? `/books/${data.id}/file` : undefined,
    coverUrl: data.coverFileId ? `/books/${data.id}/cover` : undefined,
    createdAt: data.createdAt,
  }
}

export function serializeCommentary(commentary) {
  if (!commentary) return null
  const data = typeof commentary.toObject === 'function' ? commentary.toObject() : commentary
  return {
    id: data.id,
    title: data.title,
    author: data.author,
    audiences: data.audiences?.length ? data.audiences : ['general'],
    custom: Boolean(data.custom),
    pdf: Boolean(data.pdf),
    pages: data.pages || 0,
    searchable: Boolean(data.searchable),
    fileUrl: data.pdf ? `/commentaries/${data.id}/file` : undefined,
    createdAt: data.createdAt,
  }
}

export function serializeBibleBook(book) {
  if (!book) return null
  const data = typeof book.toObject === 'function' ? book.toObject() : book
  return {
    id: data.id,
    name: data.name,
    chapters: data.chapters,
    testament: data.testament,
    custom: Boolean(data.custom),
  }
}
