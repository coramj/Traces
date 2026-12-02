import { Capacitor, registerPlugin } from '@capacitor/core'
import type { BackgroundGeolocationPlugin } from '@capacitor-community/background-geolocation'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from './backend'

export type LocationFix = { latitude: number; longitude: number; accuracy: number; heading: number | null; speed: number | null; timestamp: number }
const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>('BackgroundGeolocation')
let activeWatcher: string | null = null
let lastSentAt = 0
const publisherChannels = new Map<string, { channel: RealtimeChannel; ready: Promise<void> }>()

/** Native watcher adapter. Call only after a persisted, user-confirmed sharing session exists. */
export async function startNativeLocationWatch(handlers: { onFix: (fix: LocationFix) => void; onError: (message: string) => void }) {
  if (!Capacitor.isNativePlatform()) throw new Error('Continuous location sharing is only available in the native Android and iOS apps.')
  if (activeWatcher) return activeWatcher
  activeWatcher = await BackgroundGeolocation.addWatcher({
    backgroundTitle: 'TRACES is sharing your location',
    backgroundMessage: 'Location sharing is on. Open TRACES to stop it.',
    requestPermissions: true,
    stale: false,
    distanceFilter: 25,
  }, (location, error) => {
    if (error) { handlers.onError(error.message || 'Location permission or GPS is unavailable.'); return }
    if (!location || location.time === null || Date.now() - lastSentAt < 15_000) return
    lastSentAt = Date.now()
    handlers.onFix({ latitude: location.latitude, longitude: location.longitude, accuracy: location.accuracy ?? 0, heading: location.bearing ?? null, speed: location.speed ?? null, timestamp: location.time })
  })
  return activeWatcher
}

export async function stopNativeLocationWatch() {
  if (!activeWatcher) return
  const id = activeWatcher
  activeWatcher = null
  lastSentAt = 0
  await BackgroundGeolocation.removeWatcher({ id })
}

export function subscribeToTripLocations(tripId: string, onLocation: (payload: LocationFix & { userId: string; updatedAt: string }) => void, onStop?: (userId: string) => void) {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase.channel(`trip:${tripId}:location`, { config: { private: true } }).on('broadcast', { event: 'location' }, ({ payload }) => {
    if (typeof payload?.userId !== 'string' || typeof payload?.latitude !== 'number' || typeof payload?.longitude !== 'number' || typeof payload?.updatedAt !== 'string') return
    onLocation(payload as LocationFix & { userId: string; updatedAt: string })
  }).on('broadcast', { event: 'location_stopped' }, ({ payload }) => { if (typeof payload?.userId === 'string') onStop?.(payload.userId) }).subscribe()
}

async function getPublisherChannel(tripId: string) {
  if (!supabase) throw new Error('Supabase is not configured.')
  const cached = publisherChannels.get(tripId)
  if (cached) { await cached.ready; return cached.channel }
  const channel = supabase.channel(`trip:${tripId}:location`, { config: { private: true } })
  let clearTimeoutId = 0
  const ready = new Promise<void>((resolve, reject) => {
    clearTimeoutId = window.setTimeout(() => reject(new Error('Realtime location channel timed out.')), 12_000)
    channel.subscribe((status, error) => {
      if (status === 'SUBSCRIBED') { window.clearTimeout(clearTimeoutId); resolve() }
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') { window.clearTimeout(clearTimeoutId); reject(error ?? new Error('Realtime location channel was rejected.')) }
    })
  })
  publisherChannels.set(tripId, { channel, ready })
  try { await ready; return channel } catch (error) { publisherChannels.delete(tripId); await supabase.removeChannel(channel); throw error }
}

export async function closeTripLocationChannel(tripId: string) {
  const entry = publisherChannels.get(tripId)
  if (!entry || !supabase) return
  publisherChannels.delete(tripId)
  await supabase.removeChannel(entry.channel)
}

export async function broadcastLocationStopped(tripId: string, userId: string) {
  const channel = await getPublisherChannel(tripId)
  const result = await channel.send({ type: 'broadcast', event: 'location_stopped', payload: { userId } })
  if (result !== 'ok') throw new Error('Trip members may see the last shared marker until it expires.')
}

export async function persistAndBroadcastLocation(input: { tripId: string; userId: string; sessionId: string; fix: LocationFix }) {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { tripId, userId, sessionId, fix } = input
  if (fix.latitude < -90 || fix.latitude > 90 || fix.longitude < -180 || fix.longitude > 180 || Date.now() - fix.timestamp > 60_000) throw new Error('The GPS position is invalid or stale.')
  const { data: session, error: sessionError } = await supabase.from('location_sharing_sessions').select('status, ends_at, consented_at').eq('id', sessionId).eq('trip_id', tripId).eq('user_id', userId).maybeSingle()
  if (sessionError || !session || session.status !== 'active' || Date.parse(session.ends_at) <= Date.now() || !session.consented_at) throw new Error('Location sharing is not active for this trip.')
  const updatedAt = new Date().toISOString()
  const row = { trip_id: tripId, user_id: userId, session_id: sessionId, latitude: fix.latitude, longitude: fix.longitude, accuracy: fix.accuracy, heading: fix.heading, speed: fix.speed, updated_at: updatedAt }
  const { error: saveError } = await supabase.from('live_locations').upsert(row, { onConflict: 'trip_id,user_id' })
  if (saveError) throw saveError
  const channel = await getPublisherChannel(tripId)
  const result = await channel.send({ type: 'broadcast', event: 'location', payload: { userId, ...fix, updatedAt } })
  if (result !== 'ok') throw new Error('The location was saved but could not be broadcast.')
}
