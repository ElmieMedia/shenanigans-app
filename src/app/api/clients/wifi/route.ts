import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/adminGuard";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { decrypt, encrypt } from "@/lib/crypto";

export async function POST(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const { action, clientId, ssid, password } = await req.json().catch(() => ({}));
  if (!clientId) return NextResponse.json({ error: "Missing client." }, { status: 400 });
  const db = supabaseAdmin();
  try {
    if (action === "save") {
      if (!ssid) return NextResponse.json({ error: "Enter the network name." }, { status: 400 });
      const { error } = await db.from("client_profiles").upsert({ client_id: clientId, wifi_needed: true, wifi_ssid: String(ssid), wifi_password_enc: password ? encrypt(String(password)) : null, updated_at: new Date().toISOString() }, { onConflict: "client_id" });
      return error ? NextResponse.json({ error: error.message }, { status: 500 }) : NextResponse.json({ ok: true });
    }
    if (action === "reveal") {
      const { data } = await db.from("client_profiles").select("wifi_ssid, wifi_password_enc").eq("client_id", clientId).maybeSingle();
      if (!data?.wifi_ssid) return NextResponse.json({ error: "No Wi-Fi details saved." }, { status: 404 });
      return NextResponse.json({ ssid: data.wifi_ssid, password: data.wifi_password_enc ? decrypt(data.wifi_password_enc) : "" });
    }
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}
