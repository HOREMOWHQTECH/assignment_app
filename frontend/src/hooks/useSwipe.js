import { useCallback, useRef } from 'react'

/**
 * useSwipe
 * Unified touch swipe and edge pointer drag-to-flip hook.
 *
 * Design:
 * - Touch pointers can swipe or interactively drag from anywhere on the page.
 * - Mouse/pen pointers engage drag-to-flip only when starting inside the outer
 *   left/right page edges (~24% width) so center text remains freely selectable.
 * - Short taps (< 8px horizontal travel) inside edge zones fire `onEdgeTap(dir)`.
 * - Locks cleanly while `disabled` is true (e.g., while a flip animation runs).
 */
export function useSwipe({
  disabled = false,
  canGoNext = true,
  canGoPrev = true,
  edgeZoneRatio = 0.24,
  commitThreshold = 0.34,
  velocityThreshold = 0.38,
  onEdgeTap,
  onSwipeNext,
  onSwipePrev,
  onDragStart,
  onDragMove,
  onDragEnd,
}) {
  const sessionRef = useRef(null)

  const getRelativeMetrics = useCallback((el, clientX) => {
    const rect = el.getBoundingClientRect()
    const width = Math.max(1, rect.width)
    const relX = (clientX - rect.left) / width
    return { width, relX }
  }, [])

  const onPointerDown = useCallback(
    (e) => {
      if (disabled) return
      // Only primary mouse button or touch/pen
      if (e.pointerType === 'mouse' && e.button !== 0) return

      const el = e.currentTarget
      const { width, relX } = getRelativeMetrics(el, e.clientX)
      const isLeftEdge = relX <= edgeZoneRatio
      const isRightEdge = relX >= 1 - edgeZoneRatio
      const isTouch = e.pointerType === 'touch'

      // Allow mouse drag/tap only on outer page edges so text selection in center works naturally
      if (!isTouch && !isLeftEdge && !isRightEdge) {
        sessionRef.current = null
        return
      }

      sessionRef.current = {
        pointerId: e.pointerId,
        el,
        pointerType: e.pointerType,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastTime: performance.now(),
        velocity: 0,
        width,
        isLeftEdge,
        isRightEdge,
        isTouch,
        dragging: false,
        dir: 0, // +1 = flipping forward (dragging left), -1 = flipping backward (dragging right)
        progress: 0,
        cancelledAsVertical: false,
      }
    },
    [disabled, edgeZoneRatio, getRelativeMetrics],
  )

  const onPointerMove = useCallback(
    (e) => {
      const s = sessionRef.current
      if (!s || s.pointerId !== e.pointerId || s.cancelledAsVertical || disabled) return

      const now = performance.now()
      const dx = e.clientX - s.startX
      const dy = e.clientY - s.startY
      const dt = Math.max(8, now - s.lastTime)
      const instantVx = (e.clientX - s.lastX) / dt // px/ms

      s.velocity = s.velocity * 0.4 + instantVx * 0.6
      s.lastX = e.clientX
      s.lastTime = now

      // If vertical scroll dominates early, abort horizontal drag/swipe cleanly
      if (!s.dragging) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx) * 1.15) {
          s.cancelledAsVertical = true
          return
        }

        if (Math.abs(dx) < 10) return

        // Determine turn direction: dragging left (dx < 0) => forward (+1), dragging right (dx > 0) => backward (-1)
        const dir = dx < 0 ? 1 : -1
        if (dir === 1 && !canGoNext) {
          s.cancelledAsVertical = true
          return
        }
        if (dir === -1 && !canGoPrev) {
          s.cancelledAsVertical = true
          return
        }

        // For mouse drags, ensure left edge turns backward and right edge turns forward
        if (!s.isTouch) {
          if (dir === 1 && !s.isRightEdge) return
          if (dir === -1 && !s.isLeftEdge) return
        }

        s.dragging = true
        s.dir = dir
        try {
          s.el.setPointerCapture?.(e.pointerId)
        } catch {
          // Pointer capture optional on synthetic events
        }
        onDragStart?.(dir)
      }

      if (s.dragging) {
        // Span a comfortable half-book width (or full width on single page) for 0..1 progress
        const dragTravel = Math.max(140, s.width * 0.48)
        const signedTravel = s.dir === 1 ? -dx : dx
        const progress = Math.max(0, Math.min(1, signedTravel / dragTravel))
        s.progress = progress
        onDragMove?.(progress, s.dir)
      }
    },
    [canGoNext, canGoPrev, disabled, onDragMove, onDragStart],
  )

  const finishSession = useCallback(
    (e, isCancel = false) => {
      const s = sessionRef.current
      if (!s || s.pointerId !== e.pointerId) return
      sessionRef.current = null

      try {
        if (s.el.hasPointerCapture?.(e.pointerId)) {
          s.el.releasePointerCapture?.(e.pointerId)
        }
      } catch {
        // Ignore
      }

      if (isCancel) {
        if (s.dragging) {
          onDragEnd?.({ committed: false, dir: s.dir, progress: 0, velocity: 0 })
        }
        return
      }

      const dx = e.clientX - s.startX
      const dy = e.clientY - s.startY

      // Interactive drag completion check
      if (s.dragging) {
        // Velocity toward target direction: negative vx for dir=+1, positive vx for dir=-1
        const directionalVelocity = s.dir === 1 ? -s.velocity : s.velocity
        const committed = s.progress >= commitThreshold || (s.progress > 0.08 && directionalVelocity >= velocityThreshold)
        onDragEnd?.({
          committed,
          dir: s.dir,
          progress: s.progress,
          velocity: directionalVelocity,
        })
        return
      }

      if (s.cancelledAsVertical || disabled) return

      // Quick touch swipe (in case pointermove didn't promote to drag)
      if (s.isTouch && Math.abs(dx) >= 42 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        if (dx < 0 && canGoNext) onSwipeNext?.()
        else if (dx > 0 && canGoPrev) onSwipePrev?.()
        return
      }

      // Clean click/tap inside edge zones
      if (Math.hypot(dx, dy) < 9) {
        if (s.isLeftEdge && canGoPrev) {
          onEdgeTap?.(-1)
        } else if (s.isRightEdge && canGoNext) {
          onEdgeTap?.(1)
        }
      }
    },
    [canGoNext, canGoPrev, commitThreshold, disabled, onDragEnd, onEdgeTap, onSwipeNext, onSwipePrev, velocityThreshold],
  )

  const onPointerUp = useCallback((e) => finishSession(e, false), [finishSession])
  const onPointerCancel = useCallback((e) => finishSession(e, true), [finishSession])

  return {
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
    },
  }
}
