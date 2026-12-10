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
