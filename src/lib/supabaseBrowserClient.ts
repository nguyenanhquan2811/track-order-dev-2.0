import { createClient } from '@supabase/supabase-js';

// Singleton pattern — tái dùng cùng 1 instance, tránh tạo nhiều WebSocket connection
let _client: ReturnType<typeof createClient> | null = null;

export function getSupabaseBrowser() {
  if (!_client) {
    _client = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        realtime: {
          // Giữ heartbeat ổn định hơn khi tab chạy nền và timer main thread bị throttle.
          worker: true,
        },
      },
    );
  }
  return _client;
}
