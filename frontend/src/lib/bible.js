// Pure Bible-progress shaping for the Bible KPI page. Data always
// comes from the real API (canonical books + Admin 2027 ranges);
// nothing is mocked here.

export function nextChapterStatus(current) {
  if (!current) return 'done'
  if (current === 'done') return 'progress'
  return ''
}

export function doneCount(chapters = {}) {
  return Object.values(chapters).filter((status) => status === 'done').length
}

export function bookPercent(book, chapters = {}) {
  if (!book?.chapters) return 0
  return Math.min(100, Math.round((doneCount(chapters) / book.chapters) * 100))
}

export function isBookComplete(book, chapters = {}) {
  return Boolean(book?.chapters) && doneCount(chapters) >= book.chapters
}

// Stats over a book list (the 2027 assignment list by default):
// chapters done/total, books complete/total, percent.
export function bibleStats(progress = {}, books = []) {
  let done = 0
  let inProgress = 0
  let booksComplete = 0
  let totalChapters = 0
  for (const book of books || []) {
    const chapters = progress[book.name] || {}
    const count = doneCount(chapters)
    done += count
    totalChapters += book.chapters || 0
    inProgress += Object.values(chapters).filter((status) => status === 'progress').length
    if (book.chapters && count >= book.chapters) booksComplete += 1
  }
  return {
    done,
    inProgress,
    booksComplete,
    totalChapters,
    totalBooks: (books || []).length,
    percent: totalChapters ? Math.min(100, Math.round((done / totalChapters) * 100)) : 0,
  }
}
