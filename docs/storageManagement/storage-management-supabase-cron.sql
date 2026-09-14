-- Chạy thủ công trong Supabase SQL Editor SAU KHI endpoint production đã deploy.
-- 1) Thay đúng hai placeholder bên dưới.
-- 2) CRON_SECRET phải trùng với biến môi trường trên Vercel.
-- 3) Script có thể chạy lại: Vault secret được update và cron job được tạo lại.
-- 4) Khi cấu hình toàn bộ app, ưu tiên ../update-all-supabase-http-crons.sql.

begin;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

do $$
declare
  app_origin text := 'https://YOUR_PRODUCTION_DOMAIN';
  maintenance_secret text := 'REPLACE_WITH_CRON_SECRET';
  maintenance_url text;
  secret_id uuid;
begin
  app_origin := rtrim(app_origin, '/');

  if app_origin like '%YOUR_PRODUCTION_DOMAIN%'
     or app_origin !~ '^https://[^/]+$'
     or maintenance_secret = 'REPLACE_WITH_CRON_SECRET'
     or length(maintenance_secret) < 32 then
    raise exception 'Hãy thay production origin HTTPS và CRON_SECRET (tối thiểu 32 ký tự) trước khi chạy script.';
  end if;

  maintenance_url := app_origin || '/api/internal/storage/maintenance';

  select id into secret_id
  from vault.secrets
  where name = 'storage_maintenance_url'
  order by created_at desc
  limit 1;

  if secret_id is null then
    perform vault.create_secret(
      maintenance_url,
      'storage_maintenance_url',
      'Production storage maintenance endpoint'
    );
  else
    perform vault.update_secret(
      secret_id,
      maintenance_url,
      'storage_maintenance_url',
      'Production storage maintenance endpoint'
    );
  end if;

  secret_id := null;
  select id into secret_id
  from vault.secrets
  where name = 'storage_maintenance_cron_secret'
  order by created_at desc
  limit 1;

  if secret_id is null then
    perform vault.create_secret(
      maintenance_secret,
      'storage_maintenance_cron_secret',
      'Bearer secret for storage maintenance cron'
    );
  else
    perform vault.update_secret(
      secret_id,
      maintenance_secret,
      'storage_maintenance_cron_secret',
      'Bearer secret for storage maintenance cron'
    );
  end if;
end
$$;

-- Gỡ job cùng tên trước khi tạo lại để không gọi trùng.
select cron.unschedule(jobid)
from cron.job
where jobname = 'storage-maintenance-hourly';

select cron.schedule(
  'storage-maintenance-hourly',
  '11 * * * *',
  $cron$
  select net.http_post(
    url := (
      select decrypted_secret
      from vault.decrypted_secrets
      where name = 'storage_maintenance_url'
      order by created_at desc
      limit 1
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'storage_maintenance_cron_secret'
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

-- Xác minh sau khi cấu hình:
-- select jobid, jobname, schedule, active from cron.job
-- where jobname = 'storage-maintenance-hourly';
--
-- select status, start_time, end_time, return_message
-- from cron.job_run_details
-- where jobid = (select jobid from cron.job where jobname = 'storage-maintenance-hourly')
-- order by start_time desc limit 20;
--
-- select status_code, error_msg, created
-- from net._http_response order by created desc limit 20;
