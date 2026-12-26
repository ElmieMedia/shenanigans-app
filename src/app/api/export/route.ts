import { requireAdmin } from "@/lib/adminGuard";
import { supabaseAdmin } from "@/lib/supabase/admin";

const TABLES = ["agency_settings", "clients", "client_profiles", "reference_collections", "reference_items", "filming_sessions", "footage_items", "clip_candidates", "render_jobs", "reel_content", "approval_requests", "scheduled_posts", "leads", "lead_followups", "lead_notes", "contracts", "invoices", "websites", "bookings", "report_metrics", "music_tracks"];
// Never exported: secrets, link tokens, and bulky regenerable website HTML/photos.
const DROP: Record<string, string[]> = { client_profiles: ["wifi_password_enc"], approval_requests: ["token_hash"], websites: ["html", "photos"] };

export async function GET() {
  if (!(await requireAdmin())) return new Response("Not allowed", { status: 403 });
  const db = supabaseAdmin(); const out: Record<string, unknown[]> = {};
  for (const t of TABLES) {
    const rows: any[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from(t).select("*").range(from, from + 999);
      if (error) { out[t] = [{ export_error: error.message }]; break; }
      rows.push(...(data ?? [])); if (!data || data.length < 1000) break;
    }
    if (!out[t]) out[t] = rows.map((r) => { const c = { ...r }; (DROP[t] ?? []).forEach((k) => delete c[k]); return c; });
  }
  const body = JSON.stringify({ exported_at: new Date().toISOString(), note: "Database rows only. Videos, logos and audio files are not included; secrets and website HTML are left out.", tables: out }, null, 1);
  return new Response(body, { headers: { "content-type": "application/json", "content-disposition": `attachment; filename="shenanigans-backup-${new Date().toISOString().slice(0, 10)}.json"` } });
}
