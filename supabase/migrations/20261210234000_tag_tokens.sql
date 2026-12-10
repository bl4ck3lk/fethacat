-- A secret token per household for NFC tag links, and a "via tag" mark on
-- feedings that came through that link.
--
-- Limit: the token is a link. A person who read a tag once can use the link
-- again from another place. The mark deters casual misuse; it is not proof.

alter table public.feedings add column via_tag boolean not null default false;
-- The client cannot set via_tag: its insert privilege covers household_id,
-- cat_id, and note only.

create table private.tag_tokens (
  household_id uuid primary key references public.households (id) on delete cascade,
  token text not null unique,
  created_at timestamptz not null default now()
);
alter table private.tag_tokens enable row level security;

-- The token of a household, for its earliest member (the person who started
-- it). Other members cannot read the token, so they cannot make a tag link.
create function public.tag_link_token(p_household_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_owner uuid;
begin
  if v_uid is null then
    raise exception 'Sign in first';
  end if;
  select user_id into v_owner from public.members
    where household_id = p_household_id
    order by created_at, user_id limit 1;
  if v_owner is null or v_owner <> v_uid then
    raise exception 'Only the person who started the household can make tag links';
  end if;
  insert into private.tag_tokens (household_id, token)
    values (p_household_id, private.random_code() || private.random_code())
    on conflict (household_id) do nothing;
  return (select token from private.tag_tokens where household_id = p_household_id);
end;
$$;

-- Log a feeding for every cat through a tag link. Returns the number of cats
-- fed, or null when the token does not belong to a household of the caller.
-- A cat that the caller fed in the last 2 minutes is left out. The lock makes
-- two overlapping taps from one user run one after the other.
create function public.log_tag_feeding(p_token text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_household uuid;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'Sign in first';
  end if;
  select t.household_id into v_household
    from private.tag_tokens t
    join public.members m on m.household_id = t.household_id and m.user_id = v_uid
    where t.token = p_token;
  if v_household is null then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 1));
  insert into public.feedings (household_id, cat_id, fed_by, via_tag)
    select v_household, c.id, v_uid, true
      from public.cats c
      where c.household_id = v_household
        and not exists (
          select 1 from public.feedings f
            where f.cat_id = c.id and f.fed_by = v_uid
              and f.fed_at > now() - interval '2 minutes'
        );
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.tag_link_token(uuid) from public, anon;
revoke all on function public.log_tag_feeding(text) from public, anon;
grant execute on function public.tag_link_token(uuid) to authenticated;
grant execute on function public.log_tag_feeding(text) to authenticated;
