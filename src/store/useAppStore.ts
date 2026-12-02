import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { localMember } from '../data'
import type { Memory, Trip } from '../types'

type State = { trips: Trip[]; memories: Memory[]; activeTripId: string; setActiveTrip: (id: string) => void; addTrip: (trip: Trip) => void; addMemory: (memory: Memory) => void; updateMemory: (memory: Memory) => void; setCloudJournal: (trips: Trip[], memories: Memory[], name?: string, bio?: string, userId?: string) => void; profileName: string; profileBio: string; setProfile: (name: string, bio: string) => void; currentMember: typeof localMember }
export const useAppStore = create<State>()(persist((set) => ({
  trips: [], memories: [], activeTripId: '', profileName: '', profileBio: '', currentMember: localMember,
  setActiveTrip: (id) => set({ activeTripId: id }),
  addTrip: (trip) => set((state) => ({ trips: [trip, ...state.trips], activeTripId: trip.id })),
  addMemory: (memory) => set((state) => ({ memories: [memory, ...state.memories] })),
  updateMemory: (memory) => set((state) => ({ memories: state.memories.map((item) => item.id === memory.id ? memory : item) })),
  setCloudJournal: (trips, memories, profileName, profileBio, userId) => set((state) => { const localTrips = state.trips.filter((trip) => trip.localOnly); const localMemories = state.memories.filter((memory) => memory.localOnly); const combinedTrips = [...trips, ...localTrips]; return { trips: combinedTrips, memories: [...memories, ...localMemories], activeTripId: combinedTrips.some((trip) => trip.id === state.activeTripId) ? state.activeTripId : combinedTrips[0]?.id || '', profileName: profileName || state.profileName, profileBio: profileBio || state.profileBio, currentMember: { ...state.currentMember, id: userId || state.currentMember.id, name: profileName || state.profileName, initials: (profileName || state.profileName).split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() } } }),
  setProfile: (profileName, profileBio) => set({ profileName, profileBio }),
}), { name: 'traces-local-journal-v2', partialize: (state) => ({ trips: state.trips, memories: state.memories, activeTripId: state.activeTripId, profileName: state.profileName, profileBio: state.profileBio }) }))
