import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const maxDuration = 300;
const GEMINI = "https://generativelanguage.googleapis.com";
const MODEL = "gemini-2.5-flash";
const MAX_BYTES = 200 * 1024 * 1024;

export async function POST(req: Request) {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  const { data: isAdmin } = user ? await sb.rpc("is_admin") : { data: false };
  if (!user || !isAdmin) return NextResponse.json({ error: "Not allowed." }, { status: 403 });

  const { footageId } = await req.json().catch(() => ({}));
  if (!footageId) return NextResponse.json({ error: "Missing footageId." }, { status: 400 });

  const db = supabaseAdmin();
  const { data: item } = await db.from("footage_items").select("*, filming_sessions(client_id, clients(business_name, category))").eq("id", footageId).single();
  if (!item) return NextResponse.json({ error: "Footage not found." }, { status: 404 });

  const set = (p: Record<string, unknown>) => db.from("footage_items").update(p).eq("id", footageId);
  const stop = async (status: string, detail: string) => { await set({ status, status_detail: detail }); return NextResponse.json({ status, detail }); };

  const key = process.env.GEMINI_API_KEY;
  if (!key) return stop("failed", "No GEMINI_API_KEY is configured on the server, so nothing was analysed.");
  if ((item.size_bytes ?? 0) > MAX_BYTES) { await set({ status: "queued", status_detail: "Large file: waiting for the editing worker to analyse it." }); return NextResponse.json({ status: "queued" }); }

  await set({ status: "analyzing", status_detail: null });
  try {
    const clientId = item.filming_sessions?.client_id;
    const client = item.filming_sessions?.clients;

    // Reference Studio integration: use this client's saved style briefs and analysed reference findings.
    const { data: cols } = await db.from("reference_collections").select("name, style_description, instruction, reference_items(status, analysis)").eq("client_id", clientId);
    const styleNotes = (cols ?? []).map((c: any) => {
      const learned = (c.reference_items ?? []).filter((r: any) => r.status === "analyzed" && r.analysis?.recreate_for_client).slice(0, 3).map((r: any) => r.analysis.recreate_for_client);
      return [`Collection "${c.name}"`, c.style_description && `Style brief: ${c.style_description}`, learned.length && `Learned from analysed references: ${learned.join(" | ")}`].filter(Boolean).join(". ");
    }).filter(Boolean).join("\n");

    const { data: blob, error } = await db.storage.from("footage").download(item.storage_path);
    if (error || !blob) return stop("failed", `Couldn't read the stored file: ${error?.message ?? "unknown error"}`);
    const bytes = await blob.arrayBuffer(); const mime = item.mime_type || "video/mp4";

    const start = await fetch(`${GEMINI}/upload/v1beta/files?key=${key}`, {
      method: "POST",
      headers: { "X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start", "X-Goog-Upload-Header-Content-Length": String(bytes.byteLength), "X-Goog-Upload-Header-Content-Type": mime, "Content-Type": "application/json" },
      body: JSON.stringify({ file: { display_name: item.title || "footage" } }),
    });
    const uploadUrl = start.headers.get("x-goog-upload-url");
    if (!start.ok || !uploadUrl) return stop("failed", `AI service refused the upload (HTTP ${start.status}). Check your GEMINI_API_KEY.`);
    const up = await fetch(uploadUrl, { method: "POST", headers: { "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize", "Content-Length": String(bytes.byteLength) }, body: bytes });
    const file = (await up.json()).file;
    if (!up.ok || !file?.uri) return stop("failed", "AI service couldn't store the video.");

    let state = file.state; const t0 = Date.now();
    while (state === "PROCESSING" && Date.now() - t0 < 150_000) {
      await new Promise((r) => setTimeout(r, 3000));
      state = (await (await fetch(`${GEMINI}/v1beta/${file.name}?key=${key}`)).json()).state;
    }
    if (state !== "ACTIVE") return stop("failed", "AI service couldn't process this video file.");

    const prompt = `You are a short-form video editor picking moments from raw footage shot at a ${client?.category?.replace("_", " ") ?? "local"} business called "${client?.business_name ?? "the client"}".
Find up to 8 of the strongest moments that could each become part of a 15-30 second vertical Reel. Prefer clips with a visually striking first second, clear action, a satisfying result, or personality. Skip dead air, shaky or blurry parts, and anything showing private customer details.
${styleNotes ? `The agency's preferred editing style for this client:\n${styleNotes}\nPick moments that suit this style.` : ""}
Only describe what is actually in the video. Use real timestamps in seconds from the start of THIS video. Never invent moments.
Return JSON: {"summary": "1-2 sentences on what this footage contains", "clips": [{"start_seconds": number, "end_seconds": number, "label": "short name", "hook_idea": "a hook line for the first second", "reason": "why this moment is strong"}]}`;
    const gen = await fetch(`${GEMINI}/v1beta/models/${MODEL}:generateContent?key=${key}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ fileData: { mimeType: mime, fileUri: file.uri } }, { text: prompt }] }], generationConfig: { responseMimeType: "application/json" } }),
    });
    const out = await gen.json();
    const text = out?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!gen.ok || !text) return stop("failed", `AI analysis failed${out?.error?.message ? `: ${out.error.message}` : "."}`);
    let parsed: { summary?: string; clips?: any[] };
    try { parsed = JSON.parse(text); } catch { return stop("failed", "AI returned an unreadable result. Try again."); }

    const clips = (parsed.clips ?? []).filter((c) => Number.isFinite(c.start_seconds) && Number.isFinite(c.end_seconds) && c.end_seconds > c.start_seconds && c.start_seconds >= 0)
      .map((c) => ({ footage_id: footageId, start_seconds: c.start_seconds, end_seconds: c.end_seconds, label: String(c.label ?? ""), hook_idea: String(c.hook_idea ?? ""), reason: String(c.reason ?? "") }));
    await db.from("clip_candidates").delete().eq("footage_id", footageId).eq("review_status", "suggested");
    if (clips.length) { const { error: e } = await db.from("clip_candidates").insert(clips); if (e) return stop("failed", `Couldn't save clips: ${e.message}`); }
    await set({ status: "analyzed", status_detail: clips.length ? null : "The AI found no strong moments in this file.", summary: parsed.summary ?? null, analyzed_at: new Date().toISOString() });
    return NextResponse.json({ status: "analyzed", clips: clips.length });
  } catch (e) {
    return stop("failed", `Analysis crashed: ${(e as Error).message}`);
  }
}
