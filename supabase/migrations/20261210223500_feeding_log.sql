-- Fethacat: households, members, and a shared feeding log.
-- Access model: a user reads and writes only the households they are a member of.

create schema if not exists private;

create table public.households (
  id uuid primary key default gen_random_uuid(),
  pet_name text not null check (char_length(pet_name) between 1 and 40),
  invite_code text not null unique,
  created_at timestamptz not null default now()
);

create table public.members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 30),
  created_at timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index members_user_id_idx on public.members (user_id);

create table public.feedings (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  fed_by uuid not null default auth.uid(),
  fed_at timestamptz not null default now(),
  note text check (char_length(note) <= 200),
  foreign key (household_id, fed_by)
    references public.members (household_id, user_id) on delete cascade
);
create index feedings_household_fed_at_idx on public.feedings (household_id, fed_at desc);

alter table public.households enable row level security;
alter table public.members enable row level security;
alter table public.feedings enable row level security;

-- Membership lookup for policies. It lives in a schema that the Data API does
-- not expose, and it bypasses RLS so that the members policy does not recurse.
create function private.my_household_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select household_id from public.members where user_id = (select auth.uid())
$$;
revoke all on function private.my_household_ids() from public;
grant usage on schema private to authenticated;
grant execute on function private.my_household_ids() to authenticated;

create policy "members read their households" on public.households
  for select to authenticated
  using (id in (select private.my_household_ids()));

create policy "members read fellow members" on public.members
  for select to authenticated
  using (household_id in (select private.my_household_ids()));

create policy "members read feedings" on public.feedings
  for select to authenticated
  using (household_id in (select private.my_household_ids()));

create policy "members log their own feedings" on public.feedings
  for insert to authenticated
  with check (
    fed_by = (select auth.uid())
    and household_id in (select private.my_household_ids())
  );

create policy "members undo their own feedings" on public.feedings
  for delete to authenticated
  using (fed_by = (select auth.uid()));

-- Table privileges. The client cannot set fed_by or fed_at: the server fills both.
revoke all on public.households, public.members, public.feedings from anon, authenticated;
grant select on public.households, public.members, public.feedings to authenticated;
grant insert (household_id, note) on public.feedings to authenticated;
grant delete on public.feedings to authenticated;

-- Create a household and join it. Returns the household id.
create function public.create_household(p_pet_name text, p_display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
  v_code text;
begin
  if v_uid is null then
    raise exception 'Sign in first';
  end if;
  loop
    -- 8 characters from a 31-character alphabet without look-alike characters.
    select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', (get_byte(b, i) % 31) + 1, 1), '')
      into v_code
      from (select uuid_send(gen_random_uuid()) as b) s,
           unnest(array[0, 1, 2, 3, 4, 5, 10, 11]) as i;
    begin
      insert into public.households (pet_name, invite_code)
        values (btrim(p_pet_name), v_code)
        returning id into v_id;
      exit;
    exception when unique_violation then
      -- Code collision: try another code.
    end;
  end loop;
  insert into public.members (household_id, user_id, display_name)
    values (v_id, v_uid, btrim(p_display_name));
  return v_id;
end;
$$;

-- Join a household by invite code. Returns the household id.
create function public.join_household(p_code text, p_display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Sign in first';
  end if;
  select id into v_id from public.households where invite_code = upper(btrim(p_code));
  if v_id is null then
    raise exception 'Invite code not found';
  end if;
  insert into public.members (household_id, user_id, display_name)
    values (v_id, v_uid, btrim(p_display_name))
    on conflict (household_id, user_id) do update set display_name = excluded.display_name;
  return v_id;
end;
$$;

revoke all on function public.create_household(text, text) from public, anon;
revoke all on function public.join_household(text, text) from public, anon;
grant execute on function public.create_household(text, text) to authenticated;
grant execute on function public.join_household(text, text) to authenticated;

-- Realtime: members receive feeding changes for their households (RLS applies).
alter publication supabase_realtime add table public.feedings;
