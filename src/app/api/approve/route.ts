import { NextResponse } from "next/server";
import { createHash } from "crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { clientKey, limited } from "@/lib/rateLimit";
import { notify } from "@/lib/notify";

// Public endpoint: the secret token in the link is the only credential, and it only reaches one Reel.
export async function POST(req: Request) {
  const { token, decision, comment } = await req.json().catch(() => ({}));
  if (typeof token !== "string" || !["approve", "changes"].includes(decision)) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  if (decision === "changes" && !String(comment ?? "").trim()) return NextResponse.json({ error: "Please say what to change." }, { status: 400 });
  const db = supabaseAdmin();
  if (await limited(db, clientKey(req, "approve"), 30, 10)) return NextResponse.json({ error: "Too many attempts. Please wait a few minutes." }, { status: 429 });
  const hash = createHash("sha256").update(token).digest("hex");
  const { data: r } = await db.from("approval_requests").select("id,status,expires_at").eq("token_hash", hash).maybeSingle();
  if (!r || r.status !== "pending" || new Date(r.expires_at) < new Date()) return NextResponse.json({ error: "This link is no longer valid." }, { status: 410 });
  const { error } = await db.from("approval_requests").update({ status: decision === "approve" ? "approved" : "changes_requested", client_comment: String(comment ?? "").slice(0, 1000) || null, responded_at: new Date().toISOString() }).eq("id", r.id).eq("status", "pending");
  if (error) return NextResponse.json({ error: "Couldn't save your answer." }, { status: 500 });
  const { data: info } = await db.from("approval_requests").select("render_jobs(clip_candidates(footage_items(filming_sessions(clients(business_name)))))").eq("id", r.id).single();
  const biz = (info as any)?.render_jobs?.clip_candidates?.footage_items?.filming_sessions?.clients?.business_name ?? "A client";
  await notify(db, "approval", `${biz} ${decision === "approve" ? "approved" : "asked for changes on"} a Reel`, decision === "approve" ? `${biz} approved a Reel. Schedule it on the Calendar page.` : `${biz} asked for changes:\n\n${String(comment ?? "").slice(0, 1000)}`);
  return NextResponse.json({ ok: true });
}
