-- Standalone Web Push cron installer for Supabase SQL Editor.
-- Prefer docs/update-all-supabase-http-crons.sql when configuring every module.
-- This file is idempotent and converges to the same Web Push configuration.
-- Never commit the real production URL or bearer secret.

begin;

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

do $$
declare
  app_origin text := 'https://YOUR_PRODUCTION_DOMAIN';
  worker_secret text := 'REPLACE_WITH_PUSH_WORKER_SECRET';
  secret_id uuid;
begin
  app_origin := rtrim(app_origin, '/');

  if app_origin like '%YOUR_PRODUCTION_DOMAIN%'
     or app_origin !~ '^https://[^/]+$' then
    raise exception 'APP_ORIGIN phai la domain HTTPS production, khong kem path hoac dau / o cuoi.';
  end if;

  if worker_secret = 'REPLACE_WITH_PUSH_WORKER_SECRET'
     or length(worker_secret) < 32 then
    raise exception 'PUSH_WORKER_SECRET phai co it nhat 32 ky tu.';
  end if;

  select id into secret_id
  from vault.secrets
  where name = 'push_drain_url'
  order by created_at desc
  limit 1;

  if secret_id is null then
    perform vault.create_secret(
      app_origin || '/api/internal/push/drain',
      'push_drain_url',
      'Production web-push drain endpoint'
    );
  else
    perform vault.update_secret(
      secret_id,
      app_origin || '/api/internal/push/drain',
      'push_drain_url',
      'Production web-push drain endpoint'
    );
  end if;

  secret_id := null;
  select id into secret_id
  from vault.secrets
  where name = 'push_cleanup_url'
  order by created_at desc
  limit 1;

  if secret_id is null then
    perform vault.create_secret(
      app_origin || '/api/internal/push/cleanup',
      'push_cleanup_url',
      'Production web-push cleanup endpoint'
    );
  else
    perform vault.update_secret(
      secret_id,
      app_origin || '/api/internal/push/cleanup',
      'push_cleanup_url',
      'Production web-push cleanup endpoint'
    );
  end if;

  secret_id := null;
  select id into secret_id
  from vault.secrets
  where name = 'push_worker_secret'
  order by created_at desc
  limit 1;

  if secret_id is null then
    perform vault.create_secret(
      worker_secret,
      'push_worker_secret',
      'Bearer secret for web-push workers'
    );
  else
    perform vault.update_secret(
      secret_id,
      worker_secret,
      'push_worker_secret',
      'Bearer secret for web-push workers'
    );
  end if;
end
$$;

-- Idempotent: remove lịch cũ/mới trước khi tạo lại để tránh chạy trùng job.
select cron.unschedule(jobid)
from cron.job
where jobname in (
  'drain-web-push-every-minute',
  'drain-web-push-every-5-minutes',
  'cleanup-web-push-daily'
);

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
      order by created_at desc
      limit 1
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'push_worker_secret'
        order by created_at desc
        limit 1
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  ) as request_id;
  $cron$
);

select cron.schedule(
  'cleanup-web-push-daily',
  '8 0 * * *',
  $cron$
  select net.http_post(
    url := (
      select decrypted_secret
      from vault.decrypted_secrets
      where name = 'push_cleanup_url'
      order by created_at desc
      limit 1
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'push_worker_secret'
        order by created_at desc
        limit 1
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  ) as request_id;
  $cron$
);

commit;

-- Expect exactly two active rows. Cleanup is staggered from payment/storage.
select jobid, jobname, schedule, active
from cron.job
where jobname in (
  'drain-web-push-every-5-minutes',
  'cleanup-web-push-daily'
)
order by jobname;

-- After the next run, HTTP status_code must be 2xx.
-- select id, status_code, timed_out, error_msg, created
-- from net._http_response
-- order by created desc
-- limit 20;
