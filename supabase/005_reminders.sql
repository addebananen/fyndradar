-- Påminnelser säger till när priset inte är bekräftat, och kommer inte för dolda fynd. Körs efter 004.
create or replace function fynd.wake() returns void language plpgsql set search_path = '' as $$
begin
  insert into fynd.notices (kind, title, body, deal_id)
    select 'reminder', 'Påminnelse: ' || d.title, case when d.gone or d.last_seen < now() - interval '2 days' then 'Priset är inte bekräftat längre. Senast ' || fynd.kr(d.price) || ' hos ' || d.store || '.'
      else fynd.kr(d.price) || ' hos ' || d.store || '.' end, d.id
    from fynd.reminders r join fynd.deals d on d.id = r.deal_id where r.sent_at is null and r.at <= now() and not d.hidden;
  update fynd.reminders set sent_at = now() where sent_at is null and at <= now();
  if exists (select 1 from fynd.notices where pushed_at is null and created_at > now() - interval '3 hours')
     and exists (select 1 from fynd.devices where status = 'active' and push_endpoint is not null) then
    perform net.http_post(
      url := 'https://noamtwazmbtrnyqdmplf.supabase.co/functions/v1/fynd-api',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret',
        (select decrypted_secret from vault.decrypted_secrets where name = 'fynd_cron_secret')),
      body := '{"action":"push"}'::jsonb, timeout_milliseconds := 20000);
  end if;
end $$;
revoke all on function fynd.wake() from public;
