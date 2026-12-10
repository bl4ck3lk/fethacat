-- Concurrent wrong codes from one user could each pass the count check before
-- any of them recorded its attempt. A transaction-level lock per user makes the
-- check and the record one step. join_household and claim_transfer_code both
-- call this function before they record an attempt.
create or replace function private.code_attempts_exceeded(p_uid uuid)
returns boolean
language plpgsql
volatile
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_uid::text, 0));
  return (
    select count(*) >= 10 from private.code_attempts
      where user_id = p_uid and attempted_at > now() - interval '1 hour'
  );
end;
$$;
revoke all on function private.code_attempts_exceeded(uuid) from public;
