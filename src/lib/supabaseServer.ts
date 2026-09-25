/**
 * lib/supabaseServer.ts
 */
import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!

/**
 * Dùng Service Role Key để bỏ qua RLS ở Supabase Server, và để thực hiện các tác vụ quản trị.
 * ví dụ : 
 * + thay đổi thông tin đơn hàng
 * + cập nhật trạng thái đơn hàng
 * + cập nhật thông tin người dùng, roles
 * + tạo mới người dùng, xóa người dùng
 * ... (không giới hạn bởi RLS).
 */
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!
export const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)

/** Bound all Storage requests in a deletion attempt while its order lock is held. */
export function createSupabaseAdminWithSignal(signal: AbortSignal) {
  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (url, init) => fetch(url, {
        ...init,
        signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal,
      }),
    },
  });
}
