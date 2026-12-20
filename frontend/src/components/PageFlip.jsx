import { useCallback, useEffect, useRef, useState } from 'react'
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion'
import Page, { BOOK_THEMES } from './Page.jsx'
import { useSwipe } from '../hooks/useSwipe.js'

const FLIP_DURATION_SEC = 0.7 // 700ms (within 600-800ms spec)
const REDUCED_FADE_SEC = 0.18

/**
 * PageFlip
 * Renders either a desktop two-page hardcover spread (md+) or a single mobile page,
 * driving realistic 3D leaf turns around the center spine using Framer Motion
 * (animating strictly `transform` and `opacity`).
 *
 * Flip geometry:
 * - Forward turn (`dir === 1`): leaf sits on right half (or single page), rotates
 *   around left edge (`transform-origin: left center`) from `0deg` to `-180deg`.
 *   Front face = current page; Back face = next page.
 * - Backward turn (`dir === -1`): leaf sits on left half (or single page), rotates
 *   around right edge (`transform-origin: right center`) from `0deg` to `180deg`.
 *   Front face = current left/single page; Back face = previous page.
 */
export default function PageFlip({
  pages = [],
  currentIndex = 0,
  isSpread = false,
  bookTitle = '',
  fontSize = 19,
  theme = 'paper',
  lang = 'en',
  isInitialLoading = false,
  isPulling = false,
  isRecomputing = false,
  loadError = '',
  onRetry,
  loadingLabel = 'Pulling page…',
  canGoPrevOverride,
  canGoNextOverride,
  onAsyncTurn,
  onTurnComplete,
  onCanTurnChange,
  onFlippingChange,
  stageRef,
  flipCommandRef,
  pageWidth = 0,
  pageHeight = 0,
}) {
  const prefersReducedMotion = useReducedMotion()
  const t = BOOK_THEMES[theme] || BOOK_THEMES.paper
  const step = isSpread ? 2 : 1

  // Snap spread left index to even boundary on desktop
  const alignedIndex = isSpread
    ? Math.max(0, currentIndex - (currentIndex % 2))
    : Math.max(0, currentIndex)

  const totalPages = pages.length
  const canGoPrev = canGoPrevOverride !== undefined ? canGoPrevOverride : alignedIndex > 0
  const canGoNext = canGoNextOverride !== undefined ? canGoNextOverride : alignedIndex + step < totalPages

  const onCanTurnChangeRef = useRef(onCanTurnChange)
  onCanTurnChangeRef.current = onCanTurnChange
  const onFlippingChangeRef = useRef(onFlippingChange)
  onFlippingChangeRef.current = onFlippingChange

  useEffect(() => {
    onCanTurnChangeRef.current?.({ canGoPrev, canGoNext })
  }, [canGoPrev, canGoNext])

  // Active flip state locks input until transition finishes
  const [flipState, setFlipState] = useState(null)
  // flipState shape: { dir: 1 | -1, fromIndex: number, toIndex: number, isDrag: boolean }
  const isFlippingRef = useRef(false)
  const animControlsRef = useRef(null)

  useEffect(() => {
    onFlippingChangeRef.current?.(Boolean(flipState))
  }, [flipState])

  // Motion values driving leaf rotation & lighting gradients (transform + opacity only)
  const rotateY = useMotionValue(0)
  const fadeOpacity = useMotionValue(1)

  // Moving shadow intensity peaks near 90deg perpendicular fold
  const frontShadowOpacity = useTransform(rotateY, [-180, -90, 0, 90, 180], [0.08, 0.36, 0, 0.36, 0.08])
  const backShadowOpacity = useTransform(rotateY, [-180, -90, 0, 90, 180], [0.02, 0.38, 0.45, 0.38, 0.02])
  const underShadowOpacity = useTransform(rotateY, [-180, -90, 0, 90, 180], [0, 0.28, 0.32, 0.28, 0])
  // Subtle mobile-only opacity fade as leaf swings past the left/right spine off-screen
  const mobileLeafOpacity = useTransform(
    rotateY,
    [-180, -125, -95, 0, 95, 125, 180],
    [0, 0.35, 1, 1, 1, 0.35, 0],
  )

  const stopRunningAnim = useCallback(() => {
    if (animControlsRef.current) {
      animControlsRef.current.stop()
      animControlsRef.current = null
    }
  }, [])

  useEffect(() => stopRunningAnim, [stopRunningAnim])

  const triggerFlip = useCallback(
    (dir) => {
      if (isFlippingRef.current || isInitialLoading || isPulling || totalPages === 0) return false
      if (dir === 1 && !canGoNext) return false
      if (dir === -1 && !canGoPrev) return false

      const rawTarget = alignedIndex + dir * step
      // If target page is outside currently loaded pages (remote server pull needed), delegate cleanly
      if (onAsyncTurn && (rawTarget < 0 || rawTarget >= totalPages)) {
        onAsyncTurn(dir)
        return true
      }

      const targetIndex = Math.max(0, Math.min(totalPages - 1, rawTarget))
      if (targetIndex === alignedIndex) return false

      isFlippingRef.current = true
      stopRunningAnim()

      if (prefersReducedMotion) {
        // Reduced-motion fallback: fast opacity cross-fade without 3D rotation
        setFlipState({ dir, fromIndex: alignedIndex, toIndex: targetIndex, isDrag: false, reduced: true })
        fadeOpacity.set(0.15)
        animControlsRef.current = animate(fadeOpacity, 1, {
          duration: REDUCED_FADE_SEC,
          ease: 'easeInOut',
          onComplete: () => {
            isFlippingRef.current = false
            setFlipState(null)
            onTurnComplete?.(targetIndex)
          },
        })
        return true
      }

      rotateY.set(0)
      setFlipState({ dir, fromIndex: alignedIndex, toIndex: targetIndex, isDrag: false, reduced: false })

      const targetAngle = dir === 1 ? -180 : 180
      animControlsRef.current = animate(rotateY, targetAngle, {
        duration: FLIP_DURATION_SEC,
        ease: 'easeInOut',
        onComplete: () => {
          isFlippingRef.current = false
          setFlipState(null)
          rotateY.set(0)
          onTurnComplete?.(targetIndex)
        },
      })
      return true
    },
    [
      alignedIndex,
      canGoNext,
      canGoPrev,
      fadeOpacity,
      isInitialLoading,
      onTurnComplete,
      onAsyncTurn,
      prefersReducedMotion,
      rotateY,
      step,
      stopRunningAnim,
      totalPages,
      isPulling,
    ],
  )

  // Expose imperative flip trigger to parent (for keyboard & Controls bar buttons)
  useEffect(() => {
    if (!flipCommandRef) return
    flipCommandRef.current = {
      next: () => triggerFlip(1),
      prev: () => triggerFlip(-1),
      isLocked: () => isFlippingRef.current,
    }
  }, [flipCommandRef, triggerFlip])

  // Interactive drag-to-flip callbacks wired to useSwipe
  const handleDragStart = useCallback(
    (dir) => {
      if (isFlippingRef.current || isInitialLoading || isPulling || prefersReducedMotion) return
      const rawTarget = alignedIndex + dir * step
      if (onAsyncTurn && (rawTarget < 0 || rawTarget >= totalPages)) return
      const targetIndex = Math.max(0, Math.min(totalPages - 1, rawTarget))
      if (targetIndex === alignedIndex) return
      stopRunningAnim()
      rotateY.set(0)
      setFlipState({ dir, fromIndex: alignedIndex, toIndex: targetIndex, isDrag: true, reduced: false })
    },
    [alignedIndex, isInitialLoading, isPulling, onAsyncTurn, prefersReducedMotion, rotateY, step, stopRunningAnim, totalPages],
  )

  const handleDragMove = useCallback(
    (progress, dir) => {
      if (prefersReducedMotion || isFlippingRef.current) return
      const angle = dir === 1 ? -progress * 180 : progress * 180
      rotateY.set(angle)
    },
    [prefersReducedMotion, rotateY],
  )

  const handleDragEnd = useCallback(
    ({ committed, dir, progress }) => {
      if (prefersReducedMotion) {
        if (committed) triggerFlip(dir)
        return
      }
      const rawTarget = alignedIndex + dir * step
      if (onAsyncTurn && (rawTarget < 0 || rawTarget >= totalPages)) {
        if (committed) onAsyncTurn(dir)
        return
      }

      if (isFlippingRef.current) return
      const targetIndex = Math.max(0, Math.min(totalPages - 1, rawTarget))
      isFlippingRef.current = true
      stopRunningAnim()

      const targetAngle = committed ? (dir === 1 ? -180 : 180) : 0
      const remainingFraction = committed ? Math.max(0.25, 1 - progress) : Math.max(0.25, progress)
      const duration = Math.max(0.22, FLIP_DURATION_SEC * remainingFraction * 0.85)

      animControlsRef.current = animate(rotateY, targetAngle, {
        duration,
        ease: 'easeInOut',
        onComplete: () => {
          isFlippingRef.current = false
          setFlipState(null)
          rotateY.set(0)
          if (committed) {
            onTurnComplete?.(targetIndex)
          }
        },
      })
    },
    [
      alignedIndex,
      onAsyncTurn,
      onTurnComplete,
      prefersReducedMotion,
      rotateY,
      step,
      stopRunningAnim,
      totalPages,
      triggerFlip,
    ],
  )

  const { handlers: swipeHandlers } = useSwipe({
    disabled: Boolean(flipState && !flipState.isDrag) || isInitialLoading || isPulling,
    canGoNext,
    canGoPrev,
    onEdgeTap: (dir) => triggerFlip(dir),
    onSwipeNext: () => triggerFlip(1),
    onSwipePrev: () => triggerFlip(-1),
    onDragStart: handleDragStart,
    onDragMove: handleDragMove,
    onDragEnd: handleDragEnd,
  })

  // Resolve visible pages for idle and active flip layers
  const activeFlip = flipState && !flipState.reduced ? flipState : null
  const isReducedTransition = Boolean(flipState?.reduced)

  const baseLeftIndex = activeFlip
    ? activeFlip.dir === 1
      ? activeFlip.fromIndex
      : activeFlip.toIndex
    : isReducedTransition
      ? flipState.toIndex
      : alignedIndex

  const baseRightIndex = activeFlip
    ? activeFlip.dir === 1
      ? activeFlip.toIndex + 1
      : activeFlip.fromIndex + 1
    : isReducedTransition
      ? flipState.toIndex + 1
      : alignedIndex + 1

  const singleBaseIndex = activeFlip
    ? activeFlip.toIndex
    : isReducedTransition
      ? flipState.toIndex
      : alignedIndex

  const leafFrontPage = activeFlip
    ? isSpread
      ? activeFlip.dir === 1
        ? pages[activeFlip.fromIndex + 1] || null
        : pages[activeFlip.fromIndex] || null
      : pages[activeFlip.fromIndex] || null
    : null

  const leafBackPage = activeFlip
    ? isSpread
      ? activeFlip.dir === 1
        ? pages[activeFlip.toIndex] || null
        : pages[activeFlip.toIndex + 1] || null
      : pages[activeFlip.toIndex] || null
    : null

  // Fixed trade-paperback geometry: each leaf is 11:17 (5.5in × 8.5in).
  // The spread is exactly two leaves wide and scales to fit the book area.
  const spreadWidth = isSpread ? pageWidth * 2 : pageWidth
  const spreadHeight = pageHeight
  const hasSize = spreadWidth > 0 && spreadHeight > 0

  return (
    <div
      ref={stageRef}
      {...swipeHandlers}
      className="group relative h-full w-full select-none touch-pan-y [perspective:1800px]"
    >
      {/* Book Stage Surface — centers the fixed-aspect spread */}
      <motion.div
        style={{ opacity: isReducedTransition ? fadeOpacity : 1 }}
        className="absolute inset-0 flex items-center justify-center"
      >
        {hasSize ? (
          <div
            className="relative rounded-xl shadow-2xl"
            style={{
              width: spreadWidth,
              height: spreadHeight,
              '--page-w': `${pageWidth}px`,
              '--page-h': `${pageHeight}px`,
            }}
          >
        {isSpread ? (
          /* Desktop Two-Page Spread */
          <div className="relative grid grid-cols-2 w-full h-full">
            {/* Static Left Base Page */}
            <div className="relative h-full min-w-0">
              <Page
                page={pages[baseLeftIndex] || null}
                bookTitle={bookTitle}
                fontSize={fontSize}
                theme={theme}
                lang={lang}
                side="left"
                isLoading={isInitialLoading || (isPulling && !pages[baseLeftIndex])}
                isRecomputing={isRecomputing}
                loadingLabel={loadingLabel}
              />
              {activeFlip?.dir === -1 && (
                <motion.div
                  aria-hidden="true"
                  style={{ opacity: underShadowOpacity }}
                  className="pointer-events-none absolute inset-0 rounded-l-xl bg-gradient-to-l from-black/25 via-black/10 to-transparent"
                />
              )}
            </div>

            {/* Static Right Base Page */}
            <div className="relative h-full min-w-0">
              <Page
                page={pages[baseRightIndex] || null}
                bookTitle={bookTitle}
                fontSize={fontSize}
                theme={theme}
                lang={lang}
                side="right"
                isLoading={isInitialLoading || (isPulling && !pages[baseRightIndex])}
                isRecomputing={isRecomputing}
                loadingLabel={loadingLabel}
                showEndpaper={!isInitialLoading && !isPulling && baseRightIndex >= totalPages}
              />
              {activeFlip?.dir === 1 && (
                <motion.div
                  aria-hidden="true"
                  style={{ opacity: underShadowOpacity }}
                  className="pointer-events-none absolute inset-0 rounded-r-xl bg-gradient-to-r from-black/25 via-black/10 to-transparent"
                />
              )}
            </div>

            {/* Spine gutter: two mirrored shadows on the inner edge of each page */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-y-0 z-10 ${t.gutterLeft}`}
              style={{ left: 'calc(50% - var(--page-w) * 0.11)', width: 'calc(var(--page-w) * 0.11)' }}
            />
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-y-0 z-10 ${t.gutterRight}`}
              style={{ left: '50%', width: 'calc(var(--page-w) * 0.11)' }}
            />
          </div>
        ) : (
          /* Mobile Single Page */
          <div className="relative w-full h-full">
            <Page
              page={pages[singleBaseIndex] || null}
              bookTitle={bookTitle}
              fontSize={fontSize}
              theme={theme}
              lang={lang}
              side="single"
              isLoading={isInitialLoading || (isPulling && !pages[singleBaseIndex])}
              isRecomputing={isRecomputing}
              loadingLabel={loadingLabel}
            />
            {activeFlip && (
              <motion.div
                aria-hidden="true"
                style={{ opacity: underShadowOpacity }}
                className="pointer-events-none absolute inset-0 rounded-xl bg-gradient-to-r from-black/25 via-black/10 to-transparent"
              />
            )}
          </div>
        )}

        {loadError && (
          <div className="absolute inset-0 z-30 flex items-center justify-center rounded-xl bg-black/10 p-4 backdrop-blur-[2px]">
            <div
              role="alert"
              className={`w-full max-w-sm rounded-2xl border p-5 text-center shadow-xl ${t.controlSurface}`}
            >
              <h3 className="font-book text-lg font-bold">This page did not load</h3>
              <p className="mt-2 text-sm opacity-75">{loadError}</p>
              <button
                type="button"
                onClick={onRetry}
                disabled={isPulling}
                className={`mt-4 rounded-xl border px-4 py-2 text-sm font-semibold disabled:opacity-50 ${t.border} ${t.buttonHover} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current`}
              >
                {isPulling ? 'Trying again…' : 'Try again'}
              </button>
            </div>
          </div>
        )}

        {/* 3D Flipping Leaf */}
        {activeFlip && (
          <motion.div
            aria-hidden="true"
            style={{
              rotateY,
              opacity: isSpread ? 1 : mobileLeafOpacity,
              transformStyle: 'preserve-3d',
            }}
            className={[
              'pointer-events-none absolute top-0 bottom-0 z-20 [transform-style:preserve-3d]',
              isSpread
                ? activeFlip.dir === 1
                  ? 'left-1/2 w-1/2 [transform-origin:left_center]'
                  : 'left-0 w-1/2 [transform-origin:right_center]'
                : activeFlip.dir === 1
                  ? 'inset-0 [transform-origin:left_center]'
                  : 'inset-0 [transform-origin:right_center]',
            ].join(' ')}
          >
            {/* Front Face (Current Page) */}
            <div
              className="absolute inset-0 book-backface-hidden [backface-visibility:hidden]"
              style={{ transform: 'rotateY(0deg) translateZ(0.5px)' }}
            >
              <Page
                page={leafFrontPage}
                bookTitle={bookTitle}
                fontSize={fontSize}
                theme={theme}
                lang={lang}
                side={isSpread ? (activeFlip.dir === 1 ? 'right' : 'left') : 'single'}
                showEndpaper={isSpread && activeFlip.dir === 1 && activeFlip.fromIndex + 1 >= totalPages}
              />
              {/* Dynamic Curl & Spine Lighting Overlay */}
              <motion.div
                style={{ opacity: frontShadowOpacity }}
                className={[
                  'pointer-events-none absolute inset-0',
                  activeFlip.dir === 1
                    ? 'rounded-r-xl bg-gradient-to-r from-black/35 via-black/10 to-transparent'
                    : 'rounded-l-xl bg-gradient-to-l from-black/35 via-black/10 to-transparent',
                ].join(' ')}
              />
            </div>

            {/* Back Face (Next / Previous Page) */}
            <div
              className="absolute inset-0 book-backface-hidden [backface-visibility:hidden]"
              style={{ transform: 'rotateY(180deg) translateZ(0.5px)' }}
            >
              <Page
                page={leafBackPage}
                bookTitle={bookTitle}
                fontSize={fontSize}
                theme={theme}
                lang={lang}
                side={isSpread ? (activeFlip.dir === 1 ? 'left' : 'right') : 'single'}
                showEndpaper={isSpread && activeFlip.dir === -1 && activeFlip.toIndex + 1 >= totalPages}
              />
              <motion.div
                style={{ opacity: backShadowOpacity }}
                className={[
                  'pointer-events-none absolute inset-0',
                  activeFlip.dir === 1
                    ? 'rounded-l-xl bg-gradient-to-l from-black/30 via-black/10 to-transparent'
                    : 'rounded-r-xl bg-gradient-to-r from-black/30 via-black/10 to-transparent',
                ].join(' ')}
              />
            </div>
          </motion.div>
        )}

        {/* Subtle visual edge turn affordances on hover (pointer-events-none; stage handles clicks & drags) */}
        {canGoPrev && !isInitialLoading && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-10 flex items-center justify-start pl-2 opacity-0 hover:opacity-100 md:group-hover:opacity-60 transition-opacity motion-reduce:transition-none"
          >
            <span className="text-xs opacity-40">&lsaquo;</span>
          </div>
        )}
        {canGoNext && !isInitialLoading && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-10 flex items-center justify-end pr-2 opacity-0 hover:opacity-100 md:group-hover:opacity-60 transition-opacity motion-reduce:transition-none"
          >
            <span className="text-xs opacity-40">&rsaquo;</span>
          </div>
        )}
          </div>
        ) : (
          <div
            aria-hidden="true"
            className="h-full w-full max-w-5xl rounded-xl bg-black/[0.05] motion-safe:animate-pulse"
          />
        )}
      </motion.div>
    </div>
  )
}
