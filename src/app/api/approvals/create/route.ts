import { NextResponse } from "next/server";
import { createHash, randomBytes } from "crypto";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function POST(req: Request) {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  const { data: isAdmin } = user ? await sb.rpc("is_admin") : { data: false };
  if (!user || !isAdmin) return NextResponse.json({ error: "Not allowed." }, { status: 403 });

  const { jobId, publishDate } = await req.json().catch(() => ({}));
  const db = supabaseAdmin();
  const { data: job } = await db.from("render_jobs").select("id,status,output_path").eq("id", jobId).single();
  const { data: rc } = await db.from("reel_content").select("job_id").eq("job_id", jobId).maybeSingle();
  if (!job || job.status !== "done" || !job.output_path) return NextResponse.json({ error: "This Reel isn't finished rendering." }, { status: 400 });
  if (!rc) return NextResponse.json({ error: "Write the caption first so the client has something to approve." }, { status: 400 });

  await db.from("approval_requests").update({ status: "expired" }).eq("job_id", jobId).eq("status", "pending");
  const token = randomBytes(24).toString("base64url");
  const { error } = await db.from("approval_requests").insert({ job_id: jobId, token_hash: createHash("sha256").update(token).digest("hex"), publish_date: publishDate || null });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ url: `${new URL(req.url).origin}/a/${token}` });
}
