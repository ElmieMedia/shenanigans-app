import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { requireAdmin } from "@/lib/adminGuard";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { renderSite } from "@/lib/siteTemplate";

const lines = (s: string | null) => (s ?? "").split("\n").map((x) => x.trim()).filter(Boolean);

export async function POST(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const { clientId, description } = b;
  if (!clientId) return NextResponse.json({ error: "Missing client." }, { status: 400 });
  const db = supabaseAdmin();
  const { data: client } = await db.from("clients").select("business_name, category").eq("id", clientId).single();
  const { data: p } = await db.from("client_profiles").select("*").eq("client_id", clientId).maybeSingle();
  const { data: existing } = await db.from("websites").select("*").eq("client_id", clientId).maybeSingle();
  if (!client) return NextResponse.json({ error: "Client not found." }, { status: 404 });

  let { headline, tagline, about } = b as Record<string, string | undefined>;
  if (!headline && !tagline && !about) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) return NextResponse.json({ error: "No GEMINI_API_KEY is configured, so no copy was written. You can type the headline, tagline and about text yourself and rebuild." });
    const prompt = `Write website copy for a small ${client.category.replace("_", " ")} business called "${client.business_name}".
Owner's description: ${description || "(none given)"}
Services listed: ${lines(p?.services).join("; ") || "(none)"}
Use ONLY these facts. Do not invent awards, years in business, prices, locations, staff names or claims. Plain, warm, specific language.
Return JSON: {"headline": "max 8 words", "tagline": "max 16 words", "about": "2-3 sentences"}`;
    const gen = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json" } }) });
    const out = await gen.json(); const text = out?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!gen.ok || !text) return NextResponse.json({ error: `AI request failed${out?.error?.message ? `: ${out.error.message}` : "."}` });
    try { ({ headline, tagline, about } = JSON.parse(text)); } catch { return NextResponse.json({ error: "AI returned an unreadable result. Try again." }); }
  }

  let logoDataUri = "";
  if (p?.logo_path) {
    const { data: blob } = await db.storage.from("logos").download(p.logo_path);
    if (blob && blob.size <= 2 * 1024 * 1024) logoDataUri = `data:${blob.type || "image/png"};base64,${Buffer.from(await blob.arrayBuffer()).toString("base64")}`;
  }
  const reelLinks: string[] = Array.isArray(b.reelLinks) ? b.reelLinks.map(String).filter(Boolean).slice(0, 12) : existing?.reel_links ?? [];
  const slug = existing?.slug ?? `${client.business_name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "site"}-${randomBytes(3).toString("hex")}`;
  const html = renderSite({
    business: client.business_name, category: client.category, headline: headline ?? "", tagline: tagline ?? "", about: about ?? "",
    services: lines(p?.services), prices: lines(p?.prices), hours: p?.business_hours ?? "", whatsapp: p?.whatsapp ?? "", phone: p?.contact_phone ?? "", email: p?.contact_email ?? "",
    address: p?.address ?? "", instagram: p?.instagram ?? "", tiktok: p?.tiktok ?? "", brandColor: p?.brand_colors?.[0] ?? "", logoDataUri, reelLinks, photos: existing?.photos ?? [], slug,
  });
  const row = { client_id: clientId, slug, description: description ?? existing?.description ?? "", headline: headline ?? "", tagline: tagline ?? "", about: about ?? "", reel_links: reelLinks, html, updated_at: new Date().toISOString() };
  const { error } = await db.from("websites").upsert(row, { onConflict: "client_id" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
