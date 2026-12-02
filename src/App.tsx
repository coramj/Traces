import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Camera as NativeCamera, CameraResultType, CameraSource } from '@capacitor/camera'
import { Capacitor } from '@capacitor/core'
import { Geolocation } from '@capacitor/geolocation'
import { ArrowDown, ArrowLeft, ArrowRight, Bell, CalendarDays, Camera, Check, ChevronDown, ChevronRight, CircleHelp, Compass, Ellipsis, Filter, Globe2, Heart, ImagePlus, Layers2, LoaderCircle, LogOut, MapPin, Menu, MessageCircle, MoreHorizontal, Plus, Search, Send, Share2, ShieldCheck, Sparkles, Upload, Users, X } from 'lucide-react'
import { AvatarStack } from './components/AvatarStack'
const MapView = lazy(() => import('./components/MapView').then((module) => ({ default: module.MapView })))
import { MapLocationPicker } from './components/MapLocationPicker'
import { TraceMark } from './components/TraceMark'
import { createCloudTrip, hasSupabase, loadCloudJournal, supabase, uploadCloudMemory } from './lib/backend'
import { formatDate, initials } from './lib/format'
import { useAppStore } from './store/useAppStore'
import { readLocalPhoto, savePhotoLocally } from './lib/localPhotoStore'
import type { ChatMessage, Memory, Trip } from './types'

const navItems = [
  { to: '/', label: 'My trips', icon: Compass, end: true },
  { to: '/memories', label: 'Memories', icon: ImagePlus },
  { to: '/trace', label: 'Ask Trace', icon: MessageCircle },
]
function TraceLogo() { return <Link to="/" className="brand"><TraceMark size="sm" /><span>traces<span className="brand-dot">.</span></span></Link> }
function cloudErrorMessage(reason: unknown) {
  if (typeof reason === 'object' && reason !== null && 'message' in reason && typeof reason.message === 'string') {
    const message = reason.message
    if (/relation .* does not exist|could not find the table|schema cache.*(?:profiles|trips|memories)/i.test(message)) {
      return 'Supabase is connected, but the TRACES database migration has not been applied. Run supabase/migrations/202612020001_initial_schema.sql in the Supabase SQL Editor, then try again.'
    }
    const code = 'code' in reason && typeof reason.code === 'string' ? ` (${reason.code})` : ''
    return `${message}${code}`
  }
  if (reason instanceof Error) return reason.message
  return 'Could not load your journal. Check your connection and try again.'
}
function Sidebar({ onClose }: { onClose?: () => void }) {
  const activeTripId = useAppStore((state) => state.activeTripId)
  const trips = useAppStore((state) => state.trips)
  const setActiveTrip = useAppStore((state) => state.setActiveTrip)
  const profileName = useAppStore((state) => state.profileName)
  return <aside className="sidebar">
    <div className="sidebar-top"><TraceLogo /><button className="icon-button mobile-close" onClick={onClose}><X size={18}/></button></div>
    <NavLink to="/" className="workspace-switch" onClick={onClose}><div className="workspace-glyph">A</div><div><strong>Alex's journal</strong><small>Personal space</small></div><ChevronDown size={15}/></NavLink>
    <div className="side-section-label">YOUR SPACE</div>
    <nav className="primary-nav">{navItems.map(({ to, label, icon: Icon, end }) => <NavLink key={to} to={to} end={end} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} onClick={onClose}><Icon size={17} strokeWidth={1.8}/><span>{label}</span>{label === 'Memories' && <span className="nav-count">{useAppStore.getState().memories.length}</span>}</NavLink>)}</nav>
    <div className="trips-heading"><span>YOUR TRIPS</span><Link to="/trips/new" className="tiny-add" aria-label="Create trip" onClick={onClose}><Plus size={16}/></Link></div>
    <div className="sidebar-trips">{trips.map((trip) => <Link key={trip.id} to={`/trip/${trip.id}`} onClick={() => { setActiveTrip(trip.id); onClose?.() }} className={`side-trip ${activeTripId === trip.id ? 'selected' : ''}`}><span className="trip-color" style={{ backgroundImage: `url(${trip.cover})` }}/><span>{trip.destination.split(',')[0]}</span></Link>)}</div>
    <div className="sidebar-bottom"><div className="side-help"><div className="help-symbol"><CircleHelp size={17}/></div><span><b>Need a hand?</b><small>Our guide has you.</small></span><ChevronRight size={14}/></div><Link to="/profile" className="profile-mini"><div className="profile-avatar">{initials(profileName)}</div><span><b>{profileName}</b><small>{hasSupabase ? 'Connected account' : 'Local demo profile'}</small></span><MoreHorizontal size={17}/></Link></div>
  </aside>
}
function Shell() {
  const memories = useAppStore((state) => state.memories)
  const updateMemory = useAppStore((state) => state.updateMemory)
  useEffect(() => { memories.filter((memory) => memory.localImageId).forEach((memory) => { void readLocalPhoto(memory.localImageId!).then((blob) => { if (blob) updateMemory({ ...memory, image: URL.createObjectURL(blob) }) }) }) }, [])
  const [session, setSession] = useState<{ user: { id: string; email?: string } } | null>(null)
  const [authReady, setAuthReady] = useState(!hasSupabase)
  const [cloudLoading, setCloudLoading] = useState(false)
  const [cloudError, setCloudError] = useState('')
  const [cloudRetry, setCloudRetry] = useState(0)
  const setCloudJournal = useAppStore((state) => state.setCloudJournal)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const loc = useLocation()
  useEffect(() => {
    if (!supabase) return
    void supabase.auth.getSession().then(({ data }) => { setSession(data.session); setAuthReady(true) })
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => { setSession(nextSession); setAuthReady(true) })
    return () => subscription.subscription.unsubscribe()
  }, [])
  useEffect(() => {
    if (!hasSupabase || !authReady || !session) return
    let active = true
    setCloudLoading(true); setCloudError('')
    void (async () => { await supabase?.rpc('accept_my_trip_invitations'); const journal = await loadCloudJournal(session.user.id); if (active) setCloudJournal(journal.trips, journal.memories, journal.profile?.display_name, journal.profile?.bio, session.user.id) })().catch((error: unknown) => { if (active) setCloudError(cloudErrorMessage(error)) }).finally(() => { if (active) setCloudLoading(false) })
    return () => { active = false }
  }, [authReady, session, setCloudJournal, cloudRetry])
  useEffect(() => {
    if (!session?.user.id || !supabase) return
    const refresh = () => { void loadCloudJournal(session.user.id).then((journal) => setCloudJournal(journal.trips, journal.memories, journal.profile?.display_name, journal.profile?.bio, session.user.id)).catch(() => undefined) }
    const channel = supabase.channel(`journal:${session.user.id}`, { config: { private: true } }).on('postgres_changes', { event: '*', schema: 'public', table: 'trips' }, refresh).on('postgres_changes', { event: '*', schema: 'public', table: 'trip_members' }, refresh).on('postgres_changes', { event: '*', schema: 'public', table: 'memories' }, refresh).subscribe()
    return () => { void supabase?.removeChannel(channel) }
  }, [session?.user.id, setCloudJournal])
  useEffect(() => {
    if (!session?.user.id || !supabase) return
    let active = true
    const syncPending = async () => {
      if (!navigator.onLine) return
      const state = useAppStore.getState()
      const cloudTripIds = new Set(state.trips.filter((trip) => !trip.localOnly).map((trip) => trip.id))
      const pending = state.memories.filter((memory) => memory.cloudStatus === 'pending' && memory.localImageId && cloudTripIds.has(memory.tripId))
      for (const memory of pending) {
        try {
          const blob = await readLocalPhoto(memory.localImageId!)
          if (!blob) continue
          const file = new File([blob], `${memory.id}.jpg`, { type: blob.type || 'image/jpeg' })
          let result: Awaited<ReturnType<typeof uploadCloudMemory>> | undefined
          for (let attempt = 0; attempt < 3; attempt += 1) { try { result = await uploadCloudMemory({ file, userId: session.user.id, memory }); break } catch (reason) { if (attempt === 2) throw reason; await new Promise((resolve) => window.setTimeout(resolve, 450 * (2 ** attempt))) } }
          if (active && result) updateMemory({ ...memory, image: result.signedUrl, localOnly: false, cloudStatus: 'uploaded' })
        } catch { if (active) updateMemory({ ...memory, cloudStatus: 'pending' }) }
      }
    }
    void syncPending()
    window.addEventListener('online', syncPending)
    return () => { active = false; window.removeEventListener('online', syncPending) }
  }, [session?.user.id, updateMemory, cloudLoading])
  if (hasSupabase && !authReady) return <AuthPage loading/>
  if (hasSupabase && !session) return <AuthPage/>
  if (hasSupabase && cloudError) return <div className="cloud-error"><TraceMark size="lg"/><h1>Your journal couldn't open.</h1><p>{cloudError}</p><div className="cloud-error-actions"><button className="button button-primary" onClick={() => { setCloudError(''); setCloudRetry((attempt) => attempt + 1) }}>Try again</button><button className="button button-quiet" onClick={() => void supabase?.auth.signOut()}><LogOut size={14}/> Sign out</button></div></div>
  const title = loc.pathname.startsWith('/trip') ? 'Trip map' : loc.pathname.startsWith('/memories') ? 'Memories' : loc.pathname.startsWith('/capture') ? 'Add a memory' : loc.pathname.startsWith('/trace') ? 'Your travel companion' : loc.pathname.startsWith('/profile') ? 'Your profile' : loc.pathname.startsWith('/trips/new') ? 'New trip' : 'Your trips'
  return <div className="app-shell"><Sidebar onClose={() => setSidebarOpen(false)}/>{sidebarOpen && <button className="sidebar-scrim" onClick={() => setSidebarOpen(false)} aria-label="Close navigation"/>}<main className="main-column"><header className="mobile-header"><button className="icon-button" onClick={() => setSidebarOpen(true)}><Menu size={19}/></button><TraceLogo/><Link to="/capture" className="icon-button"><Plus size={19}/></Link></header><div className="topbar"><div className="breadcrumb"><span>JOURNAL</span><span className="crumb-slash">/</span><strong>{title}</strong></div><div className="topbar-actions"><div className="sync-pill"><span className="sync-dot"/>{hasSupabase ? 'Cloud account' : 'Local demo'}<ChevronDown size={13}/></div><button className="icon-button notification-button" aria-label="Notifications"><Bell size={17}/><i/></button><Link to="/profile" className="top-avatar">{initials(useAppStore.getState().profileName)}</Link></div></div><Routes><Route path="/" element={<HomePage/>}/><Route path="/trips/new" element={<NewTripPage/>}/><Route path="/trip/:tripId" element={<TripPage/>}/><Route path="/memories" element={<MemoriesPage/>}/><Route path="/capture" element={<CapturePage/>}/><Route path="/trace" element={<TracePage/>}/><Route path="/profile" element={<ProfilePage/>}/><Route path="*" element={<Navigate to="/" replace/>}/></Routes><footer className="app-footer"><span>Made for the moments that stay.</span><span><span className="footer-status"/> {hasSupabase ? 'Supabase account · signed media' : 'Demo data stays on this device'}</span></footer></main></div>
}
function AuthPage({ loading = false, message }: { loading?: boolean; message?: string }) {
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const callbackError = params.get('error_description') || params.get('error')
    if (callbackError) setError(callbackError.replaceAll('+', ' '))
  }, [])
  const signIn = async () => {
    if (!supabase || starting) return
    setError(''); setStarting(true)
    try {
      const { error: authError } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } })
      if (authError) { setError(authError.message); setStarting(false) }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Google sign-in could not start. Please try again.')
      setStarting(false)
    }
  }
  return <div className="auth-page"><div className="auth-card"><TraceLogo/><TraceMark size="lg" state={loading || starting ? 'thinking' : 'idle'} animated/><div className="eyebrow">A PLACE FOR THE MOMENTS</div><h1>{loading ? message || 'Opening your journal…' : starting ? 'Taking you to Google…' : 'Go somewhere. Keep a little of it.'}</h1><p>{loading ? 'Your trips are on their way.' : starting ? 'Your journal will be right here when you return.' : 'Sign in with Google to keep your trips, memories, and people together.'}</p>{!loading && <button className="button button-primary google-button" onClick={() => void signIn()} disabled={starting}>{starting ? <LoaderCircle className="oauth-spinner" size={15}/> : <GoogleGlyph/>}{starting ? 'Connecting to Google…' : 'Continue with Google'}</button>}{error && <small className="form-error" role="alert">{error}</small>}<span className="auth-privacy"><ShieldCheck size={13}/> Your private trips stay yours.</span></div></div>
}
function GoogleGlyph() { return <span className="google-glyph">G</span> }
function PageIntro({ eyebrow, title, description, children }: { eyebrow: string; title: ReactNode; description?: string; children?: ReactNode }) { return <div className="page-intro"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{description && <p>{description}</p>}</div>{children && <div className="intro-actions">{children}</div>}</div> }
function HomePage() {
  const trips = useAppStore((state) => state.trips)
  const memories = useAppStore((state) => state.memories)
  const [query, setQuery] = useState('')
  const visibleTrips = trips.filter((trip) => `${trip.name} ${trip.destination}`.toLowerCase().includes(query.toLowerCase()))
  if (!trips.length) return <div className="page-wrap"><div className="empty-home"><TraceMark size="lg"/><div className="eyebrow">A FRESH PAGE</div><h1>Every trip starts somewhere.</h1><p>Make a place for the people, photos, and tiny details you want to keep.</p><Link to="/trips/new" className="button button-primary"><Plus size={15}/> Plan your first trip</Link></div></div>
  const featuredTrip = trips[0]
  const tripDays = featuredTrip.start && featuredTrip.end ? Math.max(1, Math.round((new Date(`${featuredTrip.end}T12:00`).getTime() - new Date(`${featuredTrip.start}T12:00`).getTime()) / 86400000) + 1) : null
  return <div className="page-wrap"><PageIntro eyebrow="YOUR JOURNAL · 2025" title={<>Every trip leaves<br/>a little <em>trace.</em></>} description="The places you went. The people you went with. All the little things worth keeping."><Link to="/trips/new" className="button button-primary"><Plus size={16}/> Plan a trip</Link></PageIntro>
    <section className="home-highlight"><img src={featuredTrip.cover} alt=""/><div className="highlight-shade"/><div className="highlight-content"><span className="highlight-kicker"><span/> IN YOUR JOURNAL <span className="highlight-line"/> {featuredTrip.start ? formatDate(featuredTrip.start) : 'DATES TO COME'}</span><h2>{featuredTrip.name}</h2><p>{featuredTrip.destination} <span>·</span> {tripDays ? `${tripDays} days, together` : 'together, at your pace'}</p><div className="highlight-foot"><AvatarStack members={featuredTrip.members}/><span>{memories.filter((memory) => memory.tripId === featuredTrip.id).length} little moments kept</span><Link to={`/trip/${featuredTrip.id}`} className="circle-link"><ArrowRight size={17}/></Link></div></div></section>
    <div className="section-heading"><div><div className="eyebrow">THE COLLECTION</div><h2>Trips <span className="soft-count">{trips.length.toString().padStart(2, '0')}</span></h2></div><div className="section-controls"><label className="search-box"><Search size={15}/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a trip..."/><kbd>⌘ K</kbd></label><Link to="/trips/new" className="text-action">See all <ArrowRight size={14}/></Link></div></div>
    <div className="trip-grid">{visibleTrips.map((trip, index) => <TripCard key={trip.id} trip={trip} index={index}/>)}</div>
    <div className="gentle-note"><div className="note-icon"><Sparkles size={16}/></div><div><b>A note from Trace</b><p>Some trips fade around the edges. This one doesn't have to.</p></div><Link to="/trace" aria-label="Talk with Trace"><ArrowRight size={16}/></Link></div>
  </div>
}
function TripCard({ trip, index }: { trip: Trip; index: number }) {
  const memories = useAppStore((state) => state.memories)
  const memoryCount = memories.filter((memory) => memory.tripId === trip.id).length
  return <Link to={`/trip/${trip.id}`} className={`trip-card trip-card-${index}`}><div className="trip-photo"><img src={trip.cover} alt=""/><span className="photo-index">0{index + 1}</span><button className="trip-more" disabled title="Trip options are not available yet" aria-label="Trip options"><Ellipsis size={18}/></button><div className="photo-bottom"><span className="trip-place"><MapPin size={12}/>{trip.destination}</span><span className="trip-date">{trip.start ? new Date(`${trip.start}T12:00`).toLocaleDateString('en', { month: 'short' }) : 'Dates'} — {trip.end ? new Date(`${trip.end}T12:00`).toLocaleDateString('en', { month: 'short', day: 'numeric' }) : 'to come'}</span></div></div><div className="trip-card-meta"><div><h3>{trip.name}</h3><span>{memoryCount} memories <span>·</span> {trip.members.length} travelers{trip.localOnly ? ' · on this device' : ''}</span></div><AvatarStack members={trip.members} limit={3}/></div></Link>
}
function NewTripPage() {
  const addTrip = useAppStore((state) => state.addTrip)
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [destination, setDestination] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [description, setDescription] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const submit = async (event: FormEvent) => { event.preventDefault(); setSaving(true); setError(''); try { let trip: Trip; if (hasSupabase && supabase) { const { data, error: authError } = await supabase.auth.getUser(); if (authError || !data.user) throw new Error('Sign in before creating a trip.'); trip = await createCloudTrip({ name: name.trim(), destination: destination.trim(), start, end, description: description.trim() }, data.user.id) } else { trip = { id: crypto.randomUUID(), name: name.trim(), destination: destination.trim(), start, end, description: description.trim(), cover: 'https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=1200&q=85', members: [{ id: 'm3', name: 'You', initials: 'YO', color: '#a6bba5' }], localOnly: true } }; addTrip(trip); navigate(`/trip/${trip.id}`) } catch (reason) { setError(reason instanceof Error ? reason.message : 'The trip could not be saved.') } finally { setSaving(false) } }
  return <div className="form-page"><Link to="/" className="back-link"><ArrowLeft size={15}/> All trips</Link><PageIntro eyebrow="A NEW CHAPTER" title="Where to next?" description="Start with a place and a feeling. The memories can follow."><TraceMark size="lg"/></PageIntro><form className="form-card" onSubmit={(event) => void submit(event)}><label>Give this trip a name<input required value={name} onChange={(event) => setName(event.target.value)} placeholder="The summer we took it slow" maxLength={70}/></label><label>Where are you going?<div className="input-with-icon"><MapPin size={16}/><input required value={destination} onChange={(event) => setDestination(event.target.value)} placeholder="City, region or somewhere in between" maxLength={100}/></div></label><div className="form-row"><label>Leaving<input required type="date" value={start} onChange={(event) => setStart(event.target.value)}/></label><label>Coming back<input required type="date" value={end} min={start || undefined} onChange={(event) => setEnd(event.target.value)}/></label></div><label>What's the feeling?<textarea rows={3} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="A few words about what you're looking forward to..." maxLength={250}/></label>{error && <small className="form-error">{error}</small>}<div className="form-foot"><span>{hasSupabase ? 'Private to your trip members.' : 'Saved locally in demo mode.'}</span><button className="button button-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : <>Create trip <ArrowRight size={15}/></>}</button></div></form></div>
}
function TripPage() {
  const { tripId = '' } = useParams()
  const trips = useAppStore((state) => state.trips)
  const allMemories = useAppStore((state) => state.memories)
  const trip = trips.find((item) => item.id === tripId)
  const memories = allMemories.filter((item) => item.tripId === tripId)
  const [selectedId, setSelectedId] = useState<string | null>(memories[0]?.id ?? null)
  useEffect(() => { setSelectedId(memories[0]?.id ?? null) }, [tripId])
  const [filter, setFilter] = useState('All moments')
  const [mapQuery, setMapQuery] = useState('')
  const selected = memories.find((item) => item.id === selectedId)
  const [inviteOpen, setInviteOpen] = useState(false)
  const filtered = useMemo(() => memories.filter((item) => (filter === 'All moments' || item.category === filter) && `${item.title} ${item.note} ${item.location} ${item.author.name}`.toLowerCase().includes(mapQuery.toLowerCase())), [memories, filter, mapQuery])
  useEffect(() => { if (!filtered.some((item) => item.id === selectedId)) setSelectedId(filtered[0]?.id ?? null) }, [filtered, selectedId])
  const categories = ['All moments', ...Array.from(new Set(memories.map((item) => item.category)))]
  if (!trip) return <div className="page-wrap"><div className="empty-state"><Compass size={28}/><h2>That trip isn't here yet.</h2><Link to="/" className="button button-primary">Back to trips</Link></div></div>
  return <div className="trip-page">
    <div className="trip-page-heading"><div><Link to="/" className="back-link"><ArrowLeft size={14}/> YOUR TRIPS</Link><h1>{trip.name}</h1><div className="trip-subline"><MapPin size={14}/>{trip.destination}<span>·</span><CalendarDays size={14}/>{formatDate(trip.start)} — {formatDate(trip.end)}</div></div><div className="trip-head-actions"><AvatarStack members={trip.members}/><button className="button button-quiet" onClick={() => setInviteOpen(true)}><Share2 size={15}/> Invite</button><Link to="/capture" className="button button-primary"><Plus size={15}/> Add a memory</Link></div></div>
    <div className="trip-toolbar"><div className="map-view-tabs"><span className="map-tab active"><MapPin size={14}/> Map <span>{memories.length}</span></span><Link to="/memories" className="map-tab"><Layers2 size={14}/> Gallery</Link></div><div className="filter-scroll"><Filter size={14}/>{categories.map((category) => <button key={category} onClick={() => setFilter(category)} className={`filter-chip ${filter === category ? 'chosen' : ''}`}>{category}</button>)}</div></div>
    <div className="trip-map-layout"><div className="map-canvas-wrap"><Suspense fallback={<div className="map-loading"><LoaderCircle className="oauth-spinner" size={18}/> Preparing your map…</div>}><MapView memories={filtered} selectedId={selectedId} onSelect={setSelectedId}/></Suspense><div className="map-canvas-label"><Globe2 size={14}/><span>{trip.destination}</span><span className="map-separator">/</span><small>{filtered.length} moments mapped</small></div><label className="map-search"><Search size={15}/><input aria-label="Search memories on this trip" value={mapQuery} onChange={(event) => setMapQuery(event.target.value)} placeholder="Find a place or memory..."/></label><div className="map-legend"><span/><span>Photo memories</span></div></div><aside className="memory-detail-panel">{selected ? <MemoryPreview memory={selected} trip={trip}/> : <div className="preview-empty"><ImagePlus size={24}/><span>Select a memory on the map</span></div>}<div className="map-memory-list"><div className="mini-list-heading"><span>ON THIS TRIP</span><span>{filtered.length} moments</span></div>{filtered.map((memory) => <button onClick={() => setSelectedId(memory.id)} key={memory.id} className={`mini-memory ${selectedId === memory.id ? 'mini-selected' : ''}`}><img src={memory.image} alt=""/><span><b>{memory.title || memory.location}</b><small>{memory.location} · {formatDate(memory.date)}</small></span><ChevronRight size={14}/></button>)}</div></aside></div>{inviteOpen && <InviteDialog trip={trip} onClose={() => setInviteOpen(false)}/>}</div>
}
function InviteDialog({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'editor' | 'viewer'>('editor')
  const [sending, setSending] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const submit = async (event: FormEvent) => { event.preventDefault(); if (!supabase) return; setSending(true); setError(''); setStatus(''); try { const { data, error: authError } = await supabase.auth.getUser(); if (authError || !data.user) throw new Error('Sign in before inviting someone.'); const { error: insertError } = await supabase.from('trip_members').insert({ trip_id: trip.id, invited_email: email.trim().toLowerCase(), role, status: 'pending', invited_by: data.user.id }); if (insertError) throw insertError; setStatus('Invitation saved. No email was sent; ask them to sign in with this Google address.'); setEmail('') } catch (reason) { setError(reason instanceof Error ? reason.message : 'Invitation could not be saved.') } finally { setSending(false) } }
  return <div className="modal-backdrop" onClick={onClose}><section className="invite-dialog" onClick={(event) => event.stopPropagation()}><button className="modal-close" onClick={onClose}><X size={17}/></button><TraceMark size="md"/><div className="eyebrow">A FEW MORE MEMORIES</div><h2>Bring someone along.</h2><p>Invite a friend to <b>{trip.name}</b>. They can join with the Google account that uses this email.</p>{hasSupabase ? <form onSubmit={(event) => void submit(event)}><label>Email address<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="friend@example.com"/></label><label>They can<select value={role} onChange={(event) => setRole(event.target.value as 'editor' | 'viewer')}><option value="editor">Add and edit memories</option><option value="viewer">View the trip</option></select></label>{error && <small className="form-error">{error}</small>}{status && <small className="invite-status"><Check size={13}/>{status}</small>}<button className="button button-primary" disabled={sending}>{sending ? 'Saving invite…' : <>Save invitation <ArrowRight size={14}/></>}</button></form> : <div className="invite-demo-note"><ShieldCheck size={15}/> Demo invitations stay local. Configure Supabase to create real trip invitations.</div>}<button className="text-action invite-close" onClick={onClose}>Maybe later</button></section></div>
}
function MemoryPreview({ memory, trip }: { memory: Memory; trip: Trip }) { return <article className="memory-preview"><div className="preview-image"><img src={memory.image} alt={memory.title || memory.location}/><span className="preview-category">{memory.category}</span><button className="preview-more" disabled title="Memory actions are not available yet"><Ellipsis size={18}/></button></div><div className="preview-copy"><div className="preview-byline"><span className="avatar" style={{ background: memory.author.color }}>{memory.author.initials}</span><span>KEPT BY <b>{memory.author.name.toUpperCase()}</b></span><span className="byline-dot">·</span><span>{formatDate(memory.date)}</span></div><h3>{memory.title || 'A little moment'}</h3><p>{memory.note}</p><div className="preview-location"><MapPin size={14}/><span>{memory.location}</span><button aria-label="Save memory" disabled title="Save to favorites is coming next"><Heart size={16}/></button></div></div><div className="preview-trip"><span className="trip-cover-dot" style={{ backgroundImage: `url(${trip.cover})` }}/><span>PART OF <b>{trip.name}</b></span><ArrowRight size={14}/></div></article> }
function MemoriesPage() {
  const memories = useAppStore((state) => state.memories)
  const trips = useAppStore((state) => state.trips)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All memories')
  const [chosen, setChosen] = useState<Memory | null>(null)
  const categories = ['All memories', ...Array.from(new Set(memories.map((memory) => memory.category)))]
  const visible = memories.filter((memory) => (category === 'All memories' || memory.category === category) && `${memory.title} ${memory.note} ${memory.location} ${memory.author.name}`.toLowerCase().includes(query.toLowerCase()))
  return <div className="page-wrap memories-page"><PageIntro eyebrow="LITTLE THINGS, KEPT" title="The memory drawer." description="Every blurry corner and long lunch, all in one place."><Link className="button button-primary" to="/capture"><Plus size={15}/> Add memory</Link></PageIntro><div className="gallery-toolbar"><label className="search-box"><Search size={15}/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search a place, person, feeling..."/></label><div className="filter-scroll">{categories.map((item) => <button key={item} onClick={() => setCategory(item)} className={`filter-chip ${category === item ? 'chosen' : ''}`}>{item}</button>)}</div><button className="button button-quiet"><ArrowDown size={14}/> Newest</button></div><div className="memory-gallery">{visible.map((memory, index) => <button key={memory.id} className={`gallery-tile gallery-tile-${index % 4}`} onClick={() => setChosen(memory)}><img src={memory.image} alt={memory.title || memory.location}/><span className="gallery-overlay"/><span className="gallery-caption"><span>{memory.location} <i>·</i> {formatDate(memory.date)}</span><b>{memory.title || 'Untitled moment'}</b><small><span className="tiny-author" style={{ background: memory.author.color }}>{memory.author.initials}</span> {memory.author.name}</small></span><span className="gallery-category">{memory.category}</span></button>)}</div>{chosen && <MemoryModal memory={chosen} trip={trips.find((trip) => trip.id === chosen.tripId)} onClose={() => setChosen(null)}/>}</div>
}
function MemoryModal({ memory, trip, onClose }: { memory: Memory; trip?: Trip; onClose: () => void }) {
  const updateMemory = useAppStore((state) => state.updateMemory)
  const [retrying, setRetrying] = useState(false)
  const [error, setError] = useState('')
  const retryUpload = async () => { if (!memory.localImageId || !supabase) return; setRetrying(true); setError(''); try { const blob = await readLocalPhoto(memory.localImageId); if (!blob) throw new Error('The saved photo could not be found on this device.'); const { data, error: authError } = await supabase.auth.getUser(); if (authError || !data.user) throw new Error('Sign in again before retrying.'); const file = new File([blob], `${memory.id}.jpg`, { type: blob.type || 'image/jpeg' }); let result: Awaited<ReturnType<typeof uploadCloudMemory>> | undefined; for (let attempt = 0; attempt < 3; attempt += 1) { try { result = await uploadCloudMemory({ file, userId: data.user.id, memory }); break } catch (reason) { if (attempt === 2) throw reason; await new Promise((resolve) => window.setTimeout(resolve, 450 * (2 ** attempt))) } }; if (!result) throw new Error('Upload did not complete.'); updateMemory({ ...memory, image: result.signedUrl, localOnly: false, cloudStatus: 'uploaded' }) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Upload failed; the local copy is still saved.') } finally { setRetrying(false) } }
  return <div className="modal-backdrop" onClick={onClose}><div className="memory-modal" onClick={(event) => event.stopPropagation()}><button className="modal-close" onClick={onClose}><X size={18}/></button><img src={memory.image} alt={memory.title}/><div className="modal-copy"><span className="eyebrow">{memory.category} · {formatDate(memory.date)}</span><h2>{memory.title || 'A little moment'}</h2><p>{memory.note}</p><span><MapPin size={14}/>{memory.location}</span><small>Kept by {memory.author.name}{trip && ` · ${trip.name}`}</small>{memory.localOnly && <div className="local-memory-status"><span>Saved on this device · not uploaded</span>{hasSupabase && memory.localImageId && <button className="button button-quiet" disabled={retrying} onClick={() => void retryUpload()}>{retrying ? 'Retrying…' : 'Retry upload'}</button>}</div>}{error && <small className="form-error">{error}</small>}</div></div></div>
}
function CapturePage() {
  const addMemory = useAppStore((state) => state.addMemory)
  const updateMemory = useAppStore((state) => state.updateMemory)
  const trips = useAppStore((state) => state.trips)
  const member = useAppStore((state) => state.demoMember)
  const navigate = useNavigate()
  const [image, setImage] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  const [location, setLocation] = useState('')
  const [category, setCategory] = useState('Everyday')
  const [tripId, setTripId] = useState(() => { const requested = new URLSearchParams(window.location.search).get('tripId'); return trips.some((trip) => trip.id === requested) ? requested! : trips[0]?.id ?? '' })
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [coords, setCoords] = useState<[number, number] | null>(null)
  const [localImageId, setLocalImageId] = useState<string>()
  const [savingLocal, setSavingLocal] = useState(false)
  const [captureError, setCaptureError] = useState('')
  const [mapPickerOpen, setMapPickerOpen] = useState(false)
  const targetTrip = trips.find((trip) => trip.id === tripId)
  const selectFile = async (selected?: File) => { if (!selected || !selected.type.startsWith('image/')) return; setFile(selected); setImage(URL.createObjectURL(selected)); setSavingLocal(true); setCaptureError(''); try { setLocalImageId(await savePhotoLocally(selected, tripId)) } catch { setLocalImageId(undefined); setCaptureError('This browser could not save the photo locally. Try another image or browser.') } finally { setSavingLocal(false) } }
  const takePhoto = async () => { try { const photo = await NativeCamera.getPhoto({ quality: 88, allowEditing: false, resultType: CameraResultType.Uri, source: CameraSource.Camera }); if (!photo.webPath) throw new Error('The camera did not return a photo.'); const response = await fetch(photo.webPath); const blob = await response.blob(); await selectFile(new File([blob], `traces-${Date.now()}.${photo.format || 'jpg'}`, { type: blob.type || 'image/jpeg' })) } catch (reason) { setCaptureError(reason instanceof Error ? reason.message : 'Camera permission is needed to take a photo.') } }
  const useMyLocation = async () => { try { if (Capacitor.isNativePlatform()) { const position = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10000 }); setCoords([position.coords.latitude, position.coords.longitude]); setLocation('Current location'); return }; if (!('geolocation' in navigator)) throw new Error('Location is not available in this browser.'); navigator.geolocation.getCurrentPosition((position) => { setCoords([position.coords.latitude, position.coords.longitude]); setLocation('Current location') }, () => setLocation('Location permission was not granted.'), { enableHighAccuracy: true, timeout: 10000 }) } catch (reason) { setCaptureError(reason instanceof Error ? reason.message : 'Location permission was not granted.') } }
  const submit = async (event: FormEvent) => { event.preventDefault(); if (savingLocal) return; if (!file || !localImageId) { setCaptureError('Choose a photo first so it can be safely saved on this device.'); return }; setStatus('saving'); setCaptureError(''); const canUpload = Boolean(hasSupabase && supabase && targetTrip && !targetTrip.localOnly); const memory: Memory = { id: crypto.randomUUID(), tripId, title: title.trim(), note: note.trim() || 'A little moment, kept.', image, author: member, location: location.trim() || 'Somewhere along the way', date: new Date().toISOString().slice(0, 10), category, lat: coords?.[0] ?? null, lng: coords?.[1] ?? null, localOnly: true, localImageId, cloudStatus: canUpload ? 'pending' : 'local' }; addMemory(memory); if (canUpload && supabase) { try { if (!navigator.onLine) throw new Error('You are offline. The photo is saved locally and ready to retry.'); const { data, error: authError } = await supabase.auth.getUser(); if (authError || !data.user) throw new Error('Your photo is saved locally. Sign in again to upload it.'); let result: Awaited<ReturnType<typeof uploadCloudMemory>> | undefined; for (let attempt = 0; attempt < 3; attempt += 1) { try { result = await uploadCloudMemory({ file, userId: data.user.id, memory }); break } catch (reason) { if (attempt === 2) throw reason; await new Promise((resolve) => window.setTimeout(resolve, 450 * (2 ** attempt))) } }; if (!result) throw new Error('Upload did not complete.'); updateMemory({ ...memory, image: result.signedUrl, localOnly: false, cloudStatus: 'uploaded' }) } catch (reason) { setCaptureError(reason instanceof Error ? reason.message : 'Upload failed. Your local photo is safe; retry from Memories.') } }; setStatus('saved'); window.setTimeout(() => navigate(`/trip/${tripId}`), 800) }
  return <div className="capture-page"><Link to="/" className="back-link"><ArrowLeft size={15}/> YOUR JOURNAL</Link><PageIntro eyebrow="KEEP THIS ONE" title="A moment worth keeping." description="No need to get it perfect. Just get it here."><TraceMark size="lg" state={status === 'saved' ? 'success' : 'idle'}/></PageIntro><div className="capture-grid"><form className="capture-form" onSubmit={(event) => void submit(event)}><div className="capture-upload-block"><label className="upload-zone" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); void selectFile(event.dataTransfer.files[0]) }}>{image ? <><img className="upload-preview" src={image} alt="Selected memory preview"/><span className="replace-photo"><Camera size={14}/> Change photo</span></> : <><span className="upload-symbol"><ImagePlus size={21}/></span><b>Drop a photo in here</b><small>or browse from your device · JPG, PNG, HEIC</small><span className="button button-quiet"><Upload size={15}/> Choose a photo</span></>}<input type="file" accept="image/*" onChange={(event) => { void selectFile(event.target.files?.[0]) }}/></label><button type="button" className="camera-action" onClick={() => void takePhoto()}><Camera size={14}/> Take a photo</button></div><label>Which trip is this from?<select value={tripId} onChange={(event) => setTripId(event.target.value)}>{trips.map((trip) => <option value={trip.id} key={trip.id}>{trip.name} — {trip.destination}{trip.localOnly ? ' · on this device' : ''}</option>)}</select></label><label>Give it a name <span className="optional">OPTIONAL</span><input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="A little moment" maxLength={90}/></label><label>What do you want to remember? <span className="optional">OPTIONAL</span><textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} placeholder="The thing you don't want to forget..." maxLength={500}/></label><div className="form-row"><label>Where was this?<div className="input-with-icon"><MapPin size={15}/><input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Add a place"/><button type="button" title="Use current location" onClick={() => void useMyLocation()}><Compass size={15}/></button></div><button type="button" className="pick-location" onClick={() => setMapPickerOpen(true)}><MapPin size={12}/> Pick a spot on the map</button></label><label>Little category<select value={category} onChange={(event) => setCategory(event.target.value)}>{['Everyday', 'Food', 'Place', 'Viewpoint', 'Walk', 'People', 'Stay'].map((item) => <option key={item}>{item}</option>)}</select></label></div>{captureError && <small className="form-error">{captureError}</small>}<div className="capture-submit"><span><ShieldCheck size={14}/>{savingLocal ? 'Saving photo on this device…' : status === 'saving' && hasSupabase ? 'Local copy safe · uploading…' : status === 'saving' ? 'Saving on this device…' : localImageId ? 'Photo saved on this device · not uploaded' : 'Choose a photo to begin'}</span><button className="button button-primary" disabled={status === 'saving' || status === 'saved' || savingLocal}>{status === 'saved' ? <><Check size={16}/> Kept safe</> : status === 'saving' ? 'Saving…' : <>Keep this moment <ArrowRight size={15}/></>}</button></div></form><aside className="capture-aside"><div className="aside-trace"><TraceMark size="md"/><span><b>A small nudge</b><p>What would you tell future-you about this place?</p></span></div><div className="aside-location-card"><div className="eyebrow">LOCATION</div><button type="button" onClick={() => void useMyLocation()}><Compass size={15}/> Use where I am</button><button type="button" onClick={() => setMapPickerOpen(true)}><MapPin size={15}/> Pick on the map</button><small>Your location is only saved with this memory.</small>{coords && <small className="location-coords">{coords[0].toFixed(4)}, {coords[1].toFixed(4)}</small>}</div><div className="offline-card"><span className="offline-indicator"/><b>Always starts right here.</b><p>Your photo is kept locally first. Cloud sync will be available when storage is connected.</p></div></aside></div>{mapPickerOpen && <MapLocationPicker initial={coords} onClose={() => setMapPickerOpen(false)} onSave={(point, label) => { setCoords(point); if (label) setLocation(label); setMapPickerOpen(false) }}/>}</div>
}
function TracePage() {
  const profileName = useAppStore((state) => state.profileName)
  const activeTripId = useAppStore((state) => state.activeTripId)
  const [messages, setMessages] = useState<ChatMessage[]>([{ id: 'hello', role: 'assistant', text: `Hey ${profileName.split(' ')[0]} — I'm here for the little details. Ask me about a trip, a memory, or just where to find the good coffee.`, time: 'now' }])
  const [value, setValue] = useState('')
  const [thinking, setThinking] = useState(false)
  const memories = useAppStore((state) => state.memories)
  const trips = useAppStore((state) => state.trips)
  useEffect(() => { if (!hasSupabase || !supabase) return; let active = true; void supabase.auth.getUser().then(async ({ data }) => { if (!data.user) return; const { data: rows } = await supabase!.from('trace_interactions').select('id, user_message, assistant_message, created_at').eq('user_id', data.user.id).order('created_at', { ascending: false }).limit(24); if (active && rows?.length) setMessages(rows.reverse().flatMap((row) => [{ id: `${row.id}-u`, role: 'user' as const, text: row.user_message, time: 'saved' }, ...(row.assistant_message ? [{ id: `${row.id}-a`, role: 'assistant' as const, text: row.assistant_message, time: 'saved' }] : [])])) }); return () => { active = false } }, [])
  const suggestions = ['What did we eat in Lisbon?', 'Show me our viewpoint memories', 'Help me plan the next trip']
  const respond = async (prompt: string) => { if (!prompt.trim() || thinking) return; const cleanPrompt = prompt.trim(); setMessages((items) => [...items, { id: crypto.randomUUID(), role: 'user', text: cleanPrompt, time: 'now' }]); setValue(''); setThinking(true); try { let reply: string; if (hasSupabase && supabase) { const { data, error } = await supabase.functions.invoke('trace-chat', { body: { message: cleanPrompt, tripId: activeTripId || null } }); if (error || data?.error) throw new Error(data?.error || error?.message || 'Trace could not reply.'); reply = data.reply } else { await new Promise((resolve) => window.setTimeout(resolve, 550)); const lower = cleanPrompt.toLowerCase(); reply = "I can answer from the moments in this local demo. Ask me about a saved meal, a viewpoint, or your next trip."; if (lower.includes('eat') || lower.includes('food') || lower.includes('coffee')) { const found = memories.filter((memory) => memory.category.toLowerCase() === 'food' || /pastel|lunch|coffee/i.test(`${memory.title} ${memory.note}`)); reply = found.length ? `A little taste worth remembering: ${found.map((memory) => `${memory.title || memory.location} at ${memory.location}`).join('; ')}. ${found[0].note}` : 'I don’t see any food memories saved yet. Add one next time a meal turns into a moment.' } else if (lower.includes('view') || lower.includes('memory')) { const found = memories.filter((memory) => /view|lookout/i.test(memory.category)); reply = found.length ? `You kept ${found.length} viewpoint ${found.length === 1 ? 'moment' : 'moments'}: ${found.map((memory) => memory.title || memory.location).join(', ')}.` : 'No viewpoint memories in the drawer yet.' } else if (lower.includes('plan') || lower.includes('next trip')) reply = `You already have ${trips.length} trips in your journal. Start a new one from My trips whenever you're ready. I'll help you gather the details as we go.` }; setMessages((items) => [...items, { id: crypto.randomUUID(), role: 'assistant', text: reply, time: 'now' }]) } catch (reason) { setMessages((items) => [...items, { id: crypto.randomUUID(), role: 'assistant', text: reason instanceof Error ? reason.message : 'Trace is having a quiet moment. Your message is still here.', time: 'now' }]) } finally { setThinking(false) } }
  return <div className="trace-page"><div className="trace-header"><div className="trace-header-left"><TraceMark size="lg" state={thinking ? 'thinking' : 'idle'} animated/><div><div className="eyebrow">YOUR TRAVEL COMPANION</div><h1>Hi, Alex<span className="hello-comma">.</span></h1><p>I'm keeping the little things close.</p></div></div><div className="trace-presence"><span className="presence-dot"/> here with you</div></div><div className="trace-chat"><div className="chat-day-divider"><span/>A LITTLE CONVERSATION<span/></div>{messages.map((message) => <div key={message.id} className={`chat-message ${message.role === 'user' ? 'from-user' : ''}`}>{message.role === 'assistant' && <TraceMark size="sm"/>}<div className="chat-bubble"><p>{message.text}</p><small>{message.role === 'assistant' ? 'TRACE' : 'YOU'} · {message.time}</small></div>{message.role === 'user' && <div className="profile-avatar">AM</div>}</div>)}{thinking && <div className="chat-message"><TraceMark size="sm" state="thinking"/><div className="thinking-bubble"><i/><i/><i/></div></div>}</div><div className="suggestion-row"><span>TRY ASKING</span>{suggestions.map((item) => <button key={item} onClick={() => respond(item)}>{item}<ArrowRight size={12}/></button>)}</div><form className="chat-composer" onSubmit={(event) => { event.preventDefault(); respond(value) }}><input value={value} onChange={(event) => setValue(event.target.value)} placeholder="Ask me about a place, a memory, anything..."/><button className="send-button" disabled={!value.trim() || thinking} aria-label="Send message"><Send size={16}/></button><span className="composer-hint">↵ to send · Trace uses only your shared trip moments</span></form><div className="trace-privacy"><ShieldCheck size={13}/> Your conversations stay private to your journal.</div></div>
}
function ProfilePage() {
  const name = useAppStore((state) => state.profileName)
  const bio = useAppStore((state) => state.profileBio)
  const setProfile = useAppStore((state) => state.setProfile)
  const [draftName, setDraftName] = useState(name)
  const [draftBio, setDraftBio] = useState(bio)
  const [saved, setSaved] = useState(false)
  const [profileError, setProfileError] = useState('')
  const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const browserLanguage = navigator.language || 'en'
  const saveProfile = async () => { setProfileError(''); if (hasSupabase && supabase) { const { data, error: authError } = await supabase.auth.getUser(); if (authError || !data.user) { setProfileError('Sign in again before saving this profile.'); return }; const { error } = await supabase.from('profiles').update({ display_name: draftName, bio: draftBio }).eq('id', data.user.id); if (error) { setProfileError(error.message); return } }; setProfile(draftName, draftBio); setSaved(true); window.setTimeout(() => setSaved(false), 2000) }
  return <div className="page-wrap profile-page"><PageIntro eyebrow="A LITTLE ABOUT YOU" title="Your corner of the map." description="The details make a journal feel like yours."><TraceMark size="lg"/></PageIntro><div className="profile-layout"><div className="profile-card"><div className="profile-cover"><div className="profile-avatar large-avatar">{initials(draftName || name)}</div><button className="avatar-edit" disabled title="Profile photo upload is not available yet">Edit photo</button></div><div className="profile-form"><label>Your name<input value={draftName} onChange={(event) => setDraftName(event.target.value)}/></label><label>A little about you<textarea rows={3} value={draftBio} onChange={(event) => setDraftBio(event.target.value)} maxLength={180}/></label>{profileError && <small className="form-error">{profileError}</small>}<button className="button button-primary" onClick={() => void saveProfile()}>{saved ? <><Check size={15}/> Saved</> : 'Save changes'}</button></div></div><aside className="settings-panel"><div className="eyebrow">ACCOUNT & PRIVACY</div><div className="setting-row"><div className="setting-icon"><Users size={16}/></div><span><b>{hasSupabase ? 'Google account connected' : 'Google sign-in'}</b><small>{hasSupabase ? 'Your trips and profile sync to Supabase.' : 'Cloud sign-in needs Supabase configuration.'}</small></span>{hasSupabase && <button className="text-action" onClick={() => void supabase?.auth.signOut()}>Sign out <LogOut size={13}/></button>}</div><div className="setting-row"><div className="setting-icon"><MapPin size={16}/></div><span><b>Location sharing</b><small>Off · native sharing controls are not enabled</small></span><span className="toggle-off"/></div><div className="setting-row"><div className="setting-icon"><Bell size={16}/></div><span><b>Trip reminders</b><small>Push notifications are not configured yet</small></span></div><div className="setting-row"><div className="setting-icon"><Globe2 size={16}/></div><span><b>Language & timezone</b><small>{browserLanguage} · {browserTimezone}</small></span></div><div className="privacy-foot"><ShieldCheck size={14}/> You decide what you share, and when.</div></aside></div></div>
}
export default function App() { return <Shell/> }
