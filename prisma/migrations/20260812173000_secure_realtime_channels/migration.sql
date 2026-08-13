-- Supabase Realtime Authorization for private broadcast channels.
-- Clients may only receive their own personal topic. The global refresh topic
-- additionally requires order:view in the short-lived application JWT.
-- There is intentionally no INSERT policy: browser clients cannot spoof events.

DROP POLICY IF EXISTS "receive authorized application broadcasts" ON realtime.messages;

CREATE POLICY "receive authorized application broadcasts"
ON realtime.messages
FOR SELECT
TO authenticated
USING (
  realtime.topic() = (
    'user_notif_' || COALESCE(auth.jwt() ->> 'channel_token', '')
  )
  OR (
    COALESCE(auth.jwt() -> 'permissions', '[]'::jsonb) ? 'order:view'
    AND realtime.topic() = (
      'order_refresh_' || COALESCE(auth.jwt() ->> 'global_channel_token', '')
    )
  )
);
