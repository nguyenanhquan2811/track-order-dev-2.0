-- Bind Supabase Realtime authorization to the application's revocable session.
-- SECURITY DEFINER avoids granting browser roles direct SELECT access to users.
CREATE OR REPLACE FUNCTION public.is_realtime_session_current(
  candidate_user_id text,
  candidate_session_version text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users
    WHERE id::text = candidate_user_id
      AND "isActive" = true
      AND "sessionVersion"::text = candidate_session_version
  );
$$;

REVOKE ALL ON FUNCTION public.is_realtime_session_current(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_realtime_session_current(text, text) TO authenticated;

DROP POLICY IF EXISTS "receive authorized application broadcasts" ON realtime.messages;

CREATE POLICY "receive authorized application broadcasts"
ON realtime.messages
FOR SELECT
TO authenticated
USING (
  public.is_realtime_session_current(
    auth.jwt() ->> 'sub',
    auth.jwt() ->> 'session_version'
  )
  AND (
    realtime.topic() = (
      'user_notif_' || COALESCE(auth.jwt() ->> 'channel_token', '')
    )
    OR (
      COALESCE(auth.jwt() -> 'permissions', '[]'::jsonb) ? 'order:view'
      AND realtime.topic() = (
        'order_refresh_' || COALESCE(auth.jwt() ->> 'global_channel_token', '')
      )
    )
  )
);
