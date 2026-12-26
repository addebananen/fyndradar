-- Kräver pg_cron, pg_net och Vault (finns redan i projektet). Körs efter 001.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'fynd_cron_secret');

create or replace function fynd.wake() returns void language plpgsql set search_path = '' as $$
begin
  insert into fynd.notices (kind, title, body, deal_id)
    select 'reminder', 'Påminnelse: ' || d.title, fynd.kr(d.price) || ' hos ' || d.store || '.', d.id
    from fynd.reminders r join fynd.deals d on d.id = r.deal_id where r.sent_at is null and r.at <= now();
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

select cron.schedule('fynd-wake', '* * * * *', 'select fynd.wake()');
