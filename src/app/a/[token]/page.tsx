import { createHash } from "crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import ApprovalActions from "./ApprovalActions";

export const metadata = { title: "Approve your Reel", robots: { index: false, follow: false } };

export default async function ApprovalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = supabaseAdmin();
  const { data: r } = await db.from("approval_requests").select("*, render_jobs(output_path, reel_content(caption, hashtags, cta), clip_candidates(footage_items(filming_sessions(clients(business_name)))))").eq("token_hash", createHash("sha256").update(token).digest("hex")).maybeSingle();
  const invalid = !r || r.status === "expired" || (r.status === "pending" && new Date(r.expires_at) < new Date());
  if (invalid) return <main className="min-h-screen grid place-items-center p-6 text-center"><p className="text-mute">This link isn&apos;t valid or has expired. Please ask your agency for a new one.</p></main>;

  const job = r.render_jobs; const rc = job?.reel_content;
  const business = job?.clip_candidates?.footage_items?.filming_sessions?.clients?.business_name ?? "your business";
  const { data: signed } = await db.storage.from("renders").createSignedUrl(job.output_path, 3600);

  return (
    <main className="max-w-md mx-auto p-4 pb-16 space-y-4">
      <h1 className="font-display text-2xl font-bold">Approve your Reel</h1>
      <p className="text-mute text-sm">For {business}. Nothing is posted until you approve it.</p>
      {signed?.signedUrl && <video src={signed.signedUrl} controls playsInline className="w-full rounded-xl bg-black max-h-[70vh]" />}
      <section className="bg-panel border border-line rounded-xl p-4 space-y-3 text-sm">
        <div><p className="text-mute text-xs">Caption</p><p className="whitespace-pre-line">{rc?.caption}</p></div>
        {rc?.hashtags?.length > 0 && <div><p className="text-mute text-xs">Hashtags</p><p>{rc.hashtags.join(" ")}</p></div>}
        <div><p className="text-mute text-xs">Planned posting date</p><p>{r.publish_date ?? "To be confirmed"}</p></div>
      </section>
      {r.status === "pending" ? <ApprovalActions token={token} /> : (
        <p className="rounded-lg bg-panel border border-line p-4 text-sm">{r.status === "approved" ? "You approved this Reel. Thank you!" : "You asked for changes. Your agency has been notified."}</p>
      )}
    </main>
  );
}
