-- Run only after replacing these two values with the hosted Supabase project URL
-- and the exact NOTIFICATION_WORKER_SECRET configured for Edge Functions.
-- The worker secret must be a long random value generated outside this file.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
select vault.create_secret('https://<project-ref>.supabase.co', 'traces_project_url');
select vault.create_secret('<same-random-NOTIFICATION_WORKER_SECRET>', 'traces_notification_worker_secret');

select cron.schedule(
  'traces-weather-alerts',
  '*/30 * * * *',
  $$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'traces_project_url') || '/functions/v1/weather-alerts',
      headers := jsonb_build_object(
        'content-type', 'application/json',
        'x-notification-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'traces_notification_worker_secret')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 10000
    );
  $$
);
