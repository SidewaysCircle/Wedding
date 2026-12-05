-- =====================================================================
-- Wedding RSVP database
-- Run once in Supabase: SQL Editor → New query → paste all of this → Run.
-- Safe to re-run: it only creates what is missing and replaces functions.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Admins: Supabase users allowed into admin.html
-- ---------------------------------------------------------------------
create table if not exists public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------
-- Invite codes: 6 characters, no look-alikes (0/O, 1/I/L)
-- ---------------------------------------------------------------------
create or replace function public.gen_invite_code()
returns text
language plpgsql volatile set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  bytes bytea := extensions.gen_random_bytes(6);
  result text := '';
begin
  for i in 0..5 loop
    result := result || substr(alphabet, 1 + (get_byte(bytes, i) % length(alphabet)), 1);
  end loop;
  return result;
end;
$$;

-- ---------------------------------------------------------------------
-- Invitations: one row per invited party, plus their reply
-- ---------------------------------------------------------------------
create table if not exists public.invitations (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique default public.gen_invite_code(),
  party_name       text not null check (length(trim(party_name)) > 0),
  email            text,                       -- prefilled by you; guests can update it
  max_guests       int  not null default 2 check (max_guests between 1 and 20),
  plus_one_allowed boolean not null default false,
  admin_notes      text,                       -- private, never shown to guests

  -- the guest's reply (empty until they respond)
  attending        boolean,
  guests_attending int check (guests_attending >= 0),   -- not counting a plus one
  plus_one         boolean,
  plus_one_name    text,
  dietary          text,
  song             text,
  message          text,
  responded_at     timestamptz,

  created_at       timestamptz not null default now()
);

-- Upgrade an older copy of this table (no-ops on a fresh install)
alter table public.invitations add column if not exists plus_one_allowed boolean not null default false;
-- An earlier version kept guest-typed emails in a separate column: merge it back
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'invitations'
               and column_name = 'guest_email') then
    update public.invitations set email = coalesce(guest_email, email);
    alter table public.invitations drop column guest_email;
  end if;
end;
$$;
alter table public.invitations add column if not exists plus_one      boolean;
alter table public.invitations add column if not exists plus_one_name text;

alter table public.admins      enable row level security;
alter table public.invitations enable row level security;

-- Only admins can see or change anything directly.
drop policy if exists "admins manage invitations" on public.invitations;
create policy "admins manage invitations" on public.invitations
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admins read admins" on public.admins;
create policy "admins read admins" on public.admins
  for select to authenticated
  using (public.is_admin());

revoke all on public.invitations, public.admins from anon;

-- Signed-in users need table access for the admin page; the policies above
-- then limit it to admins. (Newer Supabase projects don't grant this automatically.)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.invitations to authenticated;
grant select on public.admins to authenticated;

-- ---------------------------------------------------------------------
-- Guest access: look up and answer ONE invitation by its code
-- ---------------------------------------------------------------------
-- Drop older versions first: their inputs/outputs have changed.
drop function if exists public.get_invitation(text);
drop function if exists public.submit_rsvp(text, boolean, int, text, text, text, text);
drop function if exists public.submit_rsvp(text, boolean, int, text, boolean, text, text, text, text);

create function public.get_invitation(p_code text)
returns table (
  party_name text, email text,
  max_guests int, plus_one_allowed boolean,
  attending boolean, guests_attending int,
  plus_one boolean, plus_one_name text,
  dietary text, song text, message text, responded_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select i.party_name,
         i.email,
         i.max_guests, i.plus_one_allowed,
         i.attending, i.guests_attending,
         i.plus_one, i.plus_one_name,
         i.dietary, i.song, i.message, i.responded_at
  from public.invitations i
  where i.code = upper(trim(p_code));
$$;

-- Guests can only change their reply and email. Names, guest numbers
-- and plus-one permission are never changed from here.
create function public.submit_rsvp(
  p_code text, p_attending boolean, p_guests int,
  p_email text, p_plus_one boolean, p_plus_one_name text,
  p_dietary text, p_song text, p_message text
)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  inv public.invitations%rowtype;
  v_plus_one boolean;
begin
  select * into inv
  from public.invitations where code = upper(trim(p_code));
  if not found then
    return false;
  end if;

  if p_attending is null then
    raise exception 'Please say whether you can come';
  end if;
  if p_attending and (p_guests is null or p_guests < 1 or p_guests > inv.max_guests) then
    raise exception 'Number of guests must be between 1 and %', inv.max_guests;
  end if;

  v_plus_one := p_attending and inv.plus_one_allowed and coalesce(p_plus_one, false);
  if v_plus_one and nullif(trim(p_plus_one_name), '') is null then
    raise exception 'Please tell us your plus one''s name';
  end if;

  update public.invitations set
    attending        = p_attending,
    guests_attending = case when p_attending then p_guests else 0 end,
    plus_one         = case when p_attending and inv.plus_one_allowed then v_plus_one end,
    plus_one_name    = case when v_plus_one then left(trim(p_plus_one_name), 200) end,
    email            = coalesce(left(nullif(trim(p_email), ''), 200), email),
    dietary          = case when p_attending then left(nullif(trim(p_dietary), ''), 1000) end,
    song             = case when p_attending then left(nullif(trim(p_song), ''), 300) end,
    message          = left(nullif(trim(p_message), ''), 2000),
    responded_at     = now()
  where id = inv.id;

  return true;
end;
$$;

-- Who may call which function
revoke execute on function public.get_invitation(text) from public;
revoke execute on function public.submit_rsvp(text, boolean, int, text, boolean, text, text, text, text) from public;
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.gen_invite_code() from public, anon;

grant execute on function public.get_invitation(text) to anon, authenticated;
grant execute on function public.submit_rsvp(text, boolean, int, text, boolean, text, text, text, text) to anon, authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.gen_invite_code() to authenticated;

-- =====================================================================
-- LAST STEP: make yourself an admin.
-- First create your login in Authentication → Users → Add user,
-- then put that email below and run just this statement.
-- =====================================================================
-- insert into public.admins (user_id)
-- select id from auth.users where email = 'you@example.com'
-- on conflict do nothing;
