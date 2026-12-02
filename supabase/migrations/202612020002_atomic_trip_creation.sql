-- Create a trip and its owner membership as one atomic, authenticated operation.
-- This prevents an RLS or network failure between the two inserts from leaving
-- an ownerless trip behind.
create or replace function public.create_trip(
  trip_name text,
  trip_destination text,
  trip_description text default '',
  trip_starts_on date default null,
  trip_ends_on date default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  new_trip_id uuid;
begin
  if caller_id is null then
    raise exception 'Sign in before creating a trip.' using errcode = '42501';
  end if;
  if trip_name is null or char_length(btrim(trip_name)) not between 1 and 100 then
    raise exception 'Trip name must be between 1 and 100 characters.' using errcode = '22023';
  end if;
  if trip_destination is null or char_length(btrim(trip_destination)) not between 1 and 160 then
    raise exception 'Destination must be between 1 and 160 characters.' using errcode = '22023';
  end if;
  if char_length(coalesce(trip_description, '')) > 1000 then
    raise exception 'Trip description is too long.' using errcode = '22023';
  end if;
  if trip_starts_on is not null and trip_ends_on is not null and trip_ends_on < trip_starts_on then
    raise exception 'The return date must be on or after the departure date.' using errcode = '22023';
  end if;

  -- Repair a missing profile for users who authenticated before the profile trigger.
  insert into public.profiles (id, display_name, avatar_path)
  select u.id,
    coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', ''),
    u.raw_user_meta_data ->> 'avatar_url'
  from auth.users u
  where u.id = caller_id
  on conflict (id) do nothing;

  insert into public.trips (created_by, name, destination, description, starts_on, ends_on)
  values (caller_id, btrim(trip_name), btrim(trip_destination), coalesce(trip_description, ''), trip_starts_on, trip_ends_on)
  returning id into new_trip_id;

  insert into public.trip_members (trip_id, user_id, role, status, invited_by, joined_at)
  values (new_trip_id, caller_id, 'owner', 'accepted', caller_id, now());

  return new_trip_id;
end;
$$;

revoke all on function public.create_trip(text, text, text, date, date) from public, anon;
grant execute on function public.create_trip(text, text, text, date, date) to authenticated;
