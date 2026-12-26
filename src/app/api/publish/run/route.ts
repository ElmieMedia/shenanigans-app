import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/adminGuard";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { decrypt } from "@/lib/crypto";
import { notify } from "@/lib/notify";

export const maxDuration = 300;
const V = process.env.GRAPH_VERSION ?? "v21.0";
const G = `https://graph.facebook.com/${V}`;

// Publishes due Instagram posts through the official Graph API. A post is only marked "published" after Instagram returns a media id.
export async function POST(req: Request) {
  const bearer = req.headers.get("authorization");
  const cronOk = !!process.env.CRON_SECRET && bearer === `Bearer ${process.env.CRON_SECRET}`;
  if (!cronOk && !(await requireAdmin())) return NextResponse.json({ error: "Not allowed." }, { status: 403 });

  const db = supabaseAdmin();
  const { data: due } = await db.from("scheduled_posts").select("id, job_id, platform").eq("status", "scheduled").eq("platform", "instagram").lte("scheduled_for", new Date().toISOString()).limit(5);
  const results: any[] = [];
  for (const post of due ?? []) {
    // Claim atomically so two runs never post the same Reel twice
    const { data: claimed } = await db.from("scheduled_posts").update({ status: "publishing", error: null }).eq("id", post.id).eq("status", "scheduled").select("id");
    if (!claimed?.length) continue;
    const fail = async (error: string) => { await db.from("scheduled_posts").update({ status: "failed", error }).eq("id", post.id); results.push({ id: post.id, status: "failed", error }); await notify(db, "post_failed", "An Instagram post failed", `A scheduled Reel could not be posted.\n\nReason: ${error}\n\nOpen the Calendar page to retry.`); };
    try {
      const { data: appr } = await db.from("approval_requests").select("id").eq("job_id", post.job_id).eq("status", "approved").limit(1);
      if (!appr?.length) { await fail("No client approval on record, so it was not posted."); continue; }
      const { data: job } = await db.from("render_jobs").select("output_path, reel_content(caption, hashtags), clip_candidates(footage_items(filming_sessions(client_id)))").eq("id", post.job_id).single();
      const clientId = (job as any)?.clip_candidates?.footage_items?.filming_sessions?.client_id;
      const { data: conn } = await db.from("social_connections").select("account_id, token_enc").eq("client_id", clientId).eq("platform", "instagram").maybeSingle();
      if (!conn) { await fail("This client's Instagram account isn't connected (Clients page)."); continue; }
      const token = decrypt(conn.token_enc);
      const { data: signed } = await db.storage.from("renders").createSignedUrl((job as any).output_path, 3600);
      const rc = (job as any).reel_content; const caption = [rc?.caption, (rc?.hashtags ?? []).join(" ")].filter(Boolean).join("\n\n").slice(0, 2200);

      const create = await fetch(`${G}/${conn.account_id}/media`, { method: "POST", body: new URLSearchParams({ media_type: "REELS", video_url: signed!.signedUrl, caption, share_to_feed: "true", access_token: token }) });
      const cj = await create.json(); if (!create.ok || !cj.id) { await fail(`Instagram refused the upload: ${cj?.error?.message ?? create.status}`); continue; }
      let status = "IN_PROGRESS"; const t0 = Date.now();
      while (status === "IN_PROGRESS" && Date.now() - t0 < 240_000) {
        await new Promise((r) => setTimeout(r, 5000));
        const st = await (await fetch(`${G}/${cj.id}?fields=status_code,status&access_token=${encodeURIComponent(token)}`)).json(); status = st.status_code ?? "ERROR";
        if (status === "ERROR" || status === "EXPIRED") { await fail(`Instagram couldn't process the video: ${st.status ?? status}`); break; }
      }
      if (status === "ERROR" || status === "EXPIRED") continue;
      if (status !== "FINISHED") { await fail("Instagram took too long to process the video. Check the account before retrying, in case it posted late."); continue; }
      const pub = await fetch(`${G}/${conn.account_id}/media_publish`, { method: "POST", body: new URLSearchParams({ creation_id: cj.id, access_token: token }) });
      const pj = await pub.json(); if (!pub.ok || !pj.id) { await fail(`Instagram refused to publish: ${pj?.error?.message ?? pub.status}`); continue; }
      await db.from("scheduled_posts").update({ status: "published", platform_post_id: pj.id, published_at: new Date().toISOString() }).eq("id", post.id);
      results.push({ id: post.id, status: "published" });
      await notify(db, "post_published", "A Reel was published to Instagram", `Instagram confirmed the post (media ID ${pj.id}).`);
    } catch (e) { await fail(`Unexpected error: ${(e as Error).message}`); }
  }
  return NextResponse.json({ checked: due?.length ?? 0, results });
}
