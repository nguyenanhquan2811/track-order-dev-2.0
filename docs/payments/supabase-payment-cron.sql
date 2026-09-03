-- Supabase Free: lịch payment cân bằng giữa độ trễ và tài nguyên.
--
-- process:    mỗi 3 phút, tại phút 0, 3, 6, ...
-- provision:  mỗi 3 phút, tại phút 1, 4, 7, ...
-- reconcile:  mỗi 15 phút, tại phút 2, 17, 32, 47
-- retention:  02:08 sáng giờ Việt Nam (19:08 UTC)
-- log cleanup: 02:23 sáng thứ Hai giờ Việt Nam (19:23 UTC Chủ nhật)
--
-- Mỗi phút chỉ có tối đa một HTTP job payment được gọi. Tổng cộng khoảng
-- 1.057 HTTP request/ngày khi dùng payOS, thấp hơn rất nhiều so với khả năng
-- xử lý của pg_net. process/provision vẫn chạy trong health threshold 5 phút;
-- reconcile chạy trong health threshold 30 phút của ứng dụng.
--
-- CÁCH DÙNG
-- 1. Deploy ứng dụng và migration trước.
-- 2. Thay đúng APP_ORIGIN và PAYMENT_WORKER_SECRET trong khối DO bên dưới.
-- 3. PAYMENT_WORKER_SECRET phải trùng biến môi trường trên server.
-- 4. Chạy toàn bộ file một lần trong Supabase SQL Editor.
-- 5. Có thể chạy lại file: secret được cập nhật và job cũ được tạo lại.
--
-- Không commit domain/secret production thật vào repository.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

do $$
declare
  app_origin text := 'https://YOUR_PRODUCTION_DOMAIN';
  worker_secret text := 'REPLACE_WITH_PAYMENT_WORKER_SECRET';
  secret_id uuid;
begin
  app_origin := rtrim(app_origin, '/');

  if app_origin like '%YOUR_PRODUCTION_DOMAIN%'
     or app_origin !~ '^https://[^/]+$' then
    raise exception 'Hãy thay APP_ORIGIN bằng domain HTTPS production, không kèm path.';
  end if;

  if worker_secret = 'REPLACE_WITH_PAYMENT_WORKER_SECRET'
     or length(worker_secret) < 32 then
    raise exception 'Hãy thay PAYMENT_WORKER_SECRET bằng secret production tối thiểu 32 ký tự.';
  end if;

  select id into secret_id
  from vault.secrets
  where name = 'payment_app_origin'
  order by created_at desc
  limit 1;

  if secret_id is null then
    perform vault.create_secret(
      app_origin,
      'payment_app_origin',
      'Production application origin for payment workers'
    );
  else
    perform vault.update_secret(
      secret_id,
      app_origin,
      'payment_app_origin',
      'Production application origin for payment workers'
    );
  end if;

  secret_id := null;

  select id into secret_id
  from vault.secrets
  where name = 'payment_worker_secret'
  order by created_at desc
  limit 1;

  if secret_id is null then
    perform vault.create_secret(
      worker_secret,
      'payment_worker_secret',
      'Bearer secret for payment worker endpoints'
    );
  else
    perform vault.update_secret(
      secret_id,
      worker_secret,
      'payment_worker_secret',
      'Bearer secret for payment worker endpoints'
    );
  end if;
end
$$;

-- Gỡ cả tên job cũ và tên hiện tại để tránh chạy trùng sau khi chạy lại script.
select cron.unschedule(jobid)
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

select cron.schedule(
  'payment-process-every-3-minutes',
  '*/3 * * * *',
  $cron$
  select net.http_post(
    url := (
      select decrypted_secret
      from vault.decrypted_secrets
      where name = 'payment_app_origin'
      order by created_at desc
      limit 1
    ) || '/api/internal/payments/process',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'payment_worker_secret'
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
  'payment-provision-every-3-minutes',
  '1-59/3 * * * *',
  $cron$
  select net.http_post(
    url := (
      select decrypted_secret
      from vault.decrypted_secrets
      where name = 'payment_app_origin'
      order by created_at desc
      limit 1
    ) || '/api/internal/payments/provision',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'payment_worker_secret'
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
  'payment-reconcile-every-15-minutes',
  '2,17,32,47 * * * *',
  $cron$
  select net.http_post(
    url := (
      select decrypted_secret
      from vault.decrypted_secrets
      where name = 'payment_app_origin'
      order by created_at desc
      limit 1
    ) || '/api/internal/payments/reconcile',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'payment_worker_secret'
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
  'payment-retention-daily',
  '8 19 * * *',
  $cron$
  select net.http_post(
    url := (
      select decrypted_secret
      from vault.decrypted_secrets
      where name = 'payment_app_origin'
      order by created_at desc
      limit 1
    ) || '/api/internal/payments/retention',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'payment_worker_secret'
        order by created_at desc
        limit 1
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  ) as request_id;
  $cron$
);

-- pg_cron không tự dọn lịch sử. Chỉ xóa log quá 14 ngày của các job payment
-- hiện tại để tiết kiệm dung lượng, không tác động log của module khác.
select cron.schedule(
  'payment-cron-history-cleanup-weekly',
  '23 19 * * 0',
  $cron$
  delete from cron.job_run_details
  where end_time < now() - interval '14 days'
    and jobid in (
      select jobid
      from cron.job
      where jobname like 'payment-%'
    );
  $cron$
);

-- XÁC MINH JOB
select jobid, jobname, schedule, active
from cron.job
where jobname like 'payment-%'
order by jobname;

-- Sau 5–10 phút, dùng hai truy vấn sau để kiểm tra lịch và HTTP response.
-- cron.job_run_details.status='succeeded' chỉ xác nhận câu SQL đã chạy;
-- net._http_response.status_code=200 mới xác nhận endpoint thành công.

-- select jobid, status, start_time, end_time, return_message
-- from cron.job_run_details
-- where jobid in (
--   select jobid from cron.job where jobname like 'payment-%'
-- )
-- order by start_time desc
-- limit 50;

-- select id, status_code, timed_out, error_msg, created, content
-- from net._http_response
-- order by created desc
-- limit 50;

