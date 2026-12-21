// React wrapper around hooks/foodModels.js: model state, one-time download progress, photo analysis.
import { useCallback, useEffect, useState } from 'react'
import { analyzePhoto, foodModelsLoaded, loadFoodModels } from './foodModels'

export default function useFoodRecognition() {
  const [state, setState] = useState(foodModelsLoaded() ? 'ready' : 'idle')   // idle | loading | ready | error
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    if (foodModelsLoaded()) { setState('ready'); return true }
    setState('loading'); setError(null)
    try {
      await loadFoodModels((p) => setProgress(p))
      setState('ready')
      return true
    } catch (e) {
      setError(e.message); setState('error')
      return false
    }
  }, [])

  useEffect(() => { if (foodModelsLoaded()) setState('ready') }, [])

  const analyze = useCallback(async (img) => {
    if (!(await load())) throw new Error('models not loaded')
    return analyzePhoto(img)
  }, [load])

  return { state, progress, error, load, analyze }
}
