import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

const KINDS: Record<string, string> = {
  whatsapp: "a short WhatsApp message (max 90 words), friendly and conversational, ending with one easy question",
  instagram_dm: "a short Instagram DM (max 70 words), casual and personal, no hard sell",
  email: "a cold email with a 'Subject:' line first, then a body of max 150 words",
  call_script: "a 60-second phone call script (about 150 words) with an opener, the problem, the offer, and a closing question",
  followup: "a polite follow-up message (max 60 words) for someone who hasn't replied yet",
};

export async function POST(req: Request) {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  const { data: isAdmin } = user ? await sb.rpc("is_admin") : { data: false };
  if (!user || !isAdmin) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const { leadId, kind } = await req.json().catch(() => ({}));
  if (!KINDS[kind]) return NextResponse.json({ error: "Unknown message type." }, { status: 400 });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return NextResponse.json({ error: "No GEMINI_API_KEY is configured on the server, so nothing was written." });

  const db = supabaseAdmin();
  const { data: l } = await db.from("leads").select("*").eq("id", leadId).single();
  if (!l) return NextResponse.json({ error: "Lead not found." }, { status: 404 });
  const { data: s } = await db.from("agency_settings").select("*").eq("id", 1).single();

  const facts = [
    `Business: ${l.business_name}`, l.category && `Type: ${l.category}`, l.city && `City: ${l.city}`,
    l.website_status === "none" && "They have no website.", l.website_status === "poor" && "Their website is poor quality.",
    l.last_post_date && `Last Instagram/TikTok post: ${l.last_post_date}`, l.followers != null && `Followers: ${l.followers}`, l.rating != null && `Google rating: ${l.rating}`,
  ].filter(Boolean).join("\n");
  const prices = [s?.package_price != null && `Content package: ${s.currency} ${s.package_price} per month (12 Reels, filming, website management)`, s?.website_price != null && `Website build: ${s.currency} ${s.website_price}`].filter(Boolean).join("\n");

  const prompt = `You write sales messages for a small social media marketing agency that films a local business for one hour a month and turns it into 12 professional Reels, with client approval before anything is posted.
Write ${KINDS[kind]}. Sound natural and human, not robotic or salesy. No emojis overload (max 1).
Use ONLY these facts about the lead; never invent details, results, or compliments you can't support:
${facts}
${prices ? `Prices you may quote:\n${prices}` : "No prices are configured, so do not mention any price."}
Sign off as ${s?.agency_name ? `${s.agency_name}${s.agency_phone ? ` (${s.agency_phone})` : ""}` : "[Your name]"}. Return only the message text.`;
  const gen = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }) });
  const out = await gen.json();
  const text = out?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!gen.ok || !text) return NextResponse.json({ error: `AI request failed${out?.error?.message ? `: ${out.error.message}` : "."}` });
  return NextResponse.json({ text: text.trim() });
}
