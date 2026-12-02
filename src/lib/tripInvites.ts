import { supabase } from './backend'

export type TripInvite = { invite_id: string; role: 'editor' | 'viewer'; expires_at: string; use_count: number; max_uses: number; revoked_at: string | null; created_at: string }

function makeToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

async function digestToken(token: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function createTripInviteLink(tripId: string, role: 'editor' | 'viewer') {
  if (!supabase) throw new Error('Connect Supabase before creating an invitation link.')
  const token = makeToken()
  const { data, error } = await supabase.rpc('create_trip_invite', { target_trip: tripId, invite_token_hash: await digestToken(token), target_role: role })
  if (error) throw error
  const invite = data?.[0]
  if (!invite) throw new Error('The invitation link could not be created.')
  return { id: invite.invite_id, url: new URL(`/invite/${token}`, window.location.origin).toString(), expiresAt: invite.expires_at }
}

export async function acceptTripInvite(token: string) {
  if (!supabase) throw new Error('Connect Supabase before joining a trip.')
  const { data, error } = await supabase.rpc('accept_trip_invite', { invite_token: token })
  if (error) throw error
  if (typeof data !== 'string') throw new Error('The invitation response was invalid.')
  return data
}

export async function listTripInvites(tripId: string) {
  if (!supabase) return []
  const { data, error } = await supabase.rpc('list_trip_invites', { target_trip: tripId })
  if (error) throw error
  return data ?? []
}

export async function revokeTripInvite(inviteId: string) {
  if (!supabase) throw new Error('Connect Supabase before managing trip invitations.')
  const { error } = await supabase.rpc('revoke_trip_invite', { target_invite: inviteId })
  if (error) throw error
}
