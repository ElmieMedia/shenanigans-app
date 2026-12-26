import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const maxDuration = 300; // seconds. Long videos need a real background worker (see README).
const GEMINI = "https://generativelanguage.googleapis.com";
const MODEL = "gemini-2.5-flash";
const MAX_BYTES = 200 * 1024 * 1024;
const SOCIAL = /(instagram\.com|tiktok\.com|youtube\.com|youtu\.be|facebook\.com|fb\.watch)/i;

const ELEMENT_PROMPTS: Record<string, string> = {
  hooks: "hook: what happens in the first 1-3 seconds and why it grabs attention",
  editing_style: "editing_style: overall editing approach, cut frequency, effects",
  transitions: "transitions: transition and effect types used, and roughly when",
  camera_angles: "camera_angles: shot types and angles used",
  captions: "captions: caption/on-screen text style, position, animation, colours",
  pacing: "pacing: rhythm, average shot length, energy curve",
  storytelling: "storytelling: structure from hook to payoff to call to action",
  music: "music: music genre, tempo, sound effects, how audio syncs to cuts",
};

export async function POST(req: Request) {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  const { data: isAdmin } = user ? await sb.rpc("is_admin") : { data: false };
  if (!user || !isAdmin) return NextResponse.json({ error: "Not allowed." }, { status: 403 });

  const { itemId } = await req.json().catch(() => ({}));
  if (!itemId) return NextResponse.json({ error: "Missing itemId." }, { status: 400 });

  const db = supabaseAdmin();
  const { data: item } = await db.from("reference_items").select("*, reference_collections(style_description, learn_elements)").eq("id", itemId).single();
  if (!item) return NextResponse.json({ error: "Reference not found." }, { status: 404 });

  const set = (patch: Record<string, unknown>) => db.from("reference_items").update(patch).eq("id", itemId);
  const stop = async (status: string, detail: string, http = 200) => { await set({ status, status_detail: detail }); return NextResponse.json({ status, detail }, { status: http }); };

  if (!process.env.GEMINI_API_KEY) return stop("failed", "No GEMINI_API_KEY is configured on the server, so nothing was analysed. See DEPLOY.md part 4.", 200);

  await set({ status: "analyzing", status_detail: null });
  try {
    let bytes: ArrayBuffer; let mime = item.mime_type || "video/mp4";

    if (item.kind === "link") {
      if (SOCIAL.test(item.url)) return stop("inaccessible", "This platform doesn't allow its videos to be downloaded, so it was not analysed. Upload the video file instead.");
      const head = await fetch(item.url, { redirect: "follow" }).catch(() => null);
      if (!head || !head.ok) return stop("inaccessible", `The link couldn't be opened${head ? ` (HTTP ${head.status})` : ""}, so it was not analysed.`);
      const type = head.headers.get("content-type") ?? "";
      if (!type.startsWith("video/")) return stop("inaccessible", "The link is a web page, not a direct video file, so it was not analysed. Upload the video file instead.");
      const len = Number(head.headers.get("content-length") ?? 0);
      if (len > MAX_BYTES) return stop("failed", "Video is over 200 MB, too large for this analyser.");
      bytes = await head.arrayBuffer(); mime = type.split(";")[0];
    } else {
      if ((item.size_bytes ?? 0) > MAX_BYTES) return stop("failed", "Video is over 200 MB, too large for this analyser. Upload a shorter reference clip.");
      const { data: blob, error } = await db.storage.from("references").download(item.storage_path);
      if (error || !blob) return stop("failed", `Couldn't read the stored file: ${error?.message ?? "unknown error"}`);
      bytes = await blob.arrayBuffer();
    }
    if (bytes.byteLength > MAX_BYTES) return stop("failed", "Video is over 200 MB, too large for this analyser.");

    const key = process.env.GEMINI_API_KEY;
    // 1. Upload to Gemini Files API (resumable protocol)
    const start = await fetch(`${GEMINI}/upload/v1beta/files?key=${key}`, {
      method: "POST",
      headers: { "X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start", "X-Goog-Upload-Header-Content-Length": String(bytes.byteLength), "X-Goog-Upload-Header-Content-Type": mime, "Content-Type": "application/json" },
      body: JSON.stringify({ file: { display_name: item.title || "reference" } }),
    });
    const uploadUrl = start.headers.get("x-goog-upload-url");
    if (!start.ok || !uploadUrl) return stop("failed", `AI service refused the upload (HTTP ${start.status}). Check your GEMINI_API_KEY.`);
    const up = await fetch(uploadUrl, { method: "POST", headers: { "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize", "Content-Length": String(bytes.byteLength) }, body: bytes });
    const file = (await up.json()).file;
    if (!up.ok || !file?.uri) return stop("failed", "AI service couldn't store the video.");

    // 2. Wait for processing
    let state = file.state; const t0 = Date.now();
    while (state === "PROCESSING" && Date.now() - t0 < 120_000) {
      await new Promise((r) => setTimeout(r, 3000));
      state = (await (await fetch(`${GEMINI}/v1beta/${file.name}?key=${key}`)).json()).state;
    }
    if (state !== "ACTIVE") return stop("failed", "AI service couldn't process this video file.");

    // 3. Analyse only the elements the admin selected
    const learn: string[] = item.reference_collections?.learn_elements ?? Object.keys(ELEMENT_PROMPTS);
    const fields = learn.map((k) => ELEMENT_PROMPTS[k]).filter(Boolean);
    const style = item.reference_collections?.style_description;
    const prompt = `You are a short-form video editor studying a reference video so an editor can recreate the STYLE (never the content) using different footage.
Describe only what you can actually see and hear. If something isn't present or you can't tell, write "not observed". Do not guess.
Return JSON with these string fields: ${fields.join("; ")}; plus "recreate_for_client": concrete, original editing instructions for a small local business that apply this style to its own footage. ${style ? `Desired style brief: ${style}` : ""}`;
    const gen = await fetch(`${GEMINI}/v1beta/models/${MODEL}:generateContent?key=${key}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ fileData: { mimeType: mime, fileUri: file.uri } }, { text: prompt }] }], generationConfig: { responseMimeType: "application/json" } }),
    });
    const out = await gen.json();
    const text = out?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!gen.ok || !text) return stop("failed", `AI analysis failed${out?.error?.message ? `: ${out.error.message}` : "."}`);
    let analysis: Record<string, unknown>;
    try { analysis = JSON.parse(text); } catch { return stop("failed", "AI returned an unreadable result. Try again."); }

    await set({ status: "analyzed", status_detail: null, analysis: { ...analysis, learned_elements: learn }, analyzed_at: new Date().toISOString() });
    return NextResponse.json({ status: "analyzed" });
  } catch (e) {
    return stop("failed", `Analysis crashed: ${(e as Error).message}`);
  }
}
