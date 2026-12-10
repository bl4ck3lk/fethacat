-- The person who started a household can remove a member. The removed person
-- loses access, and the invite code changes so that the old code does not let
-- them back in. Their feedings stay in the log.

-- A feeding no longer depends on the membership row of the person who logged
-- it, so a removal keeps the log. The insert policy still requires membership,
-- and deleting a household still deletes its feedings through its cats.
alter table public.feedings drop constraint feedings_household_id_fed_by_fkey;

-- Households that the caller started: the caller is the earliest member.
create function private.my_started_household_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.household_id from public.members m
    where m.user_id = (select auth.uid())
      and not exists (
        select 1 from public.members e
          where e.household_id = m.household_id
            and (e.created_at, e.user_id) < (m.created_at, m.user_id)
      )
$$;
revoke all on function private.my_started_household_ids() from public;
grant execute on function private.my_started_household_ids() to authenticated;

-- A removed person keeps the same user id, so an undo must also require
-- membership.
drop policy "members undo their own feedings" on public.feedings;
create policy "members undo their own feedings" on public.feedings
  for delete to authenticated
  using (
    fed_by = (select auth.uid())
    and household_id in (select private.my_household_ids())
  );

-- Removing a cat deletes its feedings and has no undo.
drop policy "members remove cats" on public.cats;
create policy "the starter removes cats" on public.cats
  for delete to authenticated
  using (household_id in (select private.my_started_household_ids()));

create function public.remove_member(p_household_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from private.my_started_household_ids() as id where id = p_household_id
  ) then
    raise exception 'Only the person who started the household can remove members';
  end if;
  if p_user_id = (select auth.uid()) then
    raise exception 'You cannot remove yourself';
  end if;
  -- join_household and claim_transfer_code take a share lock on this row, so
  -- nobody can join or move a membership while a removal runs.
  perform 1 from public.households where id = p_household_id for update;
  delete from public.members
    where household_id = p_household_id and user_id = p_user_id;
  if not found then
    raise exception 'This person is not in the household';
  end if;
  loop
    begin
      update public.households set invite_code = private.random_code()
        where id = p_household_id;
      return;
    exception when unique_violation then
      -- Code collision: try another code.
    end;
  end loop;
end;
$$;
revoke all on function public.remove_member(uuid, uuid) from public, anon;
grant execute on function public.remove_member(uuid, uuid) to authenticated;

-- The same function as before, plus the lock: after a wait for a removal, the
-- code is checked again, so the old code no longer matches.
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
  select id into v_id from public.households
    where invite_code = upper(btrim(p_code)) for share;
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

-- The same function as before, plus the lock, and it moves feedings only in
-- the households that the old phone still belongs to.
create or replace function public.claim_transfer_code(p_code text)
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
  perform 1 from public.households
    where id in (select household_id from public.members where user_id = v_old)
    order by id for share;
  insert into public.members (household_id, user_id, display_name, created_at)
    select household_id, v_uid, display_name, created_at
      from public.members where user_id = v_old
    on conflict (household_id, user_id) do nothing;
  update public.feedings set fed_by = v_uid
    where fed_by = v_old
      and household_id in (select household_id from public.members where user_id = v_old);
  delete from public.members where user_id = v_old;
  return true;
end;
$$;

-- Realtime: members see the new invite code at once (RLS applies).
alter publication supabase_realtime add table public.households;
