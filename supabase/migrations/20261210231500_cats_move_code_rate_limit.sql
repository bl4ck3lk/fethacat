-- Several cats per household, a one-time code to move an identity to a new
-- phone, and a limit on wrong invite codes and move codes.

-- ---------------------------------------------------------------- cats
create table public.cats (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  created_at timestamptz not null default now(),
  unique (household_id, id)
);
alter table public.cats enable row level security;

-- Each existing household gets one cat, named after its pet_name.
insert into public.cats (household_id, name)
  select id, pet_name from public.households;

-- One feeding row per cat. A meal for several cats is several rows that share
-- fed_by and fed_at.
alter table public.feedings add column cat_id uuid;
update public.feedings f set cat_id = c.id
  from public.cats c where c.household_id = f.household_id;
alter table public.feedings alter column cat_id set not null;
alter table public.feedings
  add constraint feedings_cat_fkey foreign key (household_id, cat_id)
  references public.cats (household_id, id) on delete cascade;
create index feedings_cat_id_idx on public.feedings (cat_id);

-- A client that sends no cat_id (an older cached page) feeds the first cat.
create function private.feedings_default_cat()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.cat_id is null then
    select id into new.cat_id from public.cats
      where household_id = new.household_id
      order by created_at, id limit 1;
  end if;
  return new;
end;
$$;
revoke all on function private.feedings_default_cat() from public;
create trigger feedings_default_cat before insert on public.feedings
  for each row execute function private.feedings_default_cat();

create policy "members read cats" on public.cats
  for select to authenticated
  using (household_id in (select private.my_household_ids()));

create policy "members add cats" on public.cats
  for insert to authenticated
  with check (household_id in (select private.my_household_ids()));

create policy "members remove cats" on public.cats
  for delete to authenticated
  using (household_id in (select private.my_household_ids()));

revoke all on public.cats from anon, authenticated;
grant select, delete on public.cats to authenticated;
grant insert (household_id, name) on public.cats to authenticated;
grant insert (cat_id) on public.feedings to authenticated;

alter publication supabase_realtime add table public.cats;

-- ------------------------------------------------- codes and the limit
-- 8 characters from a 31-character alphabet without look-alike characters.
create function private.random_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', (get_byte(b, i) % 31) + 1, 1), '')
    from (select uuid_send(gen_random_uuid()) as b) s,
         unnest(array[0, 1, 2, 3, 4, 5, 10, 11]) as i
$$;
revoke all on function private.random_code() from public;

-- Wrong invite codes and wrong move codes, per user. Only the functions below
-- read and write these tables.
create table private.code_attempts (
  user_id uuid not null references auth.users (id) on delete cascade,
  attempted_at timestamptz not null default now()
);
create index code_attempts_user_idx on private.code_attempts (user_id, attempted_at);
alter table private.code_attempts enable row level security;

create table private.transfer_codes (
  code text primary key,
  user_id uuid not null unique references auth.users (id) on delete cascade,
  expires_at timestamptz not null
);
alter table private.transfer_codes enable row level security;

-- True when the user has 10 or more wrong codes in the last hour.
create function private.code_attempts_exceeded(p_uid uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select count(*) >= 10 from private.code_attempts
    where user_id = p_uid and attempted_at > now() - interval '1 hour'
$$;
revoke all on function private.code_attempts_exceeded(uuid) from public;

-- Create a household with its first cat, and join it. Returns the household id.
create or replace function public.create_household(p_pet_name text, p_display_name text)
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
  loop
    begin
      insert into public.households (pet_name, invite_code)
        values (btrim(p_pet_name), private.random_code())
        returning id into v_id;
      exit;
    exception when unique_violation then
      -- Code collision: try another code.
    end;
  end loop;
  insert into public.cats (household_id, name) values (v_id, btrim(p_pet_name));
  insert into public.members (household_id, user_id, display_name)
    values (v_id, v_uid, btrim(p_display_name));
  return v_id;
end;
$$;

-- Join a household by invite code. Returns the household id, or null when the
-- code is wrong. A wrong code does not raise, so that the attempt is recorded.
create or replace function public.join_household(p_code text, p_display_name text)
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
  if private.code_attempts_exceeded(v_uid) then
    raise exception 'Too many wrong codes. Try again in an hour.';
  end if;
  select id into v_id from public.households where invite_code = upper(btrim(p_code));
  if v_id is null then
    delete from private.code_attempts where attempted_at < now() - interval '1 day';
    insert into private.code_attempts (user_id) values (v_uid);
    return null;
  end if;
  insert into public.members (household_id, user_id, display_name)
    values (v_id, v_uid, btrim(p_display_name))
    on conflict (household_id, user_id) do update set display_name = excluded.display_name;
  return v_id;
end;
$$;

-- Old phone: get a one-time code, valid for 10 minutes. A new code replaces
-- the previous code of the same user.
create function public.create_transfer_code()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_code text := private.random_code();
begin
  if v_uid is null then
    raise exception 'Sign in first';
  end if;
  if not exists (select 1 from public.members where user_id = v_uid) then
    raise exception 'Join a household first';
  end if;
  delete from private.transfer_codes where expires_at < now();
  insert into private.transfer_codes (code, user_id, expires_at)
    values (v_code, v_uid, now() + interval '10 minutes')
    on conflict (user_id) do update
      set code = excluded.code, expires_at = excluded.expires_at;
  return v_code;
end;
$$;

-- New phone: take over the memberships and the feedings of the user who made
-- the code. Returns false when the code is wrong or expired. The code works once.
create function public.claim_transfer_code(p_code text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_old uuid;
begin
  if v_uid is null then
    raise exception 'Sign in first';
  end if;
  if private.code_attempts_exceeded(v_uid) then
    raise exception 'Too many wrong codes. Try again in an hour.';
  end if;
  delete from private.transfer_codes
    where code = upper(btrim(p_code)) and expires_at > now()
    returning user_id into v_old;
  if v_old is null then
    delete from private.code_attempts where attempted_at < now() - interval '1 day';
    insert into private.code_attempts (user_id) values (v_uid);
    return false;
  end if;
  if v_old = v_uid then
    return true;
  end if;
  insert into public.members (household_id, user_id, display_name, created_at)
    select household_id, v_uid, display_name, created_at
      from public.members where user_id = v_old
    on conflict (household_id, user_id) do nothing;
  update public.feedings set fed_by = v_uid where fed_by = v_old;
  delete from public.members where user_id = v_old;
  return true;
end;
$$;

revoke all on function public.create_transfer_code() from public, anon;
revoke all on function public.claim_transfer_code(text) from public, anon;
grant execute on function public.create_transfer_code() to authenticated;
grant execute on function public.claim_transfer_code(text) to authenticated;
