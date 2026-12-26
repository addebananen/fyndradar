-- Alla enheter måste godkännas med koden som visas i appen. Den första godkänner Claude:
--   select fynd.approve('K7PM3X');
-- Resten godkänns i appen under Mer, Enheter.
delete from fynd.config where key = 'claim_until';
create or replace function fynd.approve(p_code text) returns text language plpgsql set search_path = '' as $$
declare v text;
begin
  update fynd.devices set status = 'active' where status = 'pending' and code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g')) and created_at > now() - interval '2 days' returning name into v;
  return coalesce(v || ' är kopplad', 'Ingen enhet väntar med den koden');
end $$;
revoke all on function fynd.approve(text) from public;
