-- Keep credential/session revocation separate from RBAC claim rotation.
ALTER TABLE "users"
ADD COLUMN "authorizationVersion" INTEGER NOT NULL DEFAULT 0;

-- Realtime JWTs must match both the login session and the current RBAC version.
-- SECURITY DEFINER avoids granting browser roles direct SELECT access to users.
CREATE OR REPLACE FUNCTION public.is_realtime_session_current(
  candidate_user_id text,
  candidate_session_version text,
  candidate_authorization_version text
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
      AND "authorizationVersion"::text = candidate_authorization_version
  );
$$;

REVOKE ALL ON FUNCTION public.is_realtime_session_current(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_realtime_session_current(text, text, text) TO authenticated;

DROP POLICY IF EXISTS "receive authorized application broadcasts" ON realtime.messages;

CREATE POLICY "receive authorized application broadcasts"
ON realtime.messages
FOR SELECT
TO authenticated
USING (
  public.is_realtime_session_current(
    auth.jwt() ->> 'sub',
    auth.jwt() ->> 'session_version',
    auth.jwt() ->> 'authorization_version'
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

DROP FUNCTION public.is_realtime_session_current(text, text);
