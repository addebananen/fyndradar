-- Tar bort Fyndradar helt från databasen. Beyond Self påverkas inte. Ta sedan bort Edge Function "fynd-api".
select cron.unschedule('fynd-wake');
drop schema fynd cascade;
delete from vault.secrets where name in ('fynd_cron_secret', 'fynd_vapid_private');
