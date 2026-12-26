import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/adminGuard";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { sanitizeStyle } from "@/lib/style";

export async function POST(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const { collectionId, clear } = await req.json().catch(() => ({}));
  const db = supabaseAdmin();
  if (clear) { await db.from("reference_collections").update({ render_style: null }).eq("id", collectionId); return NextResponse.json({ ok: true }); }
  const key = process.env.GEMINI_API_KEY;
  if (!key) return NextResponse.json({ error: "No GEMINI_API_KEY is configured, so no style was created." });
  const { data: col } = await db.from("reference_collections").select("name, style_description, reference_items(status, analysis)").eq("id", collectionId).single();
  const analyses = (col?.reference_items ?? []).filter((r: any) => r.status === "analyzed" && r.analysis).map((r: any) => r.analysis);
  if (!analyses.length && !col?.style_description) return NextResponse.json({ error: "Analyse at least one reference (or write a style brief) first, so there's something to learn from." });

  const prompt = `Translate these editing-style findings into settings for a simple video renderer. The renderer supports ONLY these settings:
- caption_position: "bottom" or "middle"
- accent: caption highlight colour as hex like #ffcc00
- caption_size: 60-100
- zoom_max: 1.0 (no zoom) to 1.25 (strong slow push-in)
- contrast: 1.0-1.2, saturation: 1.0-1.4
- words_per_chunk: 1-4 (fewer = punchier captions)
- trim_gap: 0.4-1.2 seconds of silence allowed before it is cut (lower = tighter, faster pacing)
Pick values that best match the findings. If a finding doesn't map to a setting, ignore it. Do not invent findings.
Style brief: ${col?.style_description || "(none)"}
Findings: ${JSON.stringify(analyses).slice(0, 6000)}
Return JSON with exactly those keys.`;
  const gen = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json" } }) });
  const out = await gen.json(); const text = out?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!gen.ok || !text) return NextResponse.json({ error: `AI request failed${out?.error?.message ? `: ${out.error.message}` : "."}` });
  let raw: any; try { raw = JSON.parse(text); } catch { return NextResponse.json({ error: "AI returned an unreadable result. Try again." }); }
  const style = sanitizeStyle(raw);
  await db.from("reference_collections").update({ render_style: style }).eq("id", collectionId);
  return NextResponse.json({ style });
}
