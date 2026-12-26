/**
 * Floating audio-reader bar: play/pause, stop, speed, pitch and voice picker.
 * Rendered only when the browser supports speechSynthesis. Designed to sit
 * above the reading surface without taking layout space.
 */
export default function SpeechBar({ speech, active, onToggle, onStop, className = '', playDisabled = false, playDisabledMessage = 'No readable text on this page' }) {
  if (!speech?.supported) {
    // Honest fallback instead of a missing control: this browser has no
    // speech engine, so listening needs another browser on the device.
    return (
      <p className={`rounded-2xl border border-line bg-[#f8f5ef]/95 px-3 py-2 text-[11px] font-semibold text-[#1d2430] ${className}`} role="note">
        Audio reading is not supported in this browser. Try Chrome, Edge, Firefox or Safari to listen.
      </p>
    )
  }

  const btn =
    'inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current'
  const selectCls =
    'h-8 max-w-[9.5rem] rounded-lg border border-line bg-[#f8f5ef] px-1.5 text-[11px] font-semibold text-[#111827] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current'

  return (
    <div
      className={`flex items-center gap-1.5 rounded-2xl border border-line bg-[#f8f5ef]/95 px-2 py-1.5 text-[#1d2430] shadow-lg backdrop-blur ${className}`}
      role="toolbar"
      aria-label="Audio reader"
    >
      <button
        type="button"
        onClick={onToggle}
        disabled={playDisabled && !active}
        aria-label={active && (speech.speaking || speech.paused) ? 'Pause reading' : 'Play reading'}
        title={playDisabled && !active ? playDisabledMessage : active && (speech.speaking || speech.paused) ? 'Pause' : 'Play'}
        className={`${btn} disabled:cursor-not-allowed disabled:opacity-40 ${active ? 'bg-[#1d2430] text-[#f8f5ef]' : 'hover:bg-black/5'}`}
      >
        {active && speech.speaking && !speech.paused ? (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="4" width="5" height="16" rx="1" /><rect x="14" y="4" width="5" height="16" rx="1" /></svg>
        ) : (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.6.8l11-7.5a1 1 0 0 0 0-1.6l-11-7.5A1 1 0 0 0 7 4.5Z" /></svg>
        )}
      </button>

      {active && (
        <button
          type="button"
          onClick={onStop}
          aria-label="Stop reading"
          title="Stop"
          className={`${btn} hover:bg-black/5`}
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2" /></svg>
        </button>
      )}

      <label className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide opacity-60">
        Speed
        <select
          className={selectCls}
          value={speech.rate}
          onChange={(e) => speech.updateRate(Number(e.target.value))}
          aria-label="Reading speed"
        >
          {speech.rateOptions.map((r) => (
            <option key={r} value={r}>{r}×</option>
          ))}
        </select>
      </label>

      <label className="hidden items-center gap-1 text-[10px] font-bold uppercase tracking-wide opacity-60 sm:flex">
        Pitch
        <select
          className={selectCls}
          value={speech.pitch}
          onChange={(e) => speech.updatePitch(Number(e.target.value))}
          aria-label="Voice pitch"
        >
          {speech.pitchOptions.map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
      </label>

      <label className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide opacity-60">
        Voice
        <select
          className={selectCls}
          value={speech.voiceURI}
          onChange={(e) => speech.updateVoice(e.target.value)}
          aria-label="Voice"
        >
          <option value="">Default</option>
          {speech.voices.map((v) => (
            <option key={v.voiceURI} value={v.voiceURI}>
              {v.name.replace(/Microsoft |Google /, '')} ({v.lang})
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
