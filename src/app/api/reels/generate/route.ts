import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { CRITERIA, cleanHashtags, nextPostTime, overallScore } from "@/lib/scoring";

export const maxDuration = 300;
const GEMINI = "https://generativelanguage.googleapis.com";
const MODEL = "gemini-2.5-flash";

export async function POST(req: Request) {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  const { data: isAdmin } = user ? await sb.rpc("is_admin") : { data: false };
  if (!user || !isAdmin) return NextResponse.json({ error: "Not allowed." }, { status: 403 });

  const { jobId } = await req.json().catch(() => ({}));
  if (!jobId) return NextResponse.json({ error: "Missing jobId." }, { status: 400 });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return NextResponse.json({ error: "No GEMINI_API_KEY is configured on the server, so nothing was written or scored." }, { status: 200 });

  const db = supabaseAdmin();
  const { data: job } = await db.from("render_jobs").select("*, clip_candidates(label, hook_idea, footage_items(filming_sessions(client_id, clients(business_name, category))))").eq("id", jobId).single();
  if (!job || job.status !== "done" || !job.output_path) return NextResponse.json({ error: "This Reel isn't finished rendering yet." }, { status: 400 });
  const client = job.clip_candidates?.footage_items?.filming_sessions?.clients;
  const clientId = job.clip_candidates?.footage_items?.filming_sessions?.client_id;

  const { data: settings } = await db.from("agency_settings").select("*").eq("id", 1).single();
  const threshold = settings?.min_video_score ?? 80;

  try {
    const { data: blob, error } = await db.storage.from("renders").download(job.output_path);
    if (error || !blob) return NextResponse.json({ error: `Couldn't read the finished video: ${error?.message ?? "unknown error"}` }, { status: 200 });
    const bytes = await blob.arrayBuffer(); const mime = "video/mp4";

    const start = await fetch(`${GEMINI}/upload/v1beta/files?key=${key}`, {
      method: "POST",
      headers: { "X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start", "X-Goog-Upload-Header-Content-Length": String(bytes.byteLength), "X-Goog-Upload-Header-Content-Type": mime, "Content-Type": "application/json" },
      body: JSON.stringify({ file: { display_name: "reel" } }),
    });
    const uploadUrl = start.headers.get("x-goog-upload-url");
    if (!start.ok || !uploadUrl) return NextResponse.json({ error: `AI service refused the upload (HTTP ${start.status}). Check your GEMINI_API_KEY.` });
    const up = await fetch(uploadUrl, { method: "POST", headers: { "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize", "Content-Length": String(bytes.byteLength) }, body: bytes });
    const file = (await up.json()).file;
    if (!up.ok || !file?.uri) return NextResponse.json({ error: "AI service couldn't store the video." });
    let state = file.state; const t0 = Date.now();
    while (state === "PROCESSING" && Date.now() - t0 < 120_000) {
      await new Promise((r) => setTimeout(r, 3000));
      state = (await (await fetch(`${GEMINI}/v1beta/${file.name}?key=${key}`)).json()).state;
    }
    if (state !== "ACTIVE") return NextResponse.json({ error: "AI service couldn't process this video." });

    const prompt = `You are a social media strategist and a strict video critic. Watch this finished vertical Reel made for a ${client?.category?.replace("_", " ") ?? "local"} business called "${client?.business_name ?? "the client"}".
Facts you may use: the business name and category above, and what you can see or hear in the video. Do NOT invent prices, addresses, phone numbers, opening hours, awards, discounts or claims. Where a contact detail would be needed, write a placeholder in square brackets such as [WhatsApp link].
Write in ${settings?.pref_content_language || "English"} unless the speech in the video is clearly another language, then match that language.${settings?.pref_caption_tone ? ` Tone: ${settings.pref_caption_tone}.` : ""}
Structure every piece of copy as HOOK -> PAYOFF -> CTA.
Score each criterion from 1 to 100 honestly and critically (70 is average, 90+ is exceptional, do not inflate): ${CRITERIA.join(", ")}.
Return JSON: {"hook": "first-line hook, max 12 words", "payoff": "one sentence on what the video delivers", "caption": "full ready-to-post caption: hook, payoff, then CTA, under 220 characters", "description": "2-3 sentence description for the post", "hashtags": ["8 to 12 relevant hashtags without the # symbol, mixing broad and niche"], "cta": "short call to action", "scores": {${CRITERIA.map((c) => `"${c}": number`).join(", ")}}, "improvement_notes": "2-4 concrete things to improve, or what's strong if the score is high"}`;
    const gen = await fetch(`${GEMINI}/v1beta/models/${MODEL}:generateContent?key=${key}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ fileData: { mimeType: mime, fileUri: file.uri } }, { text: prompt }] }], generationConfig: { responseMimeType: "application/json" } }),
    });
    const out = await gen.json();
    const text = out?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!gen.ok || !text) return NextResponse.json({ error: `AI request failed${out?.error?.message ? `: ${out.error.message}` : "."}` });
    let p: any;
    try { p = JSON.parse(text); } catch { return NextResponse.json({ error: "AI returned an unreadable result. Try again." }); }

    const scored = overallScore(p.scores ?? {});
    if (!scored) return NextResponse.json({ error: "The AI didn't return a complete score, so nothing was saved. Try again." });

    const { count } = await db.from("reel_content").select("job_id, render_jobs!inner(clip_candidates!inner(footage_items!inner(filming_sessions!inner(client_id))))", { count: "exact", head: true }).eq("render_jobs.clip_candidates.footage_items.filming_sessions.client_id", clientId);

    const row = {
      job_id: jobId, hook: String(p.hook ?? ""), payoff: String(p.payoff ?? ""), caption: String(p.caption ?? ""), description: String(p.description ?? ""),
      hashtags: cleanHashtags(p.hashtags), cta: String(p.cta ?? ""), suggested_post_time: nextPostTime(settings?.posting_times ?? [], count ?? 0),
      score: scored.overall, score_breakdown: scored.scores, score_notes: String(p.improvement_notes ?? ""), threshold, flagged: scored.overall < threshold,
      generated_at: new Date().toISOString(), edited_at: null,
    };
    const { error: saveErr } = await db.from("reel_content").upsert(row, { onConflict: "job_id" });
    if (saveErr) return NextResponse.json({ error: `Couldn't save: ${saveErr.message}` });
    return NextResponse.json({ ok: true, score: scored.overall, flagged: row.flagged });
  } catch (e) {
    return NextResponse.json({ error: `Request crashed: ${(e as Error).message}` });
  }
}
