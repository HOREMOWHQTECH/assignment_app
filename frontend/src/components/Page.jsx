import { PAGE_CLASSES, PAGE_PAD } from '../hooks/usePagination.js'
import BookBlocks from './BookBlocks.jsx'

export const BOOK_THEMES = {
  paper: {
    id: 'paper',
    label: 'Paper',
    surface: 'bg-paper text-ink',
    border: 'border-ink/15',
    quoteBorder: 'border-ink/30',
    grain: 'book-paper-grain',
    skeletonBar: 'bg-ink/10 book-sk',
    controlSurface: 'bg-paper/95 text-ink border-ink/15',
    buttonHover: 'hover:bg-ink/5',
    activePill: 'bg-ink text-paper',
    progressTrack: 'bg-ink/10',
    progressFill: 'bg-ink/70',
    spineShadow: 'book-spine-shadow',
    gutterLeft: 'book-gutter-left',
    gutterRight: 'book-gutter-right',
    edgeLeft: 'book-edge-left',
    edgeRight: 'book-edge-right',
    isNight: false,
  },
  sepia: {
    id: 'sepia',
    label: 'Sepia',
    surface: 'bg-sepia text-ink',
    border: 'border-ink/15',
    quoteBorder: 'border-ink/30',
    grain: 'book-paper-grain',
    skeletonBar: 'bg-ink/10 book-sk',
    controlSurface: 'bg-sepia/95 text-ink border-ink/15',
    buttonHover: 'hover:bg-ink/5',
    activePill: 'bg-ink text-sepia',
    progressTrack: 'bg-ink/10',
    progressFill: 'bg-ink/75',
    spineShadow: 'book-spine-shadow',
    gutterLeft: 'book-gutter-left',
    gutterRight: 'book-gutter-right',
    edgeLeft: 'book-edge-left',
    edgeRight: 'book-edge-right',
    isNight: false,
  },
  night: {
    id: 'night',
    label: 'Night',
    surface: 'bg-night text-[#DDD7CA]',
    border: 'border-white/10',
    quoteBorder: 'border-[#DDD7CA]/30',
    grain: 'book-paper-grain-night',
    skeletonBar: 'bg-white/10 book-sk book-sk-night',
    controlSurface: 'bg-night/95 text-[#DDD7CA] border-white/15',
    buttonHover: 'hover:bg-white/10',
    activePill: 'bg-[#DDD7CA] text-night',
    progressTrack: 'bg-white/10',
    progressFill: 'bg-[#DDD7CA]/75',
    spineShadow: 'book-spine-shadow-night',
    gutterLeft: 'book-gutter-left-night',
    gutterRight: 'book-gutter-right-night',
    edgeLeft: 'book-edge-left-night',
    edgeRight: 'book-edge-right-night',
    isNight: true,
  },
}

function PageSkeletonBody({ themeConfig, label = 'Loading page…', showChapterHeading = false }) {
  const bar = themeConfig.skeletonBar
  return (
    <div className="w-full max-w-[34rem] mx-auto space-y-5 pt-2" aria-busy="true" aria-label={label}>
      {showChapterHeading && (
        <div className="flex flex-col items-center gap-3 pt-4 pb-4">
          <div className={`h-3 w-24 ${bar}`} />
          <div className={`h-7 w-3/4 ${bar}`} />
          <div className={`h-px w-24 opacity-60 ${bar}`} />
        </div>
      )}

      {/* Simulated indented book paragraphs */}
      <div className="space-y-2.5">
        <div className={`h-3.5 w-[92%] ml-[1.5em] ${bar}`} />
        <div className={`h-3.5 w-full ${bar}`} />
        <div className={`h-3.5 w-[97%] ${bar}`} />
        <div className={`h-3.5 w-[94%] ${bar}`} />
        <div className={`h-3.5 w-[68%] ${bar}`} />
      </div>

      <div className="space-y-2.5">
        <div className={`h-3.5 w-[91%] ml-[1.5em] ${bar}`} />
        <div className={`h-3.5 w-full ${bar}`} />
        <div className={`h-3.5 w-[98%] ${bar}`} />
        <div className={`h-3.5 w-[86%] ${bar}`} />
      </div>

      <div className="space-y-2.5 hidden sm:block">
        <div className={`h-3.5 w-[90%] ml-[1.5em] ${bar}`} />
        <div className={`h-3.5 w-full ${bar}`} />
        <div className={`h-3.5 w-[95%] ${bar}`} />
        <div className={`h-3.5 w-[54%] ${bar}`} />
      </div>

      <p className="pt-2 text-center font-book text-xs italic opacity-55">{label}</p>
    </div>
  )
}

/**
 * Page
 * Renders a single physical book leaf with authentic margins (px-[9%] py-[7%]),
 * subtle paper noise texture, running header, centered folio number, and
 * optional skeleton loading state while fetching or re-paginating in the background.
 */
export default function Page({
  page = null,
  bookTitle = '',
  fontSize = 19,
  theme = 'paper',
  lang = 'en',
  side = 'single', // 'single' | 'left' | 'right'
  isLoading = false,
  isRecomputing = false,
  loadingLabel = 'Pulling page…',
  showEndpaper = false,
  className = '',
}) {
  const t = BOOK_THEMES[theme] || BOOK_THEMES.paper

  const cornerClass =
    side === 'left'
      ? `rounded-l-xl rounded-r-none ${t.edgeLeft}`
      : side === 'right'
        ? `rounded-r-xl rounded-l-none ${t.edgeRight}`
        : 'rounded-xl'

  const padClass = side === 'left' ? PAGE_PAD.spread : side === 'right' ? PAGE_PAD.spread : PAGE_PAD.single
  // Mirrored margins: swap inner/outer padding for the right-hand page
  const padCls =
    side === 'right'
      ? padClass.replace('pl-[8%] pr-[13%]', 'pl-[13%] pr-[8%]')
      : padClass

  const headerLeft = side === 'right' ? '' : bookTitle
  const headerRight = side === 'left' ? '' : page?.chapterTitle || ''

  const isBlankLeaf = Boolean(page?.isBlankLeaf)
  // Running head hidden on front matter & chapter openers — keep the element
  // space (invisible) so measured page geometry stays identical.
  const headerHidden = isBlankLeaf || Boolean(page?.hideRunningHead)

  return (
    <article
      lang={lang}
      style={{ fontSize: `${fontSize}px` }}
      className={[
        PAGE_CLASSES.shell,
        padCls,
        'relative h-full w-full overflow-hidden border select-text',
        t.surface,
        t.border,
        t.grain,
        cornerClass,
        className,
      ].join(' ')}
    >
      {/* Running Header (space preserved when hidden for identical geometry) */}
      <header className={`${PAGE_CLASSES.header}${headerHidden ? ' invisible' : ''}`} aria-hidden={headerHidden || undefined}>
          {side === 'single' ? (
            <>
              <span className="truncate">{bookTitle}</span>
              <span className="truncate text-right">{page?.chapterTitle || ''}</span>
            </>
          ) : side === 'left' ? (
            <span className="truncate w-full text-center">{headerLeft}</span>
          ) : (
            <span className="truncate w-full text-center">{headerRight}</span>
          )}
        </header>

      {/* Main Typeset Body */}
      <div className={PAGE_CLASSES.viewport}>
        {isLoading ? (
          <PageSkeletonBody
            themeConfig={t}
            label={loadingLabel}
            showChapterHeading={side !== 'left'}
          />
        ) : !page || isBlankLeaf ? (
          showEndpaper && !isBlankLeaf ? (
            <div className="h-full flex flex-col items-center justify-center text-center opacity-40 select-none">
              <div className="flex items-center justify-center gap-3 w-28 mb-3">
                <span className="h-px flex-1 bg-current" />
                <span className="text-xs">&#10022;</span>
                <span className="h-px flex-1 bg-current" />
              </div>
              <p className="font-book text-xs uppercase tracking-[0.25em]">End of Volume</p>
            </div>
          ) : null
        ) : (
          <div
            className={[
              PAGE_CLASSES.flow,
              'text-[17px] md:text-[19px] transition-opacity duration-200 motion-reduce:transition-none',
              isRecomputing ? 'opacity-55' : 'opacity-100',
            ].join(' ')}
            style={{ fontSize: `${fontSize}px` }}
          >
            <BookBlocks blocks={page.blocks} quoteBorder={t.quoteBorder} />
          </div>
        )}

        {/* Subtle non-destructive skeleton shimmer pill while re-paginating in background */}
        {!isLoading && isRecomputing && (
          <div className="mt-4 flex items-center justify-center gap-2 opacity-70" aria-hidden="true">
            <span className={`h-2 w-24 ${t.skeletonBar}`} />
          </div>
        )}
      </div>

      {/* Footer Folio — space always preserved; number hidden on unnumbered leaves */}
      <footer className={PAGE_CLASSES.footer}>
        {!isLoading && !isBlankLeaf && !page?.unnumbered ? page?.printedLabel || '' : ''}
      </footer>
    </article>
  )
}
