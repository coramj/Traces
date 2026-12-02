create extension if not exists pgcrypto with schema extensions;

create type public.trip_role as enum ('owner', 'editor', 'viewer');
create type public.invitation_status as enum ('pending', 'accepted', 'declined', 'revoked');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  username text unique,
  avatar_path text,
  bio text not null default '',
  preferred_language text not null default 'en',
  timezone text not null default 'UTC',
  location_sharing_enabled boolean not null default false,
  notification_preferences jsonb not null default '{"weather":true,"push":false}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references public.profiles(id) on delete restrict,
  name text not null check (char_length(name) between 1 and 100),
  destination text not null check (char_length(destination) between 1 and 160),
  description text not null default '' check (char_length(description) <= 1000),
  starts_on date,
  ends_on date,
  cover_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (starts_on is null or ends_on is null or ends_on >= starts_on)
);
create index trips_created_by_idx on public.trips(created_by, updated_at desc);

create table public.trip_members (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  invited_email text,
  role public.trip_role not null default 'viewer',
  status public.invitation_status not null default 'pending',
  invited_by uuid not null references public.profiles(id) on delete restrict,
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  check (user_id is not null or invited_email is not null)
);
create unique index trip_members_user_unique_idx on public.trip_members(trip_id, user_id) where user_id is not null;
create unique index trip_members_pending_email_idx on public.trip_members(trip_id, lower(invited_email)) where user_id is null and status = 'pending';
create index trip_members_user_idx on public.trip_members(user_id, status, trip_id);

-- Bearer invite links store only a SHA-256 digest; the raw link token is never persisted.
create table public.trip_invitations (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  role public.trip_role not null check (role in ('editor', 'viewer')),
  created_by uuid not null references public.profiles(id) on delete cascade,
  expires_at timestamptz not null,
  max_uses integer not null default 10 check (max_uses between 1 and 100),
  use_count integer not null default 0 check (use_count >= 0),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index trip_invitations_trip_idx on public.trip_invitations(trip_id, created_at desc);

create table public.memories (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete restrict,
  title text not null default '' check (char_length(title) <= 120),
  caption text not null default '' check (char_length(caption) <= 2000),
  photo_path text not null,
  latitude double precision,
  longitude double precision,
  location_label text not null default '',
  category text not null default 'Everyday',
  tags text[] not null default '{}',
  captured_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((latitude is null and longitude is null) or (latitude between -90 and 90 and longitude between -180 and 180))
);
create index memories_trip_created_idx on public.memories(trip_id, created_at desc);
create index memories_trip_location_idx on public.memories(trip_id, latitude, longitude) where latitude is not null;
create index memories_author_idx on public.memories(author_id, created_at desc);

create table public.memory_notes (
  id uuid primary key default gen_random_uuid(),
  memory_id uuid not null references public.memories(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index memory_notes_memory_idx on public.memory_notes(memory_id, created_at);

create table public.trip_messages (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete restrict,
  body text not null check (char_length(body) between 1 and 4000),
  confirmation_id uuid,
  sent_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index trip_messages_trip_time_idx on public.trip_messages(trip_id, sent_at desc);

create table public.location_sharing_sessions (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'stopped', 'expired')),
  consented_at timestamptz not null,
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  stopped_at timestamptz,
  created_at timestamptz not null default now(),
  check (ends_at > started_at)
);
create unique index location_one_active_session_idx on public.location_sharing_sessions(trip_id, user_id) where status = 'active';
create index location_sessions_trip_active_idx on public.location_sharing_sessions(trip_id, ends_at) where status = 'active';

create table public.live_locations (
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid not null references public.location_sharing_sessions(id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy double precision check (accuracy is null or accuracy >= 0),
  heading double precision check (heading is null or heading between 0 and 360),
  speed double precision check (speed is null or speed >= 0),
  updated_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);
create index live_locations_updated_idx on public.live_locations(trip_id, updated_at desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  trip_id uuid references public.trips(id) on delete cascade,
  kind text not null,
  title text not null check (char_length(title) <= 160),
  body text not null default '' check (char_length(body) <= 1000),
  dedupe_key text unique,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_unread_idx on public.notifications(user_id, created_at desc) where read_at is null;

create table public.weather_cache (
  location_key text primary key,
  latitude double precision not null,
  longitude double precision not null,
  forecast jsonb not null,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table public.device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null check (platform in ('web', 'android', 'ios')),
  token text not null unique,
  enabled boolean not null default true,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index device_tokens_user_enabled_idx on public.device_tokens(user_id) where enabled;

create table public.trace_interactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  trip_id uuid references public.trips(id) on delete set null,
  user_message text not null check (char_length(user_message) between 1 and 4000),
  assistant_message text,
  tool_calls jsonb not null default '[]'::jsonb,
  provider text not null default 'gemini',
  created_at timestamptz not null default now()
);
create index trace_interactions_user_time_idx on public.trace_interactions(user_id, created_at desc);

create table public.trace_usage_windows (
  user_id uuid not null references public.profiles(id) on delete cascade,
  window_start timestamptz not null,
  scope_key text not null,
  request_count integer not null default 0 check (request_count >= 0),
  primary key (user_id, window_start, scope_key)
);
alter table public.trace_usage_windows enable row level security;
create or replace function public.consume_trace_request(target_trip uuid default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare current_window timestamptz := date_trunc('hour', now()); user_count integer; trip_count integer;
begin
  if auth.uid() is null then return false; end if;
  insert into public.trace_usage_windows(user_id, window_start, scope_key, request_count) values (auth.uid(), current_window, 'user', 1)
  on conflict (user_id, window_start, scope_key) do update set request_count = public.trace_usage_windows.request_count + 1
  returning request_count into user_count;
  if target_trip is not null then
    insert into public.trace_usage_windows(user_id, window_start, scope_key, request_count) values (auth.uid(), current_window, 'trip:' || target_trip::text, 1)
    on conflict (user_id, window_start, scope_key) do update set request_count = public.trace_usage_windows.request_count + 1
    returning request_count into trip_count;
    return user_count <= 20 and trip_count <= 10;
  end if;
  return user_count <= 20;
end $$;
revoke all on function public.consume_trace_request(uuid) from public, anon;
grant execute on function public.consume_trace_request(uuid) to authenticated;

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

create or replace function public.is_trip_member(target_trip uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.trip_members m where m.trip_id = target_trip and m.user_id = auth.uid() and m.status = 'accepted')
    or exists (select 1 from public.trips t where t.id = target_trip and t.created_by = auth.uid());
$$;

create or replace function public.can_edit_trip(target_trip uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.trips t where t.id = target_trip and t.created_by = auth.uid())
    or exists (select 1 from public.trip_members m where m.trip_id = target_trip and m.user_id = auth.uid() and m.status = 'accepted' and m.role in ('owner', 'editor'));
$$;

create or replace function public.is_trip_owner(target_trip uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.trips t where t.id = target_trip and t.created_by = auth.uid())
    or exists (select 1 from public.trip_members m where m.trip_id = target_trip and m.user_id = auth.uid() and m.status = 'accepted' and m.role = 'owner');
$$;

create or replace function public.is_active_location_session(target_trip uuid, target_user uuid, target_session uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.location_sharing_sessions s where s.id = target_session and s.trip_id = target_trip and s.user_id = target_user and s.status = 'active' and s.ends_at > now());
$$;

create or replace function public.trip_id_from_location_topic(topic text)
returns uuid language plpgsql immutable set search_path = '' as $$
begin
  if topic !~ '^trip:[0-9a-fA-F-]{36}:location$' then return null; end if;
  return split_part(topic, ':', 2)::uuid;
exception when others then return null;
end $$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id, display_name, avatar_path)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''), new.raw_user_meta_data ->> 'avatar_url')
  on conflict (id) do nothing;
  return new;
end $$;

create or replace function public.guard_trip_member_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'postgres' then return new; end if;
  if new.id is distinct from old.id or new.trip_id is distinct from old.trip_id or new.user_id is distinct from old.user_id
    or new.invited_email is distinct from old.invited_email or new.invited_by is distinct from old.invited_by then
    raise exception 'Trip membership identity fields cannot be changed.';
  end if;
  if new.role = 'owner' and not public.is_trip_owner(new.trip_id) then
    raise exception 'Only a trip owner can assign the owner role.';
  end if;
  return new;
end $$;

create or replace function public.accept_my_trip_invitations()
returns integer language plpgsql security definer set search_path = '' as $$
declare affected integer; invite_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if auth.uid() is null or invite_email = '' then return 0; end if;
  update public.trip_members m set user_id = auth.uid(), status = 'accepted', joined_at = now(), invited_email = null
  where m.user_id is null and m.status = 'pending' and lower(m.invited_email) = invite_email
    and not exists (select 1 from public.trip_members existing where existing.trip_id = m.trip_id and existing.user_id = auth.uid());
  get diagnostics affected = row_count;
  return affected;
end $$;
revoke all on function public.accept_my_trip_invitations() from public, anon;
grant execute on function public.accept_my_trip_invitations() to authenticated;

create or replace function public.create_trip_invite(target_trip uuid, invite_token_hash text, target_role public.trip_role default 'viewer')
returns table(invite_id uuid, expires_at timestamptz) language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in to create a trip invitation.'; end if;
  if not public.can_edit_trip(target_trip) then raise exception 'You do not have permission to invite people to this trip.'; end if;
  if target_role not in ('editor', 'viewer') or invite_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'The invitation details are invalid.'; end if;
  return query insert into public.trip_invitations as i (trip_id, token_hash, role, created_by, expires_at, max_uses)
    values (target_trip, invite_token_hash, target_role, auth.uid(), now() + interval '7 days', 10)
    returning i.id, i.expires_at;
end $$;
revoke all on function public.create_trip_invite(uuid, text, public.trip_role) from public, anon;
grant execute on function public.create_trip_invite(uuid, text, public.trip_role) to authenticated;

create or replace function public.accept_trip_invite(invite_token text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare invitation public.trip_invitations%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in to join this trip.'; end if;
  if length(invite_token) < 32 or length(invite_token) > 128 then raise exception 'This invitation link is invalid or expired.'; end if;
  select * into invitation from public.trip_invitations i
    where i.token_hash = encode(extensions.digest(convert_to(invite_token, 'UTF8'), 'sha256'), 'hex')
      and i.revoked_at is null and i.expires_at > now() and i.use_count < i.max_uses
    for update;
  if not found then raise exception 'This invitation link is invalid, expired, revoked or full.'; end if;
  insert into public.trip_members (trip_id, user_id, role, status, invited_by, joined_at)
    values (invitation.trip_id, auth.uid(), invitation.role, 'accepted', invitation.created_by, now())
    on conflict (trip_id, user_id) where user_id is not null do nothing;
  update public.trip_invitations set use_count = use_count + 1 where id = invitation.id;
  return invitation.trip_id;
end $$;
revoke all on function public.accept_trip_invite(text) from public, anon;
grant execute on function public.accept_trip_invite(text) to authenticated;

create or replace function public.list_trip_invites(target_trip uuid)
returns table(invite_id uuid, role public.trip_role, expires_at timestamptz, use_count integer, max_uses integer, revoked_at timestamptz, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.id, i.role, i.expires_at, i.use_count, i.max_uses, i.revoked_at, i.created_at
  from public.trip_invitations i where i.trip_id = target_trip and public.can_edit_trip(target_trip)
  order by i.created_at desc limit 20
$$;
revoke all on function public.list_trip_invites(uuid) from public, anon;
grant execute on function public.list_trip_invites(uuid) to authenticated;

create or replace function public.revoke_trip_invite(target_invite uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare invite_trip uuid;
begin
  select trip_id into invite_trip from public.trip_invitations where id = target_invite;
  if invite_trip is null or not public.can_edit_trip(invite_trip) then raise exception 'You do not have permission to revoke this invitation.'; end if;
  update public.trip_invitations set revoked_at = now() where id = target_invite and revoked_at is null;
  return found;
end $$;
revoke all on function public.revoke_trip_invite(uuid) from public, anon;
grant execute on function public.revoke_trip_invite(uuid) to authenticated;

create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
-- OAuth users who signed in before this migration still need their profile row.
insert into public.profiles(id, display_name, avatar_path)
select id, coalesce(raw_user_meta_data ->> 'full_name', raw_user_meta_data ->> 'name', ''), raw_user_meta_data ->> 'avatar_url'
from auth.users
on conflict (id) do nothing;
create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
create trigger trips_touch before update on public.trips for each row execute function public.touch_updated_at();
create trigger trip_members_guard before update on public.trip_members for each row execute function public.guard_trip_member_update();
create trigger memories_touch before update on public.memories for each row execute function public.touch_updated_at();
create trigger memory_notes_touch before update on public.memory_notes for each row execute function public.touch_updated_at();

alter table public.profiles enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.trip_invitations enable row level security;
alter table public.memories enable row level security;
alter table public.memory_notes enable row level security;
alter table public.trip_messages enable row level security;
alter table public.location_sharing_sessions enable row level security;
alter table public.live_locations enable row level security;
alter table public.notifications enable row level security;
alter table public.weather_cache enable row level security;
alter table public.device_tokens enable row level security;
alter table public.trace_interactions enable row level security;

create policy "profiles are visible to self and shared trip members" on public.profiles for select to authenticated using (
  id = auth.uid() or exists (select 1 from public.trip_members mine join public.trip_members theirs on theirs.trip_id = mine.trip_id where mine.user_id = auth.uid() and mine.status = 'accepted' and theirs.user_id = profiles.id and theirs.status = 'accepted')
);
create policy "users edit their own profile" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "users create their own profile" on public.profiles for insert to authenticated with check (id = auth.uid());

create policy "trip members can read trips" on public.trips for select to authenticated using (public.is_trip_member(id));
create policy "users create trips" on public.trips for insert to authenticated with check (created_by = auth.uid());
create policy "trip editors update trips" on public.trips for update to authenticated using (public.can_edit_trip(id)) with check (public.can_edit_trip(id));
create policy "trip owners delete trips" on public.trips for delete to authenticated using (created_by = auth.uid());

create policy "members can read trip roster" on public.trip_members for select to authenticated using (public.is_trip_member(trip_id) or user_id = auth.uid() or (status = 'pending' and lower(invited_email) = lower(auth.jwt() ->> 'email')));
create policy "trip managers invite members" on public.trip_members for insert to authenticated with check (
  invited_by = auth.uid() and ((user_id is null and invited_email is not null and status = 'pending' and role in ('editor', 'viewer') and public.can_edit_trip(trip_id))
  or (user_id = auth.uid() and status = 'accepted' and role = 'owner' and public.is_trip_owner(trip_id))
));
create policy "trip managers change membership" on public.trip_members for update to authenticated using (
  public.can_edit_trip(trip_id) and (role <> 'owner' or public.is_trip_owner(trip_id))
) with check (
  public.can_edit_trip(trip_id) and (role in ('editor', 'viewer') or public.is_trip_owner(trip_id)) and (status <> 'accepted' or user_id is not null)
);
create policy "trip managers or members remove membership" on public.trip_members for delete to authenticated using (
  (public.can_edit_trip(trip_id) and (role <> 'owner' or public.is_trip_owner(trip_id)))
  or (user_id = auth.uid() and role <> 'owner')
);

create policy "trip members read memories" on public.memories for select to authenticated using (public.is_trip_member(trip_id));
create policy "editors add memories" on public.memories for insert to authenticated with check (public.can_edit_trip(trip_id) and author_id = auth.uid());
create policy "authors or editors update memories" on public.memories for update to authenticated using (author_id = auth.uid() or public.can_edit_trip(trip_id)) with check (public.is_trip_member(trip_id));
create policy "authors or editors delete memories" on public.memories for delete to authenticated using (author_id = auth.uid() or public.can_edit_trip(trip_id));

create policy "trip members read memory notes" on public.memory_notes for select to authenticated using (exists (select 1 from public.memories m where m.id = memory_id and public.is_trip_member(m.trip_id)));
create policy "members add their own notes" on public.memory_notes for insert to authenticated with check (author_id = auth.uid() and exists (select 1 from public.memories m where m.id = memory_id and public.is_trip_member(m.trip_id)));
create policy "authors update their notes" on public.memory_notes for update to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid());
create policy "authors delete their notes" on public.memory_notes for delete to authenticated using (author_id = auth.uid());

create policy "trip members read messages" on public.trip_messages for select to authenticated using (public.is_trip_member(trip_id));
create policy "trip members send messages" on public.trip_messages for insert to authenticated with check (public.is_trip_member(trip_id) and sender_id = auth.uid());
create policy "senders delete own messages" on public.trip_messages for delete to authenticated using (sender_id = auth.uid());

create policy "users manage their location sessions" on public.location_sharing_sessions for all to authenticated using (user_id = auth.uid() and public.is_trip_member(trip_id)) with check (user_id = auth.uid() and public.is_trip_member(trip_id) and consented_at <= now() and ends_at <= now() + interval '24 hours');
create policy "trip members see active sharing status" on public.location_sharing_sessions for select to authenticated using (public.is_trip_member(trip_id) and status = 'active' and ends_at > now());
create policy "members see only active shared locations" on public.live_locations for select to authenticated using (
  public.is_trip_member(trip_id) and public.is_active_location_session(trip_id, user_id, session_id) and updated_at > now() - interval '10 minutes'
);
create policy "users upsert their own shared location" on public.live_locations for insert to authenticated with check (
  user_id = auth.uid() and public.is_trip_member(trip_id) and public.is_active_location_session(trip_id, user_id, session_id)
);
create policy "users update their own shared location" on public.live_locations for update to authenticated using (user_id = auth.uid()) with check (
  user_id = auth.uid() and public.is_active_location_session(trip_id, user_id, session_id)
);
create policy "users stop their own location updates" on public.live_locations for delete to authenticated using (user_id = auth.uid());

create policy "users read their notifications" on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "users update their notifications" on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "users manage their device tokens" on public.device_tokens for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "users read their Trace interactions" on public.trace_interactions for select to authenticated using (user_id = auth.uid());
create policy "users add their Trace interactions" on public.trace_interactions for insert to authenticated with check (user_id = auth.uid() and (trip_id is null or public.is_trip_member(trip_id)));

create policy "trip members receive location broadcasts" on realtime.messages for select to authenticated using (
  extension = 'broadcast' and public.trip_id_from_location_topic(realtime.topic()) is not null
  and public.is_trip_member(public.trip_id_from_location_topic(realtime.topic()))
);
create policy "active sharers send location broadcasts" on realtime.messages for insert to authenticated with check (
  extension = 'broadcast' and exists (
    select 1 from public.location_sharing_sessions s
    where s.trip_id = public.trip_id_from_location_topic(realtime.topic()) and s.user_id = auth.uid()
      and s.status = 'active' and s.ends_at > now()
  )
);
create policy "recently stopped sharers broadcast marker removal" on realtime.messages for insert to authenticated with check (
  extension = 'broadcast' and event = 'location_stopped'
  and payload ->> 'userId' = auth.uid()::text
  and public.trip_id_from_location_topic(realtime.topic()) is not null
  and exists (
    select 1 from public.location_sharing_sessions s
    where s.trip_id = public.trip_id_from_location_topic(realtime.topic()) and s.user_id = auth.uid()
      and s.status = 'stopped' and s.stopped_at > now() - interval '2 minutes'
  )
);
create policy "users join only their private journal channel" on realtime.messages for select to authenticated using (
  realtime.topic() = 'journal:' || auth.uid()::text
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('memory-photos', 'memory-photos', false, 20971520, array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do update set public = false, file_size_limit = 20971520, allowed_mime_types = excluded.allowed_mime_types;

create policy "trip members read private memory photos" on storage.objects for select to authenticated using (
  bucket_id = 'memory-photos' and public.is_trip_member(((storage.foldername(name))[1])::uuid)
);
create policy "trip editors upload private memory photos" on storage.objects for insert to authenticated with check (
  bucket_id = 'memory-photos' and public.can_edit_trip(((storage.foldername(name))[1])::uuid) and (storage.foldername(name))[2] = auth.uid()::text
);
create policy "owners or editors replace private photos" on storage.objects for update to authenticated using (
  bucket_id = 'memory-photos' and public.can_edit_trip(((storage.foldername(name))[1])::uuid)
) with check (bucket_id = 'memory-photos' and public.can_edit_trip(((storage.foldername(name))[1])::uuid));
create policy "owners or editors delete private photos" on storage.objects for delete to authenticated using (
  bucket_id = 'memory-photos' and public.can_edit_trip(((storage.foldername(name))[1])::uuid)
);

do $$
declare table_name text;
begin
  foreach table_name in array array['trips', 'trip_members', 'memories', 'trip_messages', 'live_locations', 'location_sharing_sessions', 'notifications'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = table_name) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end $$;
