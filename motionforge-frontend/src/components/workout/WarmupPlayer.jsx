import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useReducedMotion } from 'framer-motion'
import {
  X, Play, Pause, ChevronLeft, ChevronRight, CheckCircle2, Dumbbell, Flame, ShieldAlert, PauseCircle, ArrowRight,
} from 'lucide-react'
import { stepRemaining, totalRemaining, formatClock } from '../../utils/warmup'
import { EXERCISE_DISPLAY } from '../../utils/exerciseCatalog'

/**
 * Full-screen warm-up (opened from the warm-up card on Workout Setup): the chosen exercise's moves, a big GIF each, a
 * countdown that moves on by itself, Pause / Back / Next / Exit (Esc, Space, ← →), then a finish screen with the
 * practice set and "Start your set". Text, pictures and
 * a timer only: no camera, nothing saved to the server, nothing counted for XP, calories, analytics or Joint Health.
 */
const RING_R = 54
const RING_C = 2 * Math.PI * RING_R

/**
 * A GIF that pauses with the warm-up. An <img> GIF can't be paused, so where the browser has ImageDecoder
 * (Chrome / Edge 94+) the frames are decoded once and drawn on a canvas by our own clock: pause stops on the
 * current frame and Resume carries on from it. Other browsers: the <img>, with a snapshot of the current frame
 * laid over it while paused (on Resume the GIF continues from wherever it is).
 */
const PausableGif = ({ src, alt, paused }) => {
  const canvasRef = useRef(null)
  const imgRef = useRef(null)
  const pausedRef = useRef(paused)
  const [decoded, setDecoded] = useState(false)
  useEffect(() => { pausedRef.current = paused }, [paused])

  useEffect(() => {
    if (typeof window === 'undefined' || !('ImageDecoder' in window)) return undefined
    let cancelled = false
    let raf = 0
    const frames = []                                  // remounted per GIF (key), so decoded starts false
    ;(async () => {
      try {
        const res = await fetch(src)
        const decoder = new window.ImageDecoder({ data: res.body, type: 'image/gif' })
        await decoder.tracks.ready
        await decoder.completed
        const count = decoder.tracks.selectedTrack.frameCount
        for (let i = 0; i < count; i += 1) {
          const { image } = await decoder.decode({ frameIndex: i })
          if (cancelled) { image.close(); break }
          frames.push({ bitmap: await createImageBitmap(image), ms: Math.max(20, (image.duration ?? 100000) / 1000) })
          image.close()
        }
        decoder.close()
        if (cancelled || !frames.length) return
        const canvas = canvasRef.current
        if (!canvas) return
        canvas.width = frames[0].bitmap.width
        canvas.height = frames[0].bitmap.height
        const ctx = canvas.getContext('2d')
        setDecoded(true)
        let i = 0
        let shown = -1
        let left = frames[0].ms
        let last = performance.now()
        const tick = (now) => {
          const dt = now - last
          last = now
          if (!pausedRef.current) {
            left -= dt
            while (left <= 0) { i = (i + 1) % frames.length; left += frames[i].ms }
          }
          if (i !== shown) { ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(frames[i].bitmap, 0, 0); shown = i }
          raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
      } catch {
        if (!cancelled) setDecoded(false)            // fall back to the <img>
      }
    })()
    return () => { cancelled = true; cancelAnimationFrame(raf); frames.forEach((f) => f.bitmap.close?.()) }
  }, [src])

  // Fallback: freeze the <img>'s current frame on a canvas laid over it.
  useEffect(() => {
    if (decoded || !paused) return
    const img = imgRef.current
    const canvas = canvasRef.current
    if (!img || !canvas || !img.complete || !img.naturalWidth) return
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    canvas.getContext('2d').drawImage(img, 0, 0)
  }, [paused, decoded])

  const box = 'absolute inset-0 w-full h-full object-contain bg-[#EDEDEB]'
  return (
    <>
      {!decoded && (
        <img ref={imgRef} src={src} alt={alt} width={500} height={281} decoding="async"
          className={box} data-testid="warmup-player-gif" />
      )}
      <canvas ref={canvasRef} role="img" aria-label={alt}
        className={`${box} ${decoded || paused ? '' : 'invisible'}`}
        data-testid={decoded ? 'warmup-player-gif' : 'warmup-player-gif-frozen'} data-paused={paused ? 'true' : 'false'} />
    </>
  )
}

const Media = ({ step, reduced, paused }) => (
  <div className="relative w-full max-w-4xl aspect-video rounded-3xl overflow-hidden bg-mf-surface border border-white/[0.08] flex items-center justify-center">
    {step.gif && !reduced ? (
      <PausableGif key={step.gif} src={step.gif} alt={step.name} paused={paused} />
    ) : (
      <div className="flex flex-col items-center gap-3 text-mf-lime">
        <Flame size={72} aria-hidden="true" />
        {reduced && (
          <p className="text-sm text-mf-muted flex items-center gap-1.5" data-testid="warmup-anim-paused">
            <PauseCircle size={14} /> Animation paused
          </p>
        )}
      </div>
    )}
  </div>
)

const Ring = ({ remaining, seconds, paused }) => (
  <div className="relative w-36 h-36 shrink-0" data-testid="warmup-player-clock">
    <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90" aria-hidden="true">
      <circle cx="60" cy="60" r={RING_R} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="8" />
      <circle cx="60" cy="60" r={RING_R} fill="none" stroke="currentColor" className="text-mf-lime" strokeWidth="8" strokeLinecap="round"
        strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - remaining / seconds)} />
    </svg>
    <div className="absolute inset-0 flex flex-col items-center justify-center">
      <p className="mf-display text-white text-5xl leading-none tabular-nums">{formatClock(remaining)}</p>
      {paused && <p className="text-[11px] text-mf-muted uppercase tracking-[0.16em] mt-1">Paused</p>}
    </div>
  </div>
)

const WarmupPlayer = ({ steps, practice = [], onClose, onFinish, onStartSet, canStartSet }) => {
  const reduced = useReducedMotion()
  const [index, setIndex] = useState(0)
  const [elapsed, setElapsed] = useState(0)           // ms on the current step
  const [paused, setPaused] = useState(false)
  const [done, setDone] = useState(false)
  const accRef = useRef(0)                            // ms on this step before the current running stretch
  const runRef = useRef(Date.now())                   // when the current running stretch began | null (paused)

  const goTo = useCallback((i) => {
    accRef.current = 0
    runRef.current = runRef.current === null ? null : Date.now()
    setElapsed(0)
    setIndex(i)
  }, [])
  const finish = useCallback(() => { setDone(true); onFinish?.() }, [onFinish])
  const next = useCallback(() => (index < steps.length - 1 ? goTo(index + 1) : finish()), [index, steps.length, goTo, finish])
  const back = useCallback(() => goTo(Math.max(0, index - 1)), [index, goTo])
  const togglePause = useCallback(() => {
    if (runRef.current === null) { runRef.current = Date.now(); setPaused(false) } else {
      accRef.current += Date.now() - runRef.current; runRef.current = null; setPaused(true)
    }
  }, [])

  // the clock: wall time, so a slow tab doesn't stretch the moves
  useEffect(() => {
    if (done) return undefined
    const id = setInterval(() => {
      if (runRef.current !== null) setElapsed(accRef.current + Date.now() - runRef.current)
    }, 200)
    return () => clearInterval(id)
  }, [done])

  // time's up → the next move by itself
  const remaining = done ? 0 : stepRemaining(steps, index, elapsed)
  useEffect(() => { if (!done && !paused && remaining === 0) next() }, [remaining, done, paused, next])

  // keys + no page scroll behind the full screen
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') { onClose(); return }
      if (done) return
      if (e.key === ' ') { e.preventDefault(); togglePause() }
      else if (e.key === 'ArrowRight') next()
      else if (e.key === 'ArrowLeft') back()
    }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [onClose, done, togglePause, next, back])

  // preload the next GIF so the switch doesn't flash
  useEffect(() => {
    const n = steps[index + 1]
    if (n?.gif && !reduced) { const img = new Image(); img.src = n.gif }
  }, [index, steps, reduced])

  const step = steps[Math.min(index, steps.length - 1)]
  const exName = step.exercise ? EXERCISE_DISPLAY[step.exercise] ?? step.exercise : 'General'
  const upNext = steps[index + 1]
  const left = done ? 0 : totalRemaining(steps, index, elapsed)
  const total = steps.reduce((a, s) => a + s.seconds, 0)

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Warm-up" className="fixed inset-0 z-[80] bg-mf-bg text-white flex flex-col" data-testid="warmup-player">
      <div className="mf-blobs" aria-hidden="true" />
      {/* top bar */}
      <div className="relative flex items-center justify-between px-5 sm:px-8 py-4 border-b border-white/[0.06]">
        <div className="flex items-center gap-3">
          <Flame size={20} className="text-mf-lime" />
          <p className="mf-display text-2xl leading-none">Warm-up</p>
          {!done && <span className="text-xs font-semibold text-mf-lime uppercase tracking-[0.16em]">{exName}</span>}
        </div>
        <button type="button" onClick={onClose} aria-label="Exit the warm-up"
          className="flex items-center gap-1.5 rounded-full border border-white/15 px-4 py-2 text-sm text-mf-muted hover:text-white hover:border-white/30 transition-colors mf-focus">
          <X size={16} /> Exit
        </button>
      </div>

      {done ? (
        <div className="relative flex-1 flex flex-col items-center justify-center text-center px-6 gap-4" data-testid="warmup-player-done">
          <CheckCircle2 size={72} className="text-mf-lime" />
          <p className="mf-display text-5xl sm:text-6xl">Warm-up done</p>
          <p className="text-mf-muted max-w-md">Your joints and muscles are ready. Take a sip of water, then start your set.</p>
          {practice.length > 0 && (
            <div className="bg-mf-surface border border-white/[0.08] rounded-3xl px-5 py-4 text-left w-full max-w-md" data-testid="warmup-practice">
              <p className="text-[11px] font-semibold text-mf-lime uppercase tracking-[0.16em] mb-2 flex items-center gap-1.5">
                <Dumbbell size={14} /> Before your first set: one light practice set
              </p>
              {practice.map((pr) => (
                <div key={pr.exercise} className="text-sm text-white">
                  <p>{practice.length > 1 && <span className="text-mf-muted">{EXERCISE_DISPLAY[pr.exercise] ?? pr.exercise}: </span>}{pr.text}</p>
                  {pr.note && <p className="text-xs text-white/80 mt-1 flex items-center gap-1.5"><ShieldAlert size={13} className="text-white/70" /> {pr.note}</p>}
                </div>
              ))}
            </div>
          )}
          <div className="flex flex-col sm:flex-row gap-3 mt-4 w-full max-w-md">
            {canStartSet && (
              <button type="button" onClick={onStartSet}
                className="flex-1 flex items-center justify-center gap-2 rounded-full bg-mf-lime text-black font-semibold py-3 hover:bg-mf-lime-hover transition-colors mf-focus">
                Start your set <ArrowRight size={16} />
              </button>
            )}
            <button type="button" onClick={onClose}
              className="flex-1 rounded-full border border-white/15 py-3 text-white hover:border-white/30 transition-colors mf-focus">
              Back to setup
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="relative flex-1 min-h-0 overflow-y-auto grid lg:grid-cols-[1fr_400px] gap-6 px-5 sm:px-8 py-6">
            <div className="flex items-center justify-center min-h-0">
              <Media step={step} reduced={reduced} paused={paused} />
            </div>
            <div className="bg-mf-surface border border-white/[0.08] rounded-3xl p-6 flex flex-col gap-5" aria-live="polite">
              <div className="flex items-center gap-5">
                <Ring remaining={remaining} seconds={step.seconds} paused={paused} />
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-mf-muted uppercase tracking-[0.16em]">
                    {`Move ${index + 1} of ${steps.length}`}
                  </p>
                  <p className="text-mf-lime font-semibold text-lg mt-1">{step.amount}</p>
                </div>
              </div>
              <div>
                <p className="mf-display text-4xl leading-tight" data-testid="warmup-step-name">{step.name}</p>
                <p className="text-mf-muted mt-2 leading-snug">{step.cue}</p>
                {step.note && (
                  <p className="text-sm text-white mt-3 flex items-center gap-2" data-testid="warmup-gentle">
                    <ShieldAlert size={16} className="text-white/70 shrink-0" /> {step.note}
                  </p>
                )}
              </div>
              {upNext && (
                <p className="text-sm text-mf-muted border-t border-white/[0.06] pt-4">
                  Next up: <span className="text-white">{upNext.name}</span>
                </p>
              )}
              <div className="grid grid-cols-3 gap-2 mt-auto">
                <button type="button" onClick={back} disabled={index === 0}
                  className="flex items-center justify-center gap-1 rounded-full border border-white/15 py-3 text-sm hover:border-white/30 transition-colors disabled:opacity-40 disabled:pointer-events-none mf-focus">
                  <ChevronLeft size={16} /> Back
                </button>
                <button type="button" onClick={togglePause} aria-label={paused ? 'Resume' : 'Pause'}
                  className="flex items-center justify-center gap-1 rounded-full border border-white/15 py-3 text-sm hover:border-white/30 transition-colors mf-focus">
                  {paused ? <><Play size={16} /> Resume</> : <><Pause size={16} /> Pause</>}
                </button>
                <button type="button" onClick={next}
                  className="flex items-center justify-center gap-1 rounded-full bg-mf-lime text-black font-semibold py-3 text-sm hover:bg-mf-lime-hover transition-colors mf-focus">
                  {index === steps.length - 1 ? <><CheckCircle2 size={16} /> Done</> : <>Next <ChevronRight size={16} /></>}
                </button>
              </div>
            </div>
          </div>
          {/* overall progress */}
          <div className="relative px-5 sm:px-8 pb-5">
            <div className="flex justify-between text-xs text-mf-muted mb-2">
              <span>Move {index + 1} of {steps.length}</span>
              <span data-testid="warmup-player-left">{formatClock(left)} left</span>
            </div>
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div className="h-full bg-mf-lime origin-left" style={{ transform: `scaleX(${1 - left / total})` }} />
            </div>
          </div>
        </>
      )}
    </div>,
    document.body,
  )
}

export default WarmupPlayer
