import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/adminGuard";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { encrypt } from "@/lib/crypto";

export async function POST(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const { action, clientId, accountId, token } = await req.json().catch(() => ({}));
  if (!clientId) return NextResponse.json({ error: "Missing client." }, { status: 400 });
  const db = supabaseAdmin();
  if (action === "remove") { await db.from("social_connections").delete().eq("client_id", clientId).eq("platform", "instagram"); return NextResponse.json({ ok: true }); }
  if (!/^\d{5,25}$/.test(String(accountId ?? "")) || String(token ?? "").length < 20) return NextResponse.json({ error: "Enter the Instagram account ID (digits only) and the access token." }, { status: 400 });
  try {
    const v = process.env.GRAPH_VERSION ?? "v21.0";
    const check = await fetch(`https://graph.facebook.com/${v}/${accountId}?fields=username&access_token=${encodeURIComponent(token)}`);
    const body = await check.json();
    if (!check.ok) return NextResponse.json({ error: `Instagram rejected these details: ${body?.error?.message ?? check.status}` }, { status: 400 });
    const { error } = await db.from("social_connections").upsert({ client_id: clientId, platform: "instagram", account_id: String(accountId), token_enc: encrypt(String(token)) }, { onConflict: "client_id,platform" });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, username: body.username ?? null });
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}
