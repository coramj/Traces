export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]
type Table<Row> = { Row: Row; Insert: Partial<Row>; Update: Partial<Row>; Relationships: [] }

export type ProfileRow = { id: string; display_name: string; username: string | null; avatar_path: string | null; bio: string; preferred_language: string; timezone: string; location_sharing_enabled: boolean; notification_preferences: Json; created_at: string; updated_at: string }
export type TripRow = { id: string; created_by: string; name: string; destination: string; description: string; starts_on: string | null; ends_on: string | null; cover_path: string | null; created_at: string; updated_at: string }
export type TripMemberRow = { id: string; trip_id: string; user_id: string | null; invited_email: string | null; role: 'owner' | 'editor' | 'viewer'; status: 'pending' | 'accepted' | 'declined' | 'revoked'; invited_by: string; joined_at: string | null; created_at: string }
export type MemoryRow = { id: string; trip_id: string; author_id: string; title: string; caption: string; photo_path: string; latitude: number | null; longitude: number | null; location_label: string; category: string; tags: string[]; captured_at: string | null; created_at: string; updated_at: string }
export type Database = { public: {
  Tables: {
    profiles: Table<ProfileRow>; trips: Table<TripRow>; trip_members: Table<TripMemberRow>; memories: Table<MemoryRow>;
    trip_invitations: Table<{ id: string; trip_id: string; token_hash: string; role: 'editor' | 'viewer'; created_by: string; expires_at: string; max_uses: number; use_count: number; revoked_at: string | null; created_at: string }>;
    weather_cache: Table<{ location_key: string; latitude: number; longitude: number; forecast: Json; fetched_at: string; expires_at: string }>;
    memory_notes: Table<{ id: string; memory_id: string; author_id: string; body: string; created_at: string; updated_at: string }>;
    trip_messages: Table<{ id: string; trip_id: string; sender_id: string; body: string; confirmation_id: string | null; sent_at: string; created_at: string }>;
    location_sharing_sessions: Table<{ id: string; trip_id: string; user_id: string; status: 'active' | 'stopped' | 'expired'; consented_at: string; started_at: string; ends_at: string; stopped_at: string | null; created_at: string }>;
    live_locations: Table<{ trip_id: string; user_id: string; session_id: string; latitude: number; longitude: number; accuracy: number | null; heading: number | null; speed: number | null; updated_at: string }>;
    notifications: Table<{ id: string; user_id: string; trip_id: string | null; kind: string; title: string; body: string; dedupe_key: string | null; read_at: string | null; created_at: string }>;
    device_tokens: Table<{ id: string; user_id: string; platform: 'web' | 'android' | 'ios'; token: string; enabled: boolean; last_seen_at: string; created_at: string }>;
    trace_interactions: Table<{ id: string; user_id: string; trip_id: string | null; user_message: string; assistant_message: string | null; tool_calls: Json; provider: string; created_at: string }>;
    trace_usage_windows: Table<{ user_id: string; window_start: string; scope_key: string; request_count: number }>;
  };
  Views: Record<string, never>;
  Functions: { accept_my_trip_invitations: { Args: Record<string, never>; Returns: number }; accept_trip_invite: { Args: { invite_token: string }; Returns: string }; create_trip: { Args: { trip_name: string; trip_destination: string; trip_description?: string; trip_starts_on?: string | null; trip_ends_on?: string | null }; Returns: string }; create_trip_invite: { Args: { target_trip: string; invite_token_hash: string; target_role?: 'editor' | 'viewer' }; Returns: { invite_id: string; expires_at: string }[] }; list_trip_invites: { Args: { target_trip: string }; Returns: { invite_id: string; role: 'editor' | 'viewer'; expires_at: string; use_count: number; max_uses: number; revoked_at: string | null; created_at: string }[] }; revoke_trip_invite: { Args: { target_invite: string }; Returns: boolean }; consume_trace_request: { Args: { target_trip?: string | null }; Returns: boolean }; is_trip_member: { Args: { target_trip: string }; Returns: boolean }; can_edit_trip: { Args: { target_trip: string }; Returns: boolean } };
  Enums: { trip_role: 'owner' | 'editor' | 'viewer'; invitation_status: 'pending' | 'accepted' | 'declined' | 'revoked' };
  CompositeTypes: Record<string, never>;
} }
