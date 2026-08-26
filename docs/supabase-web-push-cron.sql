-- Run manually in Supabase SQL Editor after configuring the production URL.
-- Never commit the real URL or bearer secret. Vault keeps both encrypted.

select vault.create_secret(
  'https://YOUR_PRODUCTION_DOMAIN/api/internal/push/drain',
  'push_drain_url'
);

select vault.create_secret(
  'REPLACE_WITH_PUSH_WORKER_SECRET',
  'push_worker_secret'
);

select vault.create_secret(
  'https://YOUR_PRODUCTION_DOMAIN/api/internal/push/cleanup',
  'push_cleanup_url'
);

-- Idempotent: remove lịch cũ/mới trước khi tạo lại để tránh chạy trùng job.
select cron.unschedule(jobid)
from cron.job
where jobname in ('drain-web-push-every-minute', 'drain-web-push-every-5-minutes');

-- Immediate drain đã chạy ngay sau mutation; cron này chỉ là fallback cho retry/outbox sót.
select cron.schedule(
  'drain-web-push-every-5-minutes',
  '*/5 * * * *',
  $cron$
  select net.http_post(
    url := (
      select decrypted_secret
      from vault.decrypted_secrets
      where name = 'push_drain_url'
      limit 1
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'push_worker_secret'
        limit 1
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $cron$
);

select cron.schedule(
  'cleanup-web-push-daily',
  '0 0 * * *',
  $cron$
  select net.http_post(
    url := (
      select decrypted_secret
      from vault.decrypted_secrets
      where name = 'push_cleanup_url'
      limit 1
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'push_worker_secret'
        limit 1
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $cron$
);

-- Diagnostics:
-- select * from cron.job_run_details order by start_time desc limit 20;
-- select * from net._http_response order by created desc limit 20;
