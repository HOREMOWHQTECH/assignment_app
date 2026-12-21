import { PAGE_CLASSES } from '../hooks/usePagination.js'
import { parseInlineRuns } from '../data/bookData.js'
import { useBibleVerse } from '../api/bibleStudy.js'

/**
 * Splits `text` into segments wrapped by any of `quotes` (saved highlights).
 * Each quote is `{ quote, index }`; matched segments carry the highlight index
 * so clicking a mark can remove it.
 */
export function splitMarked(text, quotes = [], scriptureRefs = []) {
  let segments = [{ text: String(text ?? ''), mark: -1, ref: false }]
  for (const entry of quotes) {
    const q = typeof entry === 'string' ? entry : entry?.quote
    const markIndex = typeof entry === 'string' ? -1 : entry?.index ?? -1
    if (!q || q.length <= 3) continue
    const next = []
    for (const seg of segments) {
      if (seg.mark !== -1 || seg.ref || !seg.text) {
        next.push(seg)
        continue
      }
      const at = seg.text.indexOf(q)
      if (at === -1) {
        next.push(seg)
        continue
      }
      if (at > 0) next.push({ text: seg.text.slice(0, at), mark: -1, ref: false })
      next.push({ text: q, mark: markIndex, ref: false })
      const rest = seg.text.slice(at + q.length)
      if (rest) next.push({ text: rest, mark: -1, ref: false })
    }
    segments = next
  }
  // Scripture citations render bold like study-Bible cross references.
  for (const ref of scriptureRefs) {
    if (!ref) continue
    const lowerRef = ref.toLowerCase()
    const next = []
    for (const seg of segments) {
      if (seg.mark !== -1 || seg.ref || !seg.text) {
        next.push(seg)
        continue
      }
      const at = seg.text.toLowerCase().indexOf(lowerRef)
      if (at === -1) {
        next.push(seg)
        continue
      }
      if (at > 0) next.push({ text: seg.text.slice(0, at), mark: -1, ref: false })
      next.push({ text: seg.text.slice(at, at + ref.length), mark: -1, ref: true })
      const rest = seg.text.slice(at + ref.length)
      if (rest) next.push({ text: rest, mark: -1, ref: false })
    }
    segments = next
  }
  return segments
}

function MarkedText({ text, quotes, scriptureRefs, onRemoveHighlight }) {
  return splitMarked(text, quotes, scriptureRefs).map((seg, i) =>
    seg.ref ? (
      <strong key={i} className="scripture-ref">
        {seg.text}
      </strong>
    ) : seg.mark !== -1 ? (
      <mark
        key={i}
        data-hl={seg.mark}
        title="Saved highlight — click to remove"
        onClick={onRemoveHighlight ? (e) => { e.stopPropagation(); onRemoveHighlight(seg.mark) } : undefined}
        style={onRemoveHighlight ? { cursor: 'pointer' } : undefined}
      >
        {seg.text}
      </mark>
    ) : (
      <span key={i}>{seg.text}</span>
    ),
  )
}

function renderInlineRuns(runs, quotes, onRemoveHighlight, scriptureRefs = []) {
  return runs.map((run, idx) => {
    const key = `r${idx}`
    if (run.bold && run.italic) {
      return (
        <strong key={key}>
          <em>
            <MarkedText text={run.text} quotes={quotes} scriptureRefs={scriptureRefs} onRemoveHighlight={onRemoveHighlight} />
          </em>
        </strong>
      )
    }
    if (run.bold) {
      return (
        <strong key={key}>
          <MarkedText text={run.text} quotes={quotes} scriptureRefs={scriptureRefs} onRemoveHighlight={onRemoveHighlight} />
        </strong>
      )
    }
    if (run.italic) {
      return (
        <em key={key}>
          <MarkedText text={run.text} quotes={quotes} scriptureRefs={scriptureRefs} onRemoveHighlight={onRemoveHighlight} />
        </em>
      )
    }
    return <MarkedText key={key} text={run.text} quotes={quotes} scriptureRefs={scriptureRefs} onRemoveHighlight={onRemoveHighlight} />
  })
}

function normalizeForCompare(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Renders a detected scripture citation as a styled verse block: bold reference
 * label, then each verse numbered and set in italic — like a study Bible.
 * Suppressed when the book already quotes the same passage inline, so the
 * text never appears twice in a row.
 */
function ScriptureVerseBlock({ reference, contextText }) {
  const { data, isLoading, isError } = useBibleVerse(reference)

  const alreadyQuoted = (() => {
    if (!data?.verses?.length || !contextText) return false
    const verseText = normalizeForCompare(data.verses.map((v) => v.text).join(' '))
    const needle = verseText.split(' ').slice(0, 8).join(' ')
    if (needle.length < 15) return false
    return ` ${normalizeForCompare(contextText)} `.includes(` ${needle} `)
  })()

  if (alreadyQuoted) return null

  if (isLoading) {
    return (
      <div
        className="scripture-block my-5 rounded-xl border border-ink/15 bg-ink/[0.03] px-4 py-3.5"
        aria-busy="true"
        aria-label={`Loading ${reference}`}
      >
        <p className="text-[10px] font-bold uppercase tracking-[0.22em] opacity-60">{reference}</p>
        <div className="mt-2.5 space-y-1.5">
          <div className="sk sk-line w-[92%]" />
          <div className="sk sk-line w-[74%]" />
        </div>
      </div>
    )
  }

  if (isError || !data?.verses?.length) {
    return (
      <p className="my-4 text-[11px] italic opacity-55">
        <strong className="font-semibold not-italic">{reference}</strong>
        {' — scripture text unavailable'}
      </p>
    )
  }

  return (
    <aside
      className="scripture-block my-5 rounded-xl border border-accent/30 bg-accent-soft/50 px-4 py-3.5"
      aria-label={`Scripture: ${data.reference}`}
    >
      <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-accent">
        {data.reference}
      </p>
      <div className="mt-2 space-y-1.5">
        {data.verses.map((v, vi) => (
          <p key={`${v.verse}-${vi}`} className="font-book text-[0.92em] italic leading-relaxed">
            <sup className="mr-1.5 font-bold not-italic text-accent">{v.verse}</sup>
            {v.text}
          </p>
        ))}
      </div>
    </aside>
  )
}

/**
 * Renders a paginated page's typed blocks (chapter header, headings, scene
 * breaks, front matter, paragraphs, quotes) with the exact classes used by
 * the measuring container so the layout matches 1:1.
 */
export default function BookBlocks({ blocks = [], quoteBorder = 'border-ink/30', quotes = [], onRemoveHighlight }) {
  return blocks.map((block, idx) => {
    if (block.type === 'chapter-header') {
      return (
        <header key={idx} className={PAGE_CLASSES.chapterHeader}>
          <p className={PAGE_CLASSES.chapterLabel}>Chapter {block.chapterNumber}</p>
          <h1 className={PAGE_CLASSES.chapterTitle}>{block.title}</h1>
          <div className={PAGE_CLASSES.chapterDivider} aria-hidden="true">
            <span className="h-px flex-1 bg-current" />
            <span className="text-xs">&#10022;</span>
            <span className="h-px flex-1 bg-current" />
          </div>
        </header>
      )
    }

    if (block.type === 'h2') {
      return (
        <h2 key={idx} className={PAGE_CLASSES.h2}>
          {block.text}
        </h2>
      )
    }

    if (block.type === 'h3') {
      return (
        <h3 key={idx} className={PAGE_CLASSES.h3}>
          {block.text}
        </h3>
      )
    }

    if (block.type === 'scene-break') {
      return (
        <div key={idx} className={PAGE_CLASSES.sceneBreak} aria-label="Scene break">
          * * *
        </div>
      )
    }

    if (block.type === 'title-page') {
      return (
        <div key={idx} className={PAGE_CLASSES.titlePage}>
          <h2 className={PAGE_CLASSES.titlePageTitle}>{block.title}</h2>
          {block.subtitle && <p className={PAGE_CLASSES.titlePageSubtitle}>{block.subtitle}</p>}
          {block.author && <p className={PAGE_CLASSES.titlePageAuthor}>{block.author}</p>}
          {block.dedication && <p className={PAGE_CLASSES.titlePageDedication}>{block.dedication}</p>}
        </div>
      )
    }

    if (block.type === 'imprint') {
      return (
        <div key={idx} className={PAGE_CLASSES.imprint}>
          {(block.lines || []).map((line, li) =>
            line ? (
              <p key={li} className={PAGE_CLASSES.imprintLine}>{line}</p>
            ) : (
              <div key={li} className={PAGE_CLASSES.imprintGap} aria-hidden="true" />
            ),
          )}
        </div>
      )
    }

    if (block.type === 'imprint-line') {
      return <p key={idx} className={PAGE_CLASSES.imprintLine}>{block.text}</p>
    }

    if (block.type === 'epigraph') {
      const epiRuns = block.runs || parseInlineRuns(block.text)
      return (
        <blockquote key={idx} className={PAGE_CLASSES.epigraph}>
          {renderInlineRuns(epiRuns, quotes, onRemoveHighlight, block.scriptureRefs)}
        </blockquote>
      )
    }

    if (block.type === 'scripture') {
      return <ScriptureVerseBlock key={idx} reference={block.ref} contextText={block.contextText} />
    }

    const runs = block.runs || parseInlineRuns(block.text)

    if (block.type === 'blockquote') {
      return (
        <blockquote
          key={idx}
          className={`italic pl-6 border-l-2 ${quoteBorder} my-4 text-left`}
        >
          {renderInlineRuns(runs, quotes, onRemoveHighlight, block.scriptureRefs)}
        </blockquote>
      )
    }

    const indentCls =
      block.noIndent || block.isContinuation ? PAGE_CLASSES.pNoIndent : PAGE_CLASSES.pIndent
    const dropCapCls =
      block.isDropCap && !block.isContinuation ? PAGE_CLASSES.pDropCap : ''
    const justifyCls = block.justify ? PAGE_CLASSES.pJustify : ''
    const justifyLastCls = block.isSplitPrefix ? PAGE_CLASSES.pJustifyLast : ''

    return (
      <p
        key={idx}
        className={[PAGE_CLASSES.pBase, indentCls, dropCapCls, justifyCls, justifyLastCls]
          .filter(Boolean)
          .join(' ')}
      >
        {renderInlineRuns(runs, quotes, onRemoveHighlight, block.scriptureRefs)}
      </p>
    )
  })
}

/** Renders a plain-text page (remote PDF pages) with saved highlights marked. */
export function MarkedPageText({ text, quotes, onRemoveHighlight }) {
  return (
    <div className="whitespace-pre-wrap break-words">
      <MarkedText text={text} quotes={quotes} onRemoveHighlight={onRemoveHighlight} />
    </div>
  )
}
