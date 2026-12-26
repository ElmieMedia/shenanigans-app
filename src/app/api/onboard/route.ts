import { NextResponse } from "next/server";
import { createHash } from "crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { clientKey, limited } from "@/lib/rateLimit";

const TEXT = ["address", "business_hours", "services", "prices", "contact_email", "contact_phone", "whatsapp", "filming_availability", "instagram", "tiktok", "facebook", "website_url", "content_preferences", "excluded_content"];
const IMG: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

// Public endpoint: the secret token in the client's link is the only credential, and it only reaches that client's profile.
export async function POST(req: Request) {
  const fd = await req.formData().catch(() => null);
  const token = fd?.get("token");
  if (!fd || typeof token !== "string") return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const db = supabaseAdmin();
  if (await limited(db, clientKey(req, "onboard"), 10, 60)) return NextResponse.json({ error: "Too many attempts. Please try again later." }, { status: 429 });
  const { data: link } = await db.from("onboarding_links").select("*").eq("token_hash", createHash("sha256").update(token).digest("hex")).maybeSingle();
  if (!link || link.used_at || new Date(link.expires_at) < new Date()) return NextResponse.json({ error: "This link is no longer valid." }, { status: 410 });

  const row: Record<string, unknown> = { client_id: link.client_id, onboarding_status: "complete", completed_at: new Date().toISOString(), updated_at: new Date().toISOString() };
  for (const k of TEXT) row[k] = String(fd.get(k) ?? "").slice(0, 2000).trim() || null;
  row.brand_colors = ["brand_color_1", "brand_color_2"].map((k) => String(fd.get(k) ?? "")).filter((c) => /^#[0-9a-fA-F]{6}$/.test(c));

  const logo = fd.get("logo");
  if (logo instanceof File && logo.size > 0) {
    const ext = IMG[logo.type];
    if (!ext) return NextResponse.json({ error: "Logo must be a PNG, JPG or WebP image." }, { status: 400 });
    if (logo.size > 2 * 1024 * 1024) return NextResponse.json({ error: "Logo must be under 2 MB." }, { status: 400 });
    const path = `${link.client_id}/logo.${ext}`;
    const { error } = await db.storage.from("logos").upload(path, await logo.arrayBuffer(), { contentType: logo.type, upsert: true });
    if (error) return NextResponse.json({ error: "Couldn't save the logo." }, { status: 500 });
    row.logo_path = path;
  }
  const { error } = await db.from("client_profiles").upsert(row, { onConflict: "client_id" });
  if (error) return NextResponse.json({ error: "Couldn't save your details." }, { status: 500 });
  await db.from("onboarding_links").update({ used_at: new Date().toISOString() }).eq("id", link.id);
  return NextResponse.json({ ok: true });
}
