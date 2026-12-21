import { create } from 'zustand'

const useSessionStore = create((set) => ({
  sessionId: null,
  exerciseType: null,
  mode: null,
  reps: [],
  isActive: false,
  isPaused: false,
  injuryFlags: [],
  currentAccuracy: 0,
  currentRepCount: 0,
  injuryRiskScore: 0,

  startSession: (sessionId, exerciseType, mode) =>
    set({
      sessionId,
      exerciseType,
      mode,
      isActive: true,
      isPaused: false,
      reps: [],
      injuryFlags: [],
      currentRepCount: 0,
      currentAccuracy: 0,
      injuryRiskScore: 0,
    }),

  addRep: (repData) =>
    set((state) => ({
      reps: [...state.reps, repData],
      currentRepCount: state.reps.length + 1,
    })),

  addInjuryFlag: (flag) =>
    set((state) => ({
      injuryFlags: [...state.injuryFlags, flag],
    })),

  updateAccuracy: (accuracy) =>
    set({ currentAccuracy: accuracy }),

  updateInjuryRisk: (score) =>
    set({ injuryRiskScore: score }),

  pauseSession: () => set({ isPaused: true }),

  resumeSession: () => set({ isPaused: false }),

  endSession: () =>
    set({
      isActive: false,
      isPaused: false,
    }),

  clearSession: () =>
    set({
      sessionId: null,
      exerciseType: null,
      mode: null,
      reps: [],
      isActive: false,
      isPaused: false,
      injuryFlags: [],
      currentRepCount: 0,
      currentAccuracy: 0,
      injuryRiskScore: 0,
    }),
}))

export default useSessionStore
