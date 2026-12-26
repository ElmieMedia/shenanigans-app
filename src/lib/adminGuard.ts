import { supabaseServer } from "@/lib/supabase/server";
export async function requireAdmin(): Promise<boolean> {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return false;
  const { data } = await sb.rpc("is_admin");
  return !!data;
}
