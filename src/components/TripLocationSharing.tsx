import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { Check, LoaderCircle, MapPin, Radio, ShieldCheck, Square } from 'lucide-react'
import { supabase } from '../lib/backend'
import { broadcastLocationStopped, closeTripLocationChannel, persistAndBroadcastLocation, startNativeLocationWatch, stopNativeLocationWatch, subscribeToTripLocations, type LocationFix } from '../lib/backgroundLocation'
import type { Member } from '../types'

export type LiveLocationMarker = { userId: string; name: string; initials: string; color: string; latitude: number; longitude: number; updatedAt: string }
type Session = { id: string; endsAt: string }
type Props = { tripId: string; tripName: string; members: Member[]; onLocations: Dispatch<SetStateAction<LiveLocationMarker[]>> }

export function TripLocationSharing({ tripId, tripName, members, onLocations }: Props) {
  const [session, setSession] = useState<Session | null>(null)
  const [visibleLocations, setVisibleLocations] = useState<LiveLocationMarker[]>([])
  const [watching, setWatching] = useState(false)
  const [duration, setDuration] = useState(4)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const native = Capacitor.isNativePlatform()
  const memberById = useMemo(() => new Map(members.map((member) => [member.id, member])), [members])
  const present = useCallback((userId: string, latitude: number, longitude: number, updatedAt: string) => {
    const updated = Date.parse(updatedAt)
    if (!Number.isFinite(updated) || Date.now() - updated > 10 * 60_000 || Date.now() < updated - 60_000) return
    const member = memberById.get(userId)
    const position = { userId, name: member?.name || 'Trip member', initials: member?.initials || '•', color: member?.color || '#6e9a80', latitude, longitude, updatedAt }
    setVisibleLocations((current) => [...current.filter((item) => item.userId !== userId), position])
    onLocations((current) => [...current.filter((item) => item.userId !== userId), position])
  }, [memberById, onLocations])

  useEffect(() => {
    if (!supabase) return
    let active = true
    void supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) return
      const { data: ownSession } = await supabase!.from('location_sharing_sessions').select('id, ends_at').eq('trip_id', tripId).eq('user_id', data.user.id).eq('status', 'active').gt('ends_at', new Date().toISOString()).maybeSingle()
      if (active && ownSession) setSession({ id: ownSession.id, endsAt: ownSession.ends_at })
      const { data: rows } = await supabase!.from('live_locations').select('user_id, latitude, longitude, updated_at').eq('trip_id', tripId)
      if (active) (rows ?? []).forEach((row) => present(row.user_id, row.latitude, row.longitude, row.updated_at))
    })
    const channel = subscribeToTripLocations(tripId, (location) => { if (active) present(location.userId, location.latitude, location.longitude, location.updatedAt) }, (userId) => { if (active) { const remove = (current: LiveLocationMarker[]) => current.filter((item) => item.userId !== userId); setVisibleLocations(remove); onLocations(remove) } })
    const prune = window.setInterval(() => { const fresh = (current: LiveLocationMarker[]) => current.filter((item) => Date.now() - Date.parse(item.updatedAt) < 10 * 60_000); setVisibleLocations(fresh); onLocations(fresh) }, 30_000)
    return () => { active = false; window.clearInterval(prune); void supabase?.removeChannel(channel) }
  }, [tripId, onLocations, present])

  const startWatcher = async (activeSession: Session, userId: string) => {
    await startNativeLocationWatch({
      onFix: (fix: LocationFix) => { void persistAndBroadcastLocation({ tripId, userId, sessionId: activeSession.id, fix }).catch((reason) => setError(reason instanceof Error ? reason.message : 'Location update did not reach your trip.')) },
      onError: (message) => setError(message),
    })
  }

  const startSharing = async () => {
    if (!supabase) { setError('Location sharing needs a connected Supabase project.'); return }
    if (!native) { setError('Continuous live sharing is available in the Android and iOS apps. The web app cannot track location in the background.'); return }
    setBusy(true); setError(''); setInfo('')
    let activeSession: Session | null = null
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser()
      if (authError || !auth.user) throw new Error('Sign in before sharing your location.')
      if (Capacitor.getPlatform() === 'android') { let permission = await LocalNotifications.checkPermissions(); if (permission.display === 'prompt' || permission.display === 'prompt-with-rationale') permission = await LocalNotifications.requestPermissions(); if (permission.display !== 'granted') throw new Error('Allow notifications so Android can show the required active location-sharing notice.') }
      await supabase.from('location_sharing_sessions').update({ status: 'expired' }).eq('trip_id', tripId).eq('user_id', auth.user.id).eq('status', 'active').lte('ends_at', new Date().toISOString())
      const { data: existing } = await supabase.from('location_sharing_sessions').select('id, ends_at').eq('trip_id', tripId).eq('user_id', auth.user.id).eq('status', 'active').gt('ends_at', new Date().toISOString()).maybeSingle()
      if (existing) { activeSession = { id: existing.id, endsAt: existing.ends_at } }
      else {
        const now = new Date()
        const endsAt = new Date(now.getTime() + duration * 60 * 60_000).toISOString()
        const { data, error: insertError } = await supabase.from('location_sharing_sessions').insert({ trip_id: tripId, user_id: auth.user.id, status: 'active', consented_at: now.toISOString(), started_at: now.toISOString(), ends_at: endsAt }).select('id, ends_at').single()
        if (insertError || !data) throw insertError ?? new Error('The sharing session could not be saved.')
        activeSession = { id: data.id, endsAt: data.ends_at }
      }
      setSession(activeSession)
      await startWatcher(activeSession, auth.user.id)
      setWatching(true)
      setInfo(existing ? 'Location updates resumed. Trip members can see your recent position.' : `Sharing with this trip until ${new Date(activeSession.endsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`)
    } catch (reason) {
      setSession(null)
      if (activeSession && supabase) await supabase.from('location_sharing_sessions').update({ status: 'stopped', stopped_at: new Date().toISOString() }).eq('id', activeSession.id)
      setError(reason instanceof Error ? reason.message : 'Location sharing could not start.')
    } finally { setBusy(false) }
  }

  const stopSharing = async () => {
    if (!supabase || !session) return
    setBusy(true); setError(''); setInfo('')
    try {
      await stopNativeLocationWatch()
      setWatching(false)
      const { data: auth } = await supabase.auth.getUser()
      if (!auth.user) throw new Error('Sign in again to end this sharing session.')
      const { error: updateError } = await supabase.from('location_sharing_sessions').update({ status: 'stopped', stopped_at: new Date().toISOString() }).eq('id', session.id).eq('user_id', auth.user.id)
      if (updateError) throw updateError
      setSession(null)
      const { error: deleteError } = await supabase.from('live_locations').delete().eq('trip_id', tripId).eq('user_id', auth.user.id)
      if (deleteError) throw deleteError
      const removeSelf = (current: LiveLocationMarker[]) => current.filter((item) => item.userId !== auth.user!.id)
      setVisibleLocations(removeSelf); onLocations(removeSelf)
      let stopNotice = 'Location sharing stopped.'
      try { await broadcastLocationStopped(tripId, auth.user.id) } catch { stopNotice = 'Sharing is stopped. Other devices may show the last timestamped marker briefly.' }
      await closeTripLocationChannel(tripId)
      setInfo(stopNotice)
    } catch (reason) { setError(`${reason instanceof Error ? reason.message : 'Could not stop sharing.'} The watcher was stopped on this device; reconnect to finish updating the trip.`) }
    finally { setBusy(false) }
  }

  const remaining = session ? Math.max(0, Math.ceil((Date.parse(session.endsAt) - Date.now()) / 60_000)) : 0
  useEffect(() => {
    if (!session || busy) return
    const timer = window.setInterval(() => { if (Date.now() >= Date.parse(session.endsAt)) void stopSharing() }, 5000)
    return () => window.clearInterval(timer)
  }, [session, busy])

  return <section className="location-sharing-panel">
    <div className="location-sharing-head"><div className="location-sharing-icon"><MapPin size={16}/></div><div><b>Live location</b><small>{session ? `Visible to members of ${tripName}` : 'Share your current position with this trip'}</small></div>{session && <span className="sharing-live"><i/> {watching ? 'LIVE' : 'SESSION ON'}</span>}</div>
    {session ? <div className="location-sharing-controls"><span><Radio size={14}/> Sharing enabled · about {Math.floor(remaining / 60)}h {String(remaining % 60).padStart(2, '0')}m left</span><div className="location-actions">{!watching && <button className="button button-quiet" disabled={busy} onClick={() => void startSharing()}>{busy ? <LoaderCircle size={14}/> : <MapPin size={14}/>} Resume updates</button>}<button className="button button-quiet" disabled={busy} onClick={() => void stopSharing()}>{busy ? <LoaderCircle size={14}/> : <Square size={13}/>} Stop sharing</button></div></div> : <div className="location-sharing-controls"><label>Duration<select value={duration} onChange={(event) => setDuration(Number(event.target.value))}><option value={1}>1 hour</option><option value={4}>4 hours</option><option value={8}>8 hours</option></select></label><span className="location-consent"><ShieldCheck size={14}/> Only this trip's members can see your live position. Stop at any time.</span><button className="button button-quiet" disabled={busy} onClick={() => void startSharing()}>{busy ? <LoaderCircle size={14}/> : <MapPin size={14}/>} Start sharing</button></div>}
    {visibleLocations.length > 0 && <div className="location-participants">{visibleLocations.map((location) => <span key={location.userId}><i style={{ background: location.color }}/><b>{location.name}</b><small>Last update {new Date(location.updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small></span>)}</div>}
    {!native && !session && <small className="location-note">Requires the native app for background updates. Browser location is not used for continuous sharing.</small>}
    {info && <small className="location-info"><Check size={13}/>{info}</small>}{error && <small className="location-error" role="alert">{error}</small>}
  </section>
}
