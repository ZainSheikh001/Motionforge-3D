import { useEffect, useRef, useState, useCallback } from 'react'
import { PERFORMANCE } from '../utils/constants'
import { initPoseModel, prefetchFiles, withTimeout, MODEL_FILES, SHARED_FILES, PoseInitCancelled, LOAD_ERROR } from './poseInit'

/** A readable reason for a <video> error (MediaError codes). */
export function videoErrorText(err) {
  if (err?.code === 4) return "This video format can't be played in this browser (for example HEVC / H.265). Use an MP4 (H.264) or WebM file."
  if (err?.code === 3) return 'The video could not be decoded. Try another MP4 (H.264) or WebM file.'
  return 'Video failed to load or decode.'
}

// MediaPipe is SELF-HOSTED (public/mediapipe/, copied from node_modules by
// scripts/copy-mediapipe.mjs, versions pinned in package.json) and exposed as window globals
// by the <script> tags in index.html — no CDN, works offline, cached by the PWA.
const ASSET_BASE = '/mediapipe/'
const getPose = () => window.Pose
const getCamera = () => window.Camera

/**
 * Pose detection for the live workout page.
 *   initPose({ mode: 'camera' | 'file' }) → true when ready (camera running / clip PLAYING),
 *     false on error or when cancelled by a newer init / stop. Stages: loading (real download
 *     progress) → warming → ready; each bounded by POSE_INIT_TIMEOUT_MS; file mode falls back
 *     heavy → full → lite. Never an infinite spinner.
 *   stopCamera() stops the camera / clip loop and releases the camera; the loaded Pose is kept
 *     (switching webcam ↔ file reuses it when the model matches) and closed on unmount.
 */
const usePoseDetection = (onResults) => {
  const videoRef = useRef(null)
  const poseRef = useRef(null)            // { pose, complexity } once ready
  const cameraRef = useRef(null)
  const genRef = useRef(0)                // bumps on every init / stop — older inits cancel
  const fetchedRef = useRef(new Set())    // asset URLs already downloaded this page load
  const isFileModeRef = useRef(false)
  const fileLoopActiveRef = useRef(false)
  const fileRafRef = useRef(null)
  const filePlayingHandlerRef = useRef(null)
  const fileSendingRef = useRef(false)
  const warmingRef = useRef(false)        // warm-up inference: its (empty) result isn't a frame
  const onResultsRef = useRef(onResults)
  const [isReady, setIsReady] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [stage, setStage] = useState({ stage: 'idle' })
  const [fps, setFps] = useState(0)
  const [error, setError] = useState(null)
  const frameCountRef = useRef(0)
  const lastFpsTimeRef = useRef(0)
  const lowFpsWindowsRef = useRef(0)      // webcam on the full model: consecutive windows < MIN_FPS
  const [modelComplexity, setModelComplexity] = useState(null)

  // Keep callback ref fresh without re-initialising pose
  useEffect(() => {
    onResultsRef.current = onResults
  }, [onResults])

  const stopFileLoop = useCallback(() => {
    fileLoopActiveRef.current = false
    fileSendingRef.current = false
    if (fileRafRef.current != null) {
      cancelAnimationFrame(fileRafRef.current)
      fileRafRef.current = null
    }
    const v = videoRef.current
    if (v && filePlayingHandlerRef.current) {
      v.removeEventListener('playing', filePlayingHandlerRef.current)
      filePlayingHandlerRef.current = null
    }
    isFileModeRef.current = false
    v?.pause()
  }, [])

  const handleResults = useCallback((results) => {
    if (warmingRef.current) return
    frameCountRef.current++
    const now = Date.now()
    if (!lastFpsTimeRef.current) lastFpsTimeRef.current = now
    const elapsed = now - lastFpsTimeRef.current
    if (elapsed >= 1000) {
      const measuredFps = Math.round((frameCountRef.current * 1000) / elapsed)
      setFps(measuredFps)
      frameCountRef.current = 0
      lastFpsTimeRef.current = now
      // File mode: throttle playback to what this device can analyse, so a frame stays on
      // screen until its own analysis is done (slow device → slow motion, never a desynced
      // skeleton).
      if (isFileModeRef.current && videoRef.current) {
        videoRef.current.playbackRate = Math.min(1, Math.max(0.15, measuredFps / PERFORMANCE.TARGET_FPS))
      }
      // webcam: the full model only while it keeps ≥ MIN_FPS — otherwise drop to lite (frame
      // rate matters more than precision for real motion)
      const cur = poseRef.current
      if (cameraRef.current && cur?.complexity > 0) {
        lowFpsWindowsRef.current = measuredFps < PERFORMANCE.MIN_FPS ? lowFpsWindowsRef.current + 1 : 0
        if (lowFpsWindowsRef.current >= PERFORMANCE.LOW_FPS_WINDOWS) {
          lowFpsWindowsRef.current = 0
          cur.complexity = 0
          cur.pose.setOptions({ modelComplexity: 0 })
          setModelComplexity(0)
        }
      }
    }
    if (onResultsRef.current) onResultsRef.current(results)
  }, [])

  const createPose = useCallback((complexity) => {
    const PoseClass = getPose()
    if (!PoseClass) throw new Error('MediaPipe script not loaded')
    const pose = new PoseClass({ locateFile: (file) => `${ASSET_BASE}${file}` })
    pose.setOptions({
      // camera: the lite model (real motion can't be slowed down — frame rate matters most);
      // file playback can afford the heavier, more precise model (the playback throttle means
      // a slower model just plays slower)
      modelComplexity: complexity,
      smoothLandmarks: true,
      enableSegmentation: false,
      smoothSegmentation: false,
      minDetectionConfidence: PERFORMANCE.LANDMARK_CONFIDENCE,
      minTrackingConfidence: PERFORMANCE.LANDMARK_CONFIDENCE,
    })
    pose.onResults((results) => handleResults(results))
    return pose
  }, [handleResults])

  /** Download the model (+ shared wasm / graph on first use) with real byte progress. */
  const prefetch = useCallback(async (complexity, onProgress) => {
    const urls = [...SHARED_FILES, MODEL_FILES[complexity]].map((f) => `${ASSET_BASE}${f}`)
      .filter((u) => !fetchedRef.current.has(u))
    if (!urls.length) return
    await prefetchFiles(urls, { onProgress })
    for (const u of urls) fetchedRef.current.add(u)
  }, [])

  /** First inference on a tiny blank canvas — loads the model graph before frames arrive. */
  const warmUp = useCallback(async (pose) => {
    const c = document.createElement('canvas')
    c.width = 64; c.height = 64
    warmingRef.current = true
    try { await pose.send({ image: c }) } finally { warmingRef.current = false }
  }, [])

  const initPose = useCallback(async (options = {}) => {
    const mode = options.mode === 'file' ? 'file' : 'camera'
    if (!videoRef.current) return false
    const gen = ++genRef.current
    const cancelled = () => gen !== genRef.current
    setIsLoading(true)
    setIsReady(false)
    setError(null)

    try {
      if (!getPose() || !getCamera()) throw new Error('MediaPipe scripts failed to load — refresh the page.')
      const video = videoRef.current
      if (mode === 'file' && !(video.currentSrc || video.src || '').trim()) {
        throw new Error('Choose a video file first (MP4 or WebM).')
      }
      const { pose, complexity } = await initPoseModel({
        createPose, timeoutMs: PERFORMANCE.POSE_INIT_TIMEOUT_MS,
        complexities: mode === 'file' ? PERFORMANCE.FILE_MODEL_ORDER : PERFORMANCE.CAMERA_MODEL_ORDER,
        // webcam: a FRESH Pose per session with no warm-up frame on its graph — MediaPipe's
        // landmark smoothing / tracking state then starts clean, exactly as before the init
        // rewrite (reusing it across sessions was the only pose-pipeline change since)
        prefetch, warmUp: mode === 'file' ? warmUp : null, isCancelled: cancelled,
        existing: mode === 'file' ? poseRef.current : null,
        onStage: (s) => { if (!cancelled()) setStage(s) },
      })
      if (poseRef.current && poseRef.current.pose !== pose) { try { poseRef.current.pose.close() } catch { /* closed */ } }
      poseRef.current = { pose, complexity }

      if (mode === 'file') {
        await withTimeout(new Promise((resolve, reject) => {
          // E2E 2026-12-06: a format the browser can't decode (e.g. HEVC / H.265 without hardware support) has already
          // failed when the file was chosen — say so at once instead of after the 30 s timeout
          if (video.error) { reject(new Error(videoErrorText(video.error))); return }
          if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) { resolve(); return }
          const onData = () => { cleanup(); resolve() }
          const onErr = () => { cleanup(); reject(new Error(videoErrorText(video.error))) }
          const cleanup = () => { video.removeEventListener('loadeddata', onData); video.removeEventListener('error', onErr) }
          video.addEventListener('loadeddata', onData)
          video.addEventListener('error', onErr)
        }), PERFORMANCE.POSE_INIT_TIMEOUT_MS, 'The video did not load.')
        if (cancelled()) throw new PoseInitCancelled()
        video.playbackRate = 1
        isFileModeRef.current = true
        fileLoopActiveRef.current = true

        const runFrame = () => {
          fileRafRef.current = null
          const p = poseRef.current?.pose
          if (!fileLoopActiveRef.current || !videoRef.current || !p) return
          const v = videoRef.current
          if (v.ended) {
            if (v.loop) { v.currentTime = 0; v.play().catch(() => {}) } else { fileLoopActiveRef.current = false; return }
          }
          if (v.paused) return
          // schedule the next frame now; fileSendingRef prevents overlapping sends
          fileRafRef.current = requestAnimationFrame(runFrame)
          if (!fileSendingRef.current) {
            fileSendingRef.current = true
            p.send({ image: v }).catch(() => { /* frame drop */ }).finally(() => { fileSendingRef.current = false })
          }
        }
        const onPlaying = () => {
          if (!fileLoopActiveRef.current || fileRafRef.current != null || videoRef.current?.paused) return
          fileRafRef.current = requestAnimationFrame(runFrame)
        }
        filePlayingHandlerRef.current = onPlaying
        video.addEventListener('playing', onPlaying)
        // ready only once the clip is actually PLAYING (the model is loaded first — no deadlock:
        // the model never waits for frames, frames wait for the model)
        await withTimeout(new Promise((resolve, reject) => {
          const onPlay = () => { video.removeEventListener('playing', onPlay); resolve() }
          video.addEventListener('playing', onPlay)
          video.play().catch((e) => { video.removeEventListener('playing', onPlay); reject(e) })
          if (!video.paused && video.readyState >= 3) { video.removeEventListener('playing', onPlay); resolve() }
        }), PERFORMANCE.POSE_INIT_TIMEOUT_MS, 'The video did not start playing.')
        if (cancelled()) throw new PoseInitCancelled()
        onPlaying()
      } else {
        const CameraClass = getCamera()
        const camera = new CameraClass(video, {
          onFrame: async () => {
            const p = poseRef.current?.pose
            if (p && videoRef.current) await p.send({ image: videoRef.current })
          },
          width: 640, height: 480, facingMode: 'user',
        })
        await camera.start()
        if (cancelled()) { stopStream(camera, video); throw new PoseInitCancelled() }
        cameraRef.current = camera
      }

      lowFpsWindowsRef.current = 0
      setModelComplexity(complexity)
      setIsReady(true)
      setIsLoading(false)
      setStage({ stage: 'ready', complexity })
      return true
    } catch (err) {
      if (err instanceof PoseInitCancelled || cancelled()) return false     // a newer init / stop took over
      stopFileLoop()
      setError(err?.name === 'PoseInitError' ? LOAD_ERROR : (err?.message || 'Failed to start pose tracking'))
      setStage({ stage: 'error' })
      setIsLoading(false)
      return false
    }
  }, [createPose, prefetch, warmUp, stopFileLoop])

  const stopCamera = useCallback(() => {
    genRef.current++                                         // cancels any init in flight
    const v = videoRef.current
    if (v) v.playbackRate = 1
    stopFileLoop()
    if (cameraRef.current) {
      stopStream(cameraRef.current, v)
      cameraRef.current = null
    }
    setIsReady(false)
    setIsLoading(false)
    setStage({ stage: 'idle' })
    setFps(0)
    frameCountRef.current = 0
    lastFpsTimeRef.current = 0
  }, [stopFileLoop])

  // unmount: stop everything and release the model
  useEffect(() => () => {
    stopCamera()
    try { poseRef.current?.pose?.close() } catch { /* already closed */ }
    poseRef.current = null
  }, [stopCamera])

  return { videoRef, isReady, isLoading, stage, fps, modelComplexity, error, initPose, stopCamera }
}

/** Stop the camera AND release its stream (the camera light goes off). */
function stopStream(camera, video) {
  try { camera.stop() } catch { /* already stopped */ }
  const s = video?.srcObject
  if (s?.getTracks) { s.getTracks().forEach((t) => t.stop()); video.srcObject = null }
}

export default usePoseDetection
