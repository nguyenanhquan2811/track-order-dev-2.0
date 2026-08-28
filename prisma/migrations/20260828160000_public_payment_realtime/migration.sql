-- Extend the existing receive-only Supabase Realtime policy with a public
-- payment topic. Public JWTs cannot publish and cannot join internal channels.
DROP POLICY IF EXISTS "receive authorized application broadcasts" ON realtime.messages;

CREATE POLICY "receive authorized application broadcasts"
ON realtime.messages
FOR SELECT
TO authenticated
USING (
  (
    COALESCE(auth.jwt() ->> 'realtime_kind', '') = 'public_payment'
    AND length(COALESCE(auth.jwt() ->> 'payment_topic', '')) = 32
    AND realtime.topic() = (
      'public_payment_' || COALESCE(auth.jwt() ->> 'payment_topic', '')
    )
  )
  OR
  (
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
  )
);

