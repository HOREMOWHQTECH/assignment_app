// Pure speech-text helpers for the book audio reader. No DOM access here so
// every rule is unit-testable: cleaning extracted PDF text, splitting it
// into utterances browsers will actually finish, ordering raw PDF text
// items, and picking a voice once the browser's async voice list arrives.

const ABBREVIATIONS = [
  'mr', 'mrs', 'ms', 'dr', 'st', 'rev', 'hon', 'prof', 'sr', 'jr', 'vs',
  'etc', 'e.g', 'i.e', 'gen', 'exod', 'lev', 'num', 'deut', 'josh', 'judg',
  'ps', 'prov', 'eccl', 'isa', 'jer', 'ezek', 'dan', 'matt', 'mk', 'lk',
  'jn', 'rom', 'cor', 'gal', 'eph', 'phil', 'col', 'thess', 'tim', 'heb',
  'jas', 'pet', 'no', 'vol', 'pp', 'fig', 'approx', 'dept', 'govt',
]
const ABBREV_RE = new RegExp(`\\b(${ABBREVIATIONS.join('|').replace(/\./g, '\\.')})\\.`, 'gi')

// Clean one extracted page for listening: drop the printed page number and
// a repeated running title, rejoin words split by end-of-line hyphens, and
// turn furniture (rules, dot leaders, URLs) into pauses instead of noise.
export function cleanSpeechText(text, { title = '', page = 0 } = {}) {
  const titleKey = String(title || '').trim().toLowerCase().replace(/\s+/g, ' ')
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n')
  const kept = []
  lines.forEach((raw, index) => {
    const line = raw.replace(/\s+/g, ' ').trim()
    if (!line) return
    const edge = index <= 1 || index >= lines.length - 2
    // Standalone printed page number (arabic or roman) at a page edge.
    if (edge && (/^\d{1,4}$/.test(line) || /^[ivxlcdm]{1,7}$/i.test(line))) return
    if (page && edge && line === String(page)) return
    // Running head repeating the book title at a page edge.
    if (edge && titleKey && line.toLowerCase() === titleKey) return
    // Pure rule / dot-leader furniture.
    if (/^[-_=.*•·\s]{3,}$/.test(line)) return
    kept.push(line)
  })
  return kept
    .join(' ')
    // Word split across lines by a hyphen: "salva- tion" -> "salvation".
    // Only when both sides are lowercase letters, so real hyphenated
    // compounds at a line break keep their hyphen sound.
    .replace(/([a-z])-\s+([a-z])/g, '$1$2')
    .replace(/https?:\/\/\S+|www\.\S+/gi, ' ')
    .replace(/\S+@\S+\.\S+/g, ' ')
    .replace(/\s+&\s+/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim()
}

function protect(text) {
  const saved = []
  const stash = (match) => {
    saved.push(match)
    return `\u0001${saved.length - 1}\u0002`
  }
  const out = text
    // Decimals and verse/chapter numbers: 1.5, 3.16 stay one token.
    .replace(/\d+\.\d+/g, stash)
    // Known abbreviations keep their full stop without ending a sentence.
    .replace(ABBREV_RE, stash)
    // Initials: "A. B. Smith" is not three sentences.
    .replace(/\b[A-Z]\./g, stash)
    // Ellipsis is a pause, not three sentence ends.
    .replace(/\.\.\.+|…/g, stash)
  return { out, saved }
}

function restore(text, saved) {
  return text.replace(/\u0001(\d+)\u0002/g, (_, i) => saved[Number(i)] ?? '')
}

function splitLong(piece, max) {
  if (piece.length <= max) return [piece]
  const parts = []
  let rest = piece
  while (rest.length > max) {
    const window = rest.slice(0, max + 1)
    // Prefer a clause boundary, then a word boundary; never cut a word
    // unless a single word is longer than the whole budget.
    let cut = Math.max(
      window.lastIndexOf(', '),
      window.lastIndexOf('; '),
      window.lastIndexOf(': '),
      window.lastIndexOf(' — '),
      window.lastIndexOf(' – '),
    )
    if (cut < max * 0.4) cut = window.lastIndexOf(' ')
    if (cut <= 0) cut = max
    else cut += 1
    parts.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) parts.push(rest)
  return parts.filter(Boolean)
}

/**
 * Split page text into ordered utterances of at most `max` characters.
 * Chrome silently stops very long utterances (~15s) and Safari truncates
 * them, so no chunk may exceed the budget — long sentences are split at
 * clause/word boundaries instead of being queued whole. No text is
 * dropped or reordered: joining the chunks reproduces the cleaned input.
 */
export function chunkSpeechText(text, max = 160) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const budget = Math.max(40, Number(max) || 160)
  const { out, saved } = protect(clean)
  const sentences = out.match(/[^.!?]+[.!?]+["'”’)\]]*|[^.!?]+$/g) || [out]
  const chunks = []
  let buf = ''
  const flush = () => {
    if (buf.trim()) chunks.push(restore(buf.trim(), saved))
    buf = ''
  }
  for (const sentence of sentences) {
    for (const piece of splitLong(sentence.trim(), budget)) {
      if (!piece) continue
      if (buf && buf.length + 1 + piece.length > budget) flush()
      buf = buf ? `${buf} ${piece}` : piece
    }
  }
  flush()
  return chunks
}

/**
 * Order raw PDF.js text items into reading order. Two-column pages must
 * read down the left column, then down the right — sorting every line by
 * y across the whole page interleaves the columns into nonsense. A
 * column split is only used when a clear vertical gutter exists.
 */
export function orderTextItems(items) {
  const rows = (items || [])
    .filter((item) => item && typeof item.str === 'string' && item.str.trim())
    .map((item) => {
      const tr = item.transform || [1, 0, 0, 1, 0, 0]
      const h = Math.abs(Number(item.height) || Number(tr[3]) || Number(tr[0]) || 10)
      return {
        str: item.str,
        x: Number(tr[4]) || 0,
        y: Number(tr[5]) || 0,
        w: Math.max(0, Number(item.width) || 0),
        h,
      }
    })
  if (!rows.length) return ''

  const minX = Math.min(...rows.map((r) => r.x))
  const maxX = Math.max(...rows.map((r) => r.x + r.w))
  const mid = (minX + maxX) / 2
  const crossing = rows.filter((r) => r.x < mid - 12 && r.x + r.w > mid + 12)
  const left = rows.filter((r) => r.x + r.w <= mid + 12)
  const right = rows.filter((r) => r.x >= mid - 12)
  const twoColumn =
    rows.length >= 12 &&
    crossing.length <= Math.max(2, rows.length * 0.08) &&
    left.length >= rows.length * 0.25 &&
    right.length >= rows.length * 0.25

  const renderColumn = (column) => {
    const lines = []
    const sorted = [...column].sort((a, b) => (Math.abs(a.y - b.y) > 2 ? b.y - a.y : a.x - b.x))
    for (const item of sorted) {
      let line = lines.find((l) => Math.abs(l.y - item.y) <= Math.max(2, l.h * 0.45))
      if (!line) {
        line = { y: item.y, h: item.h, parts: [] }
        lines.push(line)
      }
      line.parts.push(item)
      line.h = Math.max(line.h, item.h)
    }
    lines.sort((a, b) => b.y - a.y)
    return lines
      .map((line) => {
        line.parts.sort((a, b) => a.x - b.x)
        let text = ''
        let lastEnd = null
        for (const part of line.parts) {
          if (lastEnd !== null && !/\s$/.test(text) && !/^\s/.test(part.str)) {
            // Real advance width, not a character-count guess: a visible
            // gap means a word space, a kerned split means none.
            if (part.x - lastEnd > Math.max(1.5, line.h * 0.18)) text += ' '
          }
          text += part.str
          lastEnd = part.x + (part.w || part.str.length * line.h * 0.45)
        }
        return text.replace(/\s+/g, ' ').trim()
      })
      .filter(Boolean)
      .join('\n')
  }

  if (!twoColumn) return renderColumn(rows)
  const leftIds = new Set(left)
  const head = crossing.filter((r) => r.y >= Math.max(...left.map((l) => l.y), ...right.map((l) => l.y)) - 2)
  const headIds = new Set(head)
  const parts = []
  if (head.length) parts.push(renderColumn(head))
  parts.push(renderColumn(left.filter((r) => !headIds.has(r))))
  parts.push(renderColumn(right.filter((r) => !leftIds.has(r) && !headIds.has(r))))
  return parts.filter(Boolean).join('\n')
}

/**
 * Pick the voice to speak with. A saved voice wins; otherwise prefer
 * Nigerian English, then British, then American, then any English voice,
 * then the browser default. Returns null when the (async) voice list has
 * not loaded yet — callers still set utterance.lang so pronunciation does
 * not fall back to the device locale.
 */
export function pickVoice(voices, savedURI = '') {
  const list = Array.isArray(voices) ? voices : []
  if (!list.length) return null
  if (savedURI) {
    const saved = list.find((v) => v.voiceURI === savedURI)
    if (saved) return saved
  }
  const lang = (v) => String(v.lang || '').toLowerCase().replace('_', '-')
  return (
    list.find((v) => lang(v) === 'en-ng') ||
    list.find((v) => lang(v) === 'en-gb') ||
    list.find((v) => lang(v) === 'en-us') ||
    list.find((v) => lang(v).startsWith('en')) ||
    list.find((v) => v.default) ||
    list[0]
  )
}

export function speechLang(voice) {
  const lang = String(voice?.lang || '').trim()
  return lang || 'en-NG'
}
