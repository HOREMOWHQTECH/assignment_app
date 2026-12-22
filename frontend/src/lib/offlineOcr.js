// Helpers for scanned paper assignment forms.
//
// OCR runs in the browser (see Overseer page, tesseract.js). The parser
// below is deliberately conservative: it only pre-fills fields it can
// find near their printed labels, and the overseer always reviews/edits
// before anything is applied. Handwriting OCR is unreliable — printed
// digits near the labels work best.

const MONTHS = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
}

function numAfter(text, labelRe) {
  const m = text.match(labelRe)
  if (!m) return ''
  return String(Number(m[1]))
}

export function parseOfflineText(rawText = '') {
  const text = String(rawText).replace(/\r\n/g, '\n')

  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] || ''

  let month = ''
  const numericMonth = text.match(/(\d{4})[-/](1[0-2]|0?[1-9])(?!\d)/)
  const namedMonth = text.match(/(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{4})/i)
  if (numericMonth) {
    month = `${numericMonth[1]}-${String(Number(numericMonth[2])).padStart(2, '0')}`
  } else if (namedMonth) {
    month = `${namedMonth[2]}-${String(MONTHS[namedMonth[1].toLowerCase()]).padStart(2, '0')}`
  }

  const messages = numAfter(text, /messages?\b[^0-9]{0,24}?(\d{1,3})\b/i)
  const soulsWon = numAfter(text, /souls?\s*(?:won)?\b[^0-9]{0,24}?(\d{1,3})\b/i)
  const fastingDays = numAfter(text, /fast(?:ing)?\s*(?:days?)?\b[^0-9]{0,24}?(\d{1,2})\b/i)
  const bibleChapters = numAfter(text, /(?:bible\s*)?chapters?\s*(?:read)?\b[^0-9]{0,24}?(\d{1,4})\b/i)

  let prayerMinutes = ''
  const prayerHours = text.match(/prayer[^\d]{0,30}?(\d{1,4})\s*(?:hours?|hrs?|h)\b(?:[^\d]{0,16}?(\d{1,2})\s*(?:minutes?|mins?|m)\b)?/i)
  const prayerMins = text.match(/prayer(?:\s*time)?\b[^0-9]{0,24}?(\d{1,5})\s*(?:minutes?|mins?)\b/i)
  if (prayerHours) {
    prayerMinutes = String(Number(prayerHours[1]) * 60 + (prayerHours[2] ? Number(prayerHours[2]) : 0))
  } else if (prayerMins) {
    prayerMinutes = String(Number(prayerMins[1]))
  }

  const bibleBookMatch = text.match(/(?:bible\s*book|book\s*read)\s*[:\-]?\s*([A-Za-z][A-Za-z ]{2,28})/i)
  const bibleBook = bibleBookMatch ? bibleBookMatch[1].trim().replace(/\s+\d+.*$/, '') : ''

  return { email, month, messages, soulsWon, fastingDays, bibleChapters, bibleBook, prayerMinutes }
}

export default parseOfflineText
