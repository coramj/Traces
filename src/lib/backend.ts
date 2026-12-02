import { createClient } from '@supabase/supabase-js'
import type { Member } from '../types'
import type { Database } from './database.types'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
export const hasSupabase = Boolean(url && anonKey)
export const supabase = hasSupabase ? createClient<Database>(url, anonKey) : null

const palette = ['#cfb59e', '#c7a8aa', '#a6bba5', '#a7b5ca', '#cbbd91']

export async function loadCloudJournal(userId: string) {
  if (!supabase) throw new Error('Supabase is not configured.')
  const [profileResult, tripResult] = await Promise.all([
    supabase.from('profiles').select('id, display_name, bio').eq('id', userId).maybeSingle(),
    supabase.from('trips').select('*').order('created_at', { ascending: false }),
  ])
  if (profileResult.error) throw profileResult.error
  if (tripResult.error) throw tripResult.error
  const tripRows = tripResult.data ?? []
  const tripIds = tripRows.map((row) => row.id)
  if (!tripIds.length) return { trips: [], memories: [], profile: profileResult.data }
  const [memberResult, memoryResult] = await Promise.all([
    supabase.from('trip_members').select('trip_id, user_id, role, status').in('trip_id', tripIds).eq('status', 'accepted'),
    supabase.from('memories').select('*').in('trip_id', tripIds).order('created_at', { ascending: false }).limit(250),
  ])
  if (memberResult.error) throw memberResult.error
  if (memoryResult.error) throw memoryResult.error
  const memberRows = memberResult.data ?? []
  const memoryRows = memoryResult.data ?? []
  const userIds = [...new Set([...tripRows.map((row) => row.created_by), ...memberRows.map((row) => row.user_id), ...memoryRows.map((row) => row.author_id)].filter((id): id is string => typeof id === 'string'))]
  const peopleResult = userIds.length ? await supabase.from('profiles').select('id, display_name').in('id', userIds) : { data: [], error: null }
  if (peopleResult.error) throw peopleResult.error
  const people = new Map<string, Member>((peopleResult.data ?? []).map((person, index) => [person.id, { id: person.id, name: person.display_name || 'Traveler', initials: (person.display_name || 'Traveler').split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase(), color: palette[index % palette.length] }]))
  const tripMembers = (tripId: string, ownerId: string) => {
    const ids = [...new Set([ownerId, ...memberRows.filter((member) => member.trip_id === tripId).map((member) => member.user_id).filter((id): id is string => typeof id === 'string')])]
    return ids.map((id) => people.get(id)).filter((person): person is Member => Boolean(person))
  }
  const cloudTrips = await Promise.all(tripRows.map(async (row) => {
    let cover = ''
    if (row.cover_path) { const result = await supabase!.storage.from('memory-photos').createSignedUrl(row.cover_path, 3600); if (!result.error && result.data) cover = result.data.signedUrl }
    return { id: row.id, name: row.name, destination: row.destination, start: row.starts_on || '', end: row.ends_on || '', description: row.description || '', cover, members: tripMembers(row.id, row.created_by) }
  }))
  const cloudMemories = await Promise.all(memoryRows.map(async (row) => {
    const result = await supabase!.storage.from('memory-photos').createSignedUrl(row.photo_path, 3600)
    return { id: row.id, tripId: row.trip_id, title: row.title || '', note: row.caption || '', image: result.data?.signedUrl || '', author: people.get(row.author_id) || { id: row.author_id, name: 'Traveler', initials: 'TR', color: palette[0] }, location: row.location_label || '', date: (row.captured_at || row.created_at).slice(0, 10), category: row.category, lat: row.latitude, lng: row.longitude, cloudStatus: 'uploaded' as const }
  }))
  return { trips: cloudTrips, memories: cloudMemories, profile: profileResult.data }
}

export async function createCloudTrip(input: { name: string; destination: string; description: string; start: string; end: string }, userId: string) {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { data: tripId, error: createError } = await supabase.rpc('create_trip', {
    trip_name: input.name,
    trip_destination: input.destination,
    trip_description: input.description,
    trip_starts_on: input.start || null,
    trip_ends_on: input.end || null,
  })
  if (createError) throw createError
  const { data, error } = await supabase.from('trips').select('*').eq('id', tripId).single()
  if (error) throw error
  return { id: data.id, name: data.name, destination: data.destination, description: data.description || '', start: data.starts_on || '', end: data.ends_on || '', cover: '', members: [{ id: userId, name: 'You', initials: 'YO', color: palette[2] }] }
}

export function tripCreationErrorMessage(reason: unknown) {
  if (typeof reason === 'object' && reason !== null) {
    const message = 'message' in reason && typeof reason.message === 'string' ? reason.message : ''
    const code = 'code' in reason && typeof reason.code === 'string' ? reason.code : ''
    if (/create_trip|schema cache|could not find the function/i.test(message) || code === 'PGRST202' || code === '42883') {
      return 'Trip creation needs its database setup. Apply any pending TRACES migrations in order: 202612020001_initial_schema.sql, then 202612020002_atomic_trip_creation.sql.'
    }
    if (/relation .* does not exist|could not find the table/i.test(message) || code === 'PGRST205' || code === '42P01') {
      return 'The TRACES database is not initialized. Run the Supabase migration files in order, then try again.'
    }
    if (code === '42501') return 'Supabase blocked this trip because of its permissions. Sign out and back in; if it continues, apply the latest TRACES migrations.'
    if (message) return `${message}${code ? ` (${code})` : ''}`
  }
  return reason instanceof Error ? reason.message : 'The trip could not be saved. Check your connection and Supabase setup, then try again.'
}

export async function uploadCloudMemory(input: { file: File; userId: string; memory: { id: string; tripId: string; title: string; note: string; location: string; category: string; date: string; lat: number | null; lng: number | null } }) {
  if (!supabase) throw new Error('Supabase is not configured.')
  const safeName = input.file.name.replace(/[^a-zA-Z0-9._-]/g, '-')
  const path = `${input.memory.tripId}/${input.userId}/${input.memory.id}-${safeName}`
  const { error: storageError } = await supabase.storage.from('memory-photos').upload(path, input.file, { upsert: true, contentType: input.file.type })
  if (storageError) throw storageError
  const { error: rowError } = await supabase.from('memories').upsert({ id: input.memory.id, trip_id: input.memory.tripId, author_id: input.userId, title: input.memory.title, caption: input.memory.note, photo_path: path, latitude: input.memory.lat, longitude: input.memory.lng, location_label: input.memory.location, category: input.memory.category, captured_at: input.memory.date }, { onConflict: 'id' })
  if (rowError) throw rowError
  const { data, error } = await supabase.storage.from('memory-photos').createSignedUrl(path, 3600)
  if (error) throw error
  return { path, signedUrl: data.signedUrl }
}
