import { useCallback, useEffect, useRef, useState } from 'react'
import { chunkSpeechText, pickVoice, speechLang } from '../lib/speechText.js'

const LS_RATE = 'speech-rate'
const LS_PITCH = 'speech-pitch'
const LS_VOICE = 'speech-voice'

const RATE_OPTIONS = [0.75, 1, 1.25, 1.5, 1.75, 2]
const PITCH_OPTIONS = [0.75, 1, 1.15, 1.3]

function readNum(key, fallback) {
  try {
    const v = Number(window.localStorage.getItem(key))
    return Number.isFinite(v) && v > 0 ? v : fallback
  } catch {
    return fallback
  }
}

function readStr(key) {
  try {
    return window.localStorage.getItem(key) || ''
  } catch {
    return ''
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
 * - Voices load asynchronously in Chrome/Firefox/Safari: listen for
 *   voiceschanged and poll briefly, pick en-NG/en-GB/en-US English when
 *   no saved voice exists, and always set utterance.lang.
 * - Rate/pitch/voice changes apply from the next chunk.
 * `onQueueEnd` fires when the last chunk finishes (auto-advance page).
 */
export function useSpeechReader({ onQueueEnd } = {}) {
  const supported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'

  const [voices, setVoices] = useState([])
  const [voiceURI, setVoiceURI] = useState(() => readStr(LS_VOICE))
  const [rate, setRate] = useState(() => readNum(LS_RATE, 1))
  const [pitch, setPitch] = useState(() => readNum(LS_PITCH, 1))
  const [speaking, setSpeaking] = useState(false)
  const [paused, setPaused] = useState(false)

  const rateRef = useRef(rate)
  const pitchRef = useRef(pitch)
  const voiceURIRef = useRef(voiceURI)
  const voicesRef = useRef(voices)
  rateRef.current = rate
  pitchRef.current = pitch
  voiceURIRef.current = voiceURI
  voicesRef.current = voices

  const tokenRef = useRef(0)
  const queueRef = useRef({ chunks: [], index: 0 })
  const onEndRef = useRef(onQueueEnd)
  onEndRef.current = onQueueEnd

  useEffect(() => {
    if (!supported) return undefined
    const load = () => {
      const list = window.speechSynthesis.getVoices() || []
      if (list.length) setVoices(list)
      return list.length
    }
    load()
    window.speechSynthesis.addEventListener?.('voiceschanged', load)
    // Some browsers populate voices late without firing the event.
    let tries = 0
    const poll = setInterval(() => {
      tries += 1
      if (load() || tries >= 10) clearInterval(poll)
    }, 300)
    return () => {
      clearInterval(poll)
      window.speechSynthesis.removeEventListener?.('voiceschanged', load)
    }
  }, [supported])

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

  const updatePitch = useCallback((v) => {
    const next = PITCH_OPTIONS.reduce((best, o) => (Math.abs(o - v) < Math.abs(best - v) ? o : best), PITCH_OPTIONS[0])
    setPitch(next)
    persist(LS_PITCH, next)
  }, [persist])

  const updateVoice = useCallback((uri) => {
    setVoiceURI(uri)
    persist(LS_VOICE, uri)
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
    utterance.pitch = pitchRef.current
    // Refresh the voice list at speak time: it may have arrived after
    // mount, and a saved voice must be found before falling back.
    const liveVoices = window.speechSynthesis.getVoices() || []
    const voice = pickVoice(liveVoices.length ? liveVoices : voicesRef.current, voiceURIRef.current)
    if (voice) utterance.voice = voice
    utterance.lang = speechLang(voice)
    let advanced = false
    const advance = () => {
      if (advanced || tokenRef.current !== token) return
      advanced = true
      queue.index += 1
      speakChunk(token)
    }
    utterance.onend = advance
    utterance.onerror = (event) => {
      // 'interrupted'/'canceled' are our own pause/stop — the token
      // check in advance() already ignores those. Any real error skips
      // this chunk so the rest of the page is still read, in order.
      if (event?.error === 'interrupted' || event?.error === 'canceled') return
      advance()
    }
    window.speechSynthesis.speak(utterance)
  }, [])

  const play = useCallback((text) => {
    if (!supported) return false
    const chunks = chunkSpeechText(text)
    if (!chunks.length) return false
    const token = ++tokenRef.current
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
    voices,
    voiceURI,
    rate,
    pitch,
    speaking,
    paused,
    rateOptions: RATE_OPTIONS,
    pitchOptions: PITCH_OPTIONS,
    play,
    pause,
    resume,
    stop,
    updateRate,
    updatePitch,
    updateVoice,
  }
}
