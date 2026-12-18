-- CANONICAL: rebuild tat ca cron cua app trong Supabase SQL Editor.
-- File validate config, cap nhat Vault, go cron app cu/legacy va tao lai dung
-- 4 active jobs: 3 HTTP workers + 1 weekly database housekeeping.
-- Payment is intentionally disabled because the customer is not using it yet.
--
-- Chi go cac job thuoc app theo allowlist; KHONG xoa cron khong ro nguon goc.
-- Deploy migration 20260912140000_weekly_housekeeping_indexes truoc khi chay.
-- Supabase Free khong co automatic database backup: backup/export du lieu quan
-- trong truoc khi bat weekly retention lan dau.
--
-- Truoc khi chay:
--   1. Thay 3 gia tri active trong khoi DECLARE ben duoi.
--   2. Hai secret phai trung chinh xac voi bien moi truong tren app server:
--        PUSH_WORKER_SECRET va CRON_SECRET.
--   3. APP_ORIGIN la URL cua app (vi du https://orders.example.com),
--      KHONG phai NEXT_PUBLIC_SUPABASE_URL va khong kem dau / o cuoi.
--   4. Deploy domain va hai secret moi tren app server truoc, sau do chay file
--      nay ngay. Khi rotate secret, push/storage co the tra 401 trong khoang
--      ngan giua hai thao tac vi app va Supabase khong commit cung transaction.
--
-- Script cap nhat 5 Vault entries va tao lai 4 cron jobs:
--   notification: 2, payments: 0 (disabled), storage management: 1.
--   database housekeeping: 1.

begin;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

do $$
declare
  new_app_origin text := 'https://YOUR_PRODUCTION_DOMAIN';
  new_push_worker_secret text := 'REPLACE_WITH_NEW_PUSH_WORKER_SECRET';
  -- new_payment_worker_secret text := 'REPLACE_WITH_NEW_PAYMENT_WORKER_SECRET';
  new_storage_cron_secret text := 'REPLACE_WITH_NEW_CRON_SECRET';
begin
  new_app_origin := rtrim(new_app_origin, '/');

  if new_app_origin like '%YOUR_NEW_PRODUCTION_DOMAIN%'
     or new_app_origin !~ '^https://[^/]+$' then
    raise exception 'APP_ORIGIN phai la domain HTTPS production, khong kem path hoac dau / o cuoi.';
  end if;

  if new_push_worker_secret = 'REPLACE_WITH_NEW_PUSH_WORKER_SECRET'
     or length(new_push_worker_secret) < 32 then
    raise exception 'PUSH_WORKER_SECRET moi phai co it nhat 32 ky tu.';
  end if;

  -- if new_payment_worker_secret = 'REPLACE_WITH_NEW_PAYMENT_WORKER_SECRET'
  --    or length(new_payment_worker_secret) < 32 then
  --   raise exception 'PAYMENT_WORKER_SECRET moi phai co it nhat 32 ky tu.';
  -- end if;

  if new_storage_cron_secret = 'REPLACE_WITH_NEW_CRON_SECRET'
     or length(new_storage_cron_secret) < 32 then
    raise exception 'CRON_SECRET moi phai co it nhat 32 ky tu.';
  end if;

  -- Update moi ban ghi trung ten neu Vault cu tung tao duplicate.
  if exists (select 1 from vault.secrets where name = 'push_drain_url') then
    perform vault.update_secret(
      s.id,
      new_app_origin || '/api/internal/push/drain',
      'push_drain_url',
      'Production web-push drain endpoint'
    )
    from vault.secrets s
    where s.name = 'push_drain_url';
  else
    perform vault.create_secret(
      new_app_origin || '/api/internal/push/drain',
      'push_drain_url',
      'Production web-push drain endpoint'
    );
  end if;

  if exists (select 1 from vault.secrets where name = 'push_cleanup_url') then
    perform vault.update_secret(
      s.id,
      new_app_origin || '/api/internal/push/cleanup',
      'push_cleanup_url',
      'Production web-push cleanup endpoint'
    )
    from vault.secrets s
    where s.name = 'push_cleanup_url';
  else
    perform vault.create_secret(
      new_app_origin || '/api/internal/push/cleanup',
      'push_cleanup_url',
      'Production web-push cleanup endpoint'
    );
  end if;

  if exists (select 1 from vault.secrets where name = 'push_worker_secret') then
    perform vault.update_secret(
      s.id,
      new_push_worker_secret,
      'push_worker_secret',
      'Bearer secret for web-push workers'
    )
    from vault.secrets s
    where s.name = 'push_worker_secret';
  else
    perform vault.create_secret(
      new_push_worker_secret,
      'push_worker_secret',
      'Bearer secret for web-push workers'
    );
  end if;

  /* PAYMENT DISABLED: retained only as a reference for enabling Payment later.
     Also uncomment the variable/validation and use the standalone Payment SQL.
  if exists (select 1 from vault.secrets where name = 'payment_app_origin') then
    perform vault.update_secret(
      s.id,
      new_app_origin,
      'payment_app_origin',
      'Production application origin for payment workers'
    )
    from vault.secrets s
    where s.name = 'payment_app_origin';
  else
    perform vault.create_secret(
      new_app_origin,
      'payment_app_origin',
      'Production application origin for payment workers'
    );
  end if;

  if exists (select 1 from vault.secrets where name = 'payment_worker_secret') then
    perform vault.update_secret(
      s.id,
      new_payment_worker_secret,
      'payment_worker_secret',
      'Bearer secret for payment workers'
    )
    from vault.secrets s
    where s.name = 'payment_worker_secret';
  else
    perform vault.create_secret(
      new_payment_worker_secret,
      'payment_worker_secret',
      'Bearer secret for payment workers'
    );
  end if;
  */

  if exists (select 1 from vault.secrets where name = 'storage_maintenance_url') then
    perform vault.update_secret(
      s.id,
      new_app_origin || '/api/internal/storage/maintenance',
      'storage_maintenance_url',
      'Production storage maintenance endpoint'
    )
    from vault.secrets s
    where s.name = 'storage_maintenance_url';
  else
    perform vault.create_secret(
      new_app_origin || '/api/internal/storage/maintenance',
      'storage_maintenance_url',
      'Production storage maintenance endpoint'
    );
  end if;

  if exists (select 1 from vault.secrets where name = 'storage_maintenance_cron_secret') then
    perform vault.update_secret(
      s.id,
      new_storage_cron_secret,
      'storage_maintenance_cron_secret',
      'Bearer secret for storage maintenance cron'
    )
    from vault.secrets s
    where s.name = 'storage_maintenance_cron_secret';
  else
    perform vault.create_secret(
      new_storage_cron_secret,
      'storage_maintenance_cron_secret',
      'Bearer secret for storage maintenance cron'
    );
  end if;
end
$$;

-- Destructive housekeeping lives outside schemas exposed through the Data API.
create schema if not exists track_order_private;
revoke all on schema track_order_private from public;
revoke all on schema track_order_private from anon, authenticated;

create or replace function track_order_private.run_weekly_housekeeping()
returns jsonb
language plpgsql
security definer
set search_path = ''
set statement_timeout = '8min'
set lock_timeout = '3s'
as $$
declare
  deleted_mutation_idempotency integer := 0;
  deleted_tracking_tokens integer := 0;
  deleted_read_notifications integer := 0;
  deleted_stale_unread_notifications integer := 0;
  deleted_notification_events integer := 0;
  deleted_orphan_status_logs integer := 0;
  deleted_storage_cleanup_runs integer := 0;
  deleted_cron_history integer := 0;
begin
  if not pg_catalog.pg_try_advisory_xact_lock(
    pg_catalog.hashtextextended('track-order:weekly-housekeeping', 0)
  ) then
    return pg_catalog.jsonb_build_object(
      'skipped', true,
      'reason', 'another_housekeeping_run_is_active'
    );
  end if;

  with doomed as (
    select id
    from public."mutation_idempotency"
    where "expiresAt" < pg_catalog.now() - interval '1 day'
    order by "expiresAt"
    limit 10000
  )
  delete from public."mutation_idempotency" target
  using doomed
  where target.id = doomed.id;
  get diagnostics deleted_mutation_idempotency = row_count;

  with doomed as (
    select id
    from public."tracking_tokens"
    where ("expiresAt" is not null and "expiresAt" < pg_catalog.now() - interval '30 days')
       or ("revokedAt" is not null and "revokedAt" < pg_catalog.now() - interval '30 days')
    order by coalesce("revokedAt", "expiresAt")
    limit 5000
  )
  delete from public."tracking_tokens" target
  using doomed
  where target.id = doomed.id;
  get diagnostics deleted_tracking_tokens = row_count;

  with doomed as (
    select id
    from public."user_notifications"
    where "isRead" = true
      and "createdAt" < pg_catalog.now() - interval '180 days'
    order by "createdAt"
    limit 10000
  )
  delete from public."user_notifications" target
  using doomed
  where target.id = doomed.id;
  get diagnostics deleted_read_notifications = row_count;

  with doomed as (
    select id
    from public."user_notifications"
    where "createdAt" < pg_catalog.now() - interval '365 days'
    order by "createdAt"
    limit 5000
  )
  delete from public."user_notifications" target
  using doomed
  where target.id = doomed.id;
  get diagnostics deleted_stale_unread_notifications = row_count;

  with doomed as (
    select event.id
    from public."notification_events" event
    left join public."user_notifications" notification
      on notification."eventId" = event.id
    where event."createdAt" < pg_catalog.now() - interval '365 days'
      and notification.id is null
    order by event."createdAt"
    limit 10000
  )
  delete from public."notification_events" target
  using doomed
  where target.id = doomed.id;
  get diagnostics deleted_notification_events = row_count;

  with doomed as (
    select log.id
    from public."order_status_logs" log
    left join public."user_notifications" notification
      on notification."logId" = log.id
    left join public."notification_events" event
      on event."logId" = log.id
    where log."orderId" is null
      and log."createdAt" < pg_catalog.now() - interval '365 days'
      and notification.id is null
      and event.id is null
    order by log."createdAt"
    limit 5000
  )
  delete from public."order_status_logs" target
  using doomed
  where target.id = doomed.id;
  get diagnostics deleted_orphan_status_logs = row_count;

  with doomed as (
    select id
    from public."storage_cleanup_runs"
    where (
      status = 'COMPLETED'::public."StorageCleanupRunStatus"
      and "createdAt" < pg_catalog.now() - interval '180 days'
    ) or (
      status in (
        'PARTIAL'::public."StorageCleanupRunStatus",
        'FAILED'::public."StorageCleanupRunStatus"
      )
      and "createdAt" < pg_catalog.now() - interval '365 days'
    )
    order by "createdAt"
    limit 200
  )
  delete from public."storage_cleanup_runs" target
  using doomed
  where target.id = doomed.id;
  get diagnostics deleted_storage_cleanup_runs = row_count;

  with doomed as (
    select runid
    from cron.job_run_details
    where end_time is not null
      and end_time < pg_catalog.now() - interval '30 days'
    order by end_time
    limit 20000
  )
  delete from cron.job_run_details target
  using doomed
  where target.runid = doomed.runid;
  get diagnostics deleted_cron_history = row_count;

  return pg_catalog.jsonb_build_object(
    'skipped', false,
    'finishedAt', pg_catalog.clock_timestamp(),
    'mutationIdempotency', deleted_mutation_idempotency,
    'trackingTokens', deleted_tracking_tokens,
    'readNotifications', deleted_read_notifications,
    'staleUnreadNotifications', deleted_stale_unread_notifications,
    'notificationEvents', deleted_notification_events,
    'orphanStatusLogs', deleted_orphan_status_logs,
    'storageCleanupRuns', deleted_storage_cleanup_runs,
    'cronHistory', deleted_cron_history
  );
end;
$$;

revoke all on function track_order_private.run_weekly_housekeeping() from public;
revoke all on function track_order_private.run_weekly_housekeeping() from anon, authenticated;

-- Supabase pg_cron normally uses UTC/GMT. Abort instead of installing the
-- weekly job at an unexpected local time when project config differs.
do $$
declare
  configured_cron_timezone text := pg_catalog.current_setting('cron.timezone', true);
begin
  if configured_cron_timezone is not null
     and pg_catalog.lower(configured_cron_timezone) not in ('gmt', 'utc', 'etc/utc') then
    raise exception 'cron.timezone is %, expected UTC/GMT; adjust schedule before installing.',
      configured_cron_timezone;
  end if;
end
$$;

-- Go ca ten legacy de tranh mot endpoint bi goi boi hai lich.
select cron.unschedule(jobid)
from cron.job
where jobname in (
  'drain-web-push-every-minute',
  'drain-web-push-every-5-minutes',
  'cleanup-web-push-daily',
  'payment-process-every-minute',
  'payment-provision-every-minute',
  'payment-process-every-3-minutes',
  'payment-provision-every-3-minutes',
  'payment-reconcile-every-15-minutes',
  'payment-retention-daily',
  'payment-cron-history-cleanup-weekly',
  'storage-maintenance-hourly',
  'weekly-database-housekeeping'
);

-- Notification: 2 HTTP jobs.
select cron.schedule(
  'drain-web-push-every-5-minutes',
  '*/5 * * * *',
  $cron$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'push_drain_url' limit 1),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets where name = 'push_worker_secret' limit 1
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
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'push_cleanup_url' limit 1),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets where name = 'push_worker_secret' limit 1
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  ) as request_id;
  $cron$
);

-- PAYMENT DISABLED: no payment job is scheduled in this canonical installer.
-- The unschedule allowlist above still removes every current/legacy payment job.
-- To enable Payment later, configure its production credentials and deliberately
-- run docs/payments/supabase-payment-cron.sql, then update this canonical file.

-- Storage management: 1 HTTP job.
select cron.schedule(
  'storage-maintenance-hourly',
  '11 * * * *',
  $cron$
  select net.http_post(
    url := (
      select decrypted_secret from vault.decrypted_secrets where name = 'storage_maintenance_url'
      order by created_at desc limit 1
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets where name = 'storage_maintenance_cron_secret'
        order by created_at desc limit 1
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  ) as request_id;
  $cron$
);

-- Weekly database housekeeping: 02:53 Monday Vietnam / 19:53 Sunday UTC.
-- This minute does not overlap any HTTP job above.
select cron.schedule(
  'weekly-database-housekeeping',
  '53 19 * * 0',
  $cron$
  select track_order_private.run_weekly_housekeeping();
  $cron$
);

-- Fail atomically if the canonical set was not installed exactly as expected.
do $$
declare
  installed_jobs integer;
  active_jobs integer;
  disabled_payment_jobs integer;
begin
  select
    pg_catalog.count(*)::integer,
    pg_catalog.count(*) filter (where active)::integer
  into installed_jobs, active_jobs
  from cron.job
  where jobname in (
    'drain-web-push-every-5-minutes',
    'cleanup-web-push-daily',
    'storage-maintenance-hourly',
    'weekly-database-housekeeping'
  );

  select pg_catalog.count(*)::integer
  into disabled_payment_jobs
  from cron.job
  where jobname in (
    'payment-process-every-minute',
    'payment-provision-every-minute',
    'payment-process-every-3-minutes',
    'payment-provision-every-3-minutes',
    'payment-reconcile-every-15-minutes',
    'payment-retention-daily',
    'payment-cron-history-cleanup-weekly'
  );

  if installed_jobs <> 4 or active_jobs <> 4 or disabled_payment_jobs <> 0 then
    raise exception 'Canonical cron validation failed: installed=%, active=%, payment=%. Rolling back.',
      installed_jobs, active_jobs, disabled_payment_jobs;
  end if;
end
$$;

commit;

-- Ket qua mong doi: 4 app jobs, tat ca active = true; khong co payment job.
select jobid, jobname, schedule, active
from cron.job
where jobname in (
  'drain-web-push-every-5-minutes',
  'cleanup-web-push-daily',
  'storage-maintenance-hourly',
  'weekly-database-housekeeping'
)
order by jobname;

-- Summary must be installed_jobs=4, active_jobs=4, missing_jobs=0.
with expected(jobname) as (
  values
    ('drain-web-push-every-5-minutes'),
    ('cleanup-web-push-daily'),
    ('storage-maintenance-hourly'),
    ('weekly-database-housekeeping')
)
select
  count(job.jobid) as installed_jobs,
  count(job.jobid) filter (where job.active) as active_jobs,
  count(*) filter (where job.jobid is null) as missing_jobs
from expected
left join cron.job job using (jobname);

-- Unknown/non-app jobs are intentionally preserved for manual review.
-- Payment jobs should not appear because the allowlist above unschedules them.
select jobid, jobname, schedule, active
from cron.job
where jobname not in (
  'drain-web-push-every-5-minutes',
  'cleanup-web-push-daily',
  'storage-maintenance-hourly',
  'weekly-database-housekeeping'
)
order by jobname;

-- Kiem tra Vault ma khong hien gia tri secret.
select name, count(*) as copies
from vault.secrets
where name in (
  'push_drain_url',
  'push_cleanup_url',
  'push_worker_secret',
  'storage_maintenance_url',
  'storage_maintenance_cron_secret'
)
group by name
order by name;

-- Sau khi cron da chay, HTTP endpoint phai tra status_code 2xx.
-- select id, status_code, timed_out, error_msg, created
-- from net._http_response
-- order by created desc
-- limit 50;
