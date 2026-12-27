import { useCallback, useEffect, useRef, useState } from 'react'
import { chunkSpeechText } from '../lib/speechText.js'

const LS_RATE = 'speech-rate'

const RATE_OPTIONS = [0.75, 1, 1.25, 1.5, 1.75, 2]

function readNum(key, fallback) {
  try {
    const v = Number(window.localStorage.getItem(key))
    return Number.isFinite(v) && v > 0 ? v : fallback
  } catch {
    return fallback
  }
}

/**
 * Text-to-speech reader backed by the Web Speech API.
 *
 * Cross-browser rules that keep it accurate:
 * - Chunks are spoken one at a time (never a whole page queued at
 *   once), each short enough that Chrome's ~15s cutoff and Safari's
 *   truncation cannot eat the end of a sentence. Order is preserved;
 *   a chunk that errors is skipped, not allowed to kill the page.
 * - Pause is cancel + remember the chunk; resume re-speaks that chunk.
 *   Native pause()/resume() loses utterances in Chrome and is ignored
 *   by iOS Safari, so it is not used.
 * - play() must be called from the tap handler itself (iOS only allows
 *   speech started inside a user gesture); callers do that.
 * - Voice/language: ALWAYS the device default. No picker, no saved
 *   voice, no utterance.voice/lang override — selecting a language the
 *   device does not support errored every chunk and looped pages.
 *   Users change voice in device settings, not here.
 * - Rate changes apply from the next chunk.
 * `onQueueEnd` fires when the last chunk finishes (auto-advance page).
 */
export function useSpeechReader({ onQueueEnd } = {}) {
  const supported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'

  const [rate, setRate] = useState(() => readNum(LS_RATE, 1))
  const [speaking, setSpeaking] = useState(false)
  const [paused, setPaused] = useState(false)

  const rateRef = useRef(rate)
  rateRef.current = rate
  const errorStreakRef = useRef(0)

  const tokenRef = useRef(0)
  const queueRef = useRef({ chunks: [], index: 0 })
  const onEndRef = useRef(onQueueEnd)
  onEndRef.current = onQueueEnd

  // Clear any previously saved voice/pitch so old selections cannot
  // keep breaking playback after this update.
  useEffect(() => {
    try {
      window.localStorage.removeItem('speech-voice')
      window.localStorage.removeItem('speech-pitch')
    } catch { /* private mode */ }
  }, [])

  const persist = useCallback((key, value) => {
    try {
      window.localStorage.setItem(key, String(value))
    } catch { /* private mode */ }
  }, [])

  const updateRate = useCallback((v) => {
    const next = RATE_OPTIONS.reduce((best, o) => (Math.abs(o - v) < Math.abs(best - v) ? o : best), RATE_OPTIONS[0])
    setRate(next)
    persist(LS_RATE, next)
  }, [persist])

  const speakChunk = useCallback((token) => {
    const queue = queueRef.current
    if (tokenRef.current !== token) return
    if (queue.index >= queue.chunks.length) {
      setSpeaking(false)
      setPaused(false)
      onEndRef.current?.()
      return
    }
    const utterance = new window.SpeechSynthesisUtterance(queue.chunks[queue.index])
    utterance.rate = rateRef.current
    // No utterance.voice / utterance.lang: device default voice and
    // language, exactly as set on the user's device.
    let advanced = false
    const advance = () => {
      if (advanced || tokenRef.current !== token) return
      advanced = true
      queue.index += 1
      speakChunk(token)
    }
    utterance.onend = () => { errorStreakRef.current = 0; advance() }
    utterance.onerror = (event) => {
      if (event?.error === 'interrupted' || event?.error === 'canceled') return
      // Never loop: repeated errors stop the queue WITHOUT firing
      // onQueueEnd, so pages cannot auto-advance forever.
      errorStreakRef.current += 1
      if (errorStreakRef.current >= 3) {
        tokenRef.current += 1
        queueRef.current = { chunks: [], index: 0 }
        setSpeaking(false)
        setPaused(false)
        return
      }
      advance()
    }
    window.speechSynthesis.speak(utterance)
  }, [])

  const play = useCallback((text) => {
    if (!supported) return false
    const chunks = chunkSpeechText(text)
    if (!chunks.length) return false
    const token = ++tokenRef.current
    errorStreakRef.current = 0
    queueRef.current = { chunks, index: 0 }
    // Cancel-then-speak in the same tick is swallowed by some
    // Chrome/Safari builds; a short defer keeps the gesture alive on
    // iOS while letting the cancel settle. Only defer when something
    // was actually speaking.
    const wasSpeaking = window.speechSynthesis.speaking || window.speechSynthesis.pending
    window.speechSynthesis.cancel()
    setSpeaking(true)
    setPaused(false)
    if (wasSpeaking) setTimeout(() => speakChunk(token), 60)
    else speakChunk(token)
    return true
  }, [speakChunk, supported])

  const pause = useCallback(() => {
    if (!supported) return
    tokenRef.current += 1
    window.speechSynthesis.cancel()
    setPaused(true)
    setSpeaking(false)
  }, [supported])

  const resume = useCallback(() => {
    if (!supported || !queueRef.current.chunks.length) return
    const token = ++tokenRef.current
    setPaused(false)
    setSpeaking(true)
    // Re-speak the interrupted chunk from its start: no words lost.
    setTimeout(() => speakChunk(token), 60)
  }, [speakChunk, supported])

  const stop = useCallback(() => {
    if (!supported) return
    tokenRef.current += 1
    queueRef.current = { chunks: [], index: 0 }
    window.speechSynthesis.cancel()
    setSpeaking(false)
    setPaused(false)
  }, [supported])

  return {
    supported,
    rate,
    speaking,
    paused,
    rateOptions: RATE_OPTIONS,
    play,
    pause,
    resume,
    stop,
    updateRate,
  }
}
