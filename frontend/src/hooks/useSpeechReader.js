import { useCallback, useEffect, useRef, useState } from 'react'

const LS_RATE = 'speech-rate'
const LS_PITCH = 'speech-pitch'
const LS_VOICE = 'speech-voice'

const RATE_OPTIONS = [0.75, 1, 1.25, 1.5, 1.75, 2]
const PITCH_OPTIONS = [0.75, 1, 1.15, 1.3]

function readNum(key, fallback) {
  const v = Number(window.localStorage.getItem(key))
  return Number.isFinite(v) && v > 0 ? v : fallback
}

/**
 * Splits text into speakable chunks at sentence boundaries (~220 chars max)
 * so long pages don't hit Chrome's utterance cutoff and pause/resume stays
 * responsive.
 */
function chunkSpeechText(text, max = 220) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const sentences = clean.match(/[^.!?…]+[.!?…]+["'”’)\]]*|[^.!?…]+$/g) || [clean]
  const chunks = []
  let buf = ''
  for (const s of sentences) {
    const piece = s.trim()
    if (!piece) continue
    if ((buf + ' ' + piece).trim().length > max && buf) {
      chunks.push(buf.trim())
      buf = piece
    } else {
      buf = buf ? `${buf} ${piece}` : piece
    }
  }
  if (buf.trim()) chunks.push(buf.trim())
  return chunks
}

/**
 * Text-to-speech reader backed by the Web Speech API. Reads only the text it
 * is given (callers pass pure book content), with adjustable rate, pitch and
 * voice — all persisted to localStorage. `onQueueEnd` fires when the last
 * chunk finishes so callers can auto-advance to the next page.
 */
export function useSpeechReader({ onQueueEnd } = {}) {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window

  const [voices, setVoices] = useState([])
  const [voiceURI, setVoiceURI] = useState(() => window.localStorage.getItem(LS_VOICE) || '')
  const [rate, setRate] = useState(() => readNum(LS_RATE, 1))
  const [pitch, setPitch] = useState(() => readNum(LS_PITCH, 1))
  const [speaking, setSpeaking] = useState(false)
  const [paused, setPaused] = useState(false)

  // Refs keep `play` referentially stable while always reading latest settings.
  const rateRef = useRef(rate)
  const pitchRef = useRef(pitch)
  const voiceURIRef = useRef(voiceURI)
  const voicesRef = useRef(voices)
  rateRef.current = rate
  pitchRef.current = pitch
  voiceURIRef.current = voiceURI
  voicesRef.current = voices

  const tokenRef = useRef(0)
  const onEndRef = useRef(onQueueEnd)
  onEndRef.current = onQueueEnd

  useEffect(() => {
    if (!supported) return undefined
    const load = () => setVoices(window.speechSynthesis.getVoices() || [])
    load()
    window.speechSynthesis.addEventListener?.('voiceschanged', load)
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', load)
  }, [supported])

  const persist = useCallback((key, value) => {
    try {
      window.localStorage.setItem(key, String(value))
    } catch {}
  }, [])

  const updateRate = useCallback(
    (v) => {
      const next = RATE_OPTIONS.reduce((best, o) => (Math.abs(o - v) < Math.abs(best - v) ? o : best), RATE_OPTIONS[0])
      setRate(next)
      persist(LS_RATE, next)
    },
    [persist],
  )
  const updatePitch = useCallback(
    (v) => {
      const next = PITCH_OPTIONS.reduce((best, o) => (Math.abs(o - v) < Math.abs(best - v) ? o : best), PITCH_OPTIONS[0])
      setPitch(next)
      persist(LS_PITCH, next)
    },
    [persist],
  )
  const updateVoice = useCallback(
    (uri) => {
      setVoiceURI(uri)
      persist(LS_VOICE, uri)
    },
    [persist],
  )

  const applyTo = useCallback((utterance) => {
    utterance.rate = rateRef.current
    utterance.pitch = pitchRef.current
    const voice = voicesRef.current.find((v) => v.voiceURI === voiceURIRef.current)
    if (voice) utterance.voice = voice
  }, [])

  const play = useCallback(
    (text) => {
      if (!supported) return
      const chunks = chunkSpeechText(text)
      if (!chunks.length) return
      const token = ++tokenRef.current
      window.speechSynthesis.cancel()
      setSpeaking(true)
      setPaused(false)
      chunks.forEach((chunk, i) => {
        const utterance = new SpeechSynthesisUtterance(chunk)
        applyTo(utterance)
        utterance.onend = () => {
          if (tokenRef.current !== token) return
          if (i === chunks.length - 1) {
            setSpeaking(false)
            onEndRef.current?.()
          }
        }
        utterance.onerror = () => {
          if (tokenRef.current !== token) return
          setSpeaking(false)
          setPaused(false)
        }
        window.speechSynthesis.speak(utterance)
      })
    },
    [applyTo, supported],
  )

  const pause = useCallback(() => {
    if (!supported) return
    window.speechSynthesis.pause()
    setPaused(true)
  }, [supported])

  const resume = useCallback(() => {
    if (!supported) return
    window.speechSynthesis.resume()
    setPaused(false)
  }, [supported])

  const stop = useCallback(() => {
    if (!supported) return
    tokenRef.current += 1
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
