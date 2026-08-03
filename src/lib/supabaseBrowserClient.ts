import { createClient } from '@supabase/supabase-js';

// Singleton pattern — tái dùng cùng 1 instance, tránh tạo nhiều WebSocket connection
let _client: ReturnType<typeof createClient> | null = null;

export function getSupabaseBrowser() {
  if (!_client) {
    _client = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    );
  }
  return _client;
}
