import Link from "next/link";
import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";

const sym = (c: string) => ({ ZAR: "R", USD: "$", GBP: "£" } as Record<string, string>)[c] ?? c;
function sumBy(rows: any[] | null, field: string) {
  const m: Record<string, number> = {};
  (rows ?? []).forEach((r) => { m[r.currency] = (m[r.currency] ?? 0) + Number(r[field]); });
  const e = Object.entries(m); return e.length ? e.map(([c, v]) => `${sym(c)}${v.toLocaleString()}`).join(" + ") : "0";
}

export default async function Dashboard() {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect("/login");
  const { data: isAdmin } = await sb.rpc("is_admin");
  if (!isAdmin) return <main className="p-6"><p className="text-mute">This account isn&apos;t set up as admin (DEPLOY.md part 3).</p></main>;

  const today = new Date().toISOString().slice(0, 10);
  const cnt = (q: any) => q.then((r: any) => ({ n: r.count ?? 0, err: r.error }));
  const [signed, unpaid, newL, contacted, due, pending, sched, pub, manual, failedPosts] = await Promise.all([
    sb.from("contracts").select("client_id, price_monthly, currency").eq("status", "signed"),
    sb.from("invoices").select("amount, currency, due_date").eq("status", "unpaid"),
    cnt(sb.from("leads").select("*", { count: "exact", head: true }).eq("status", "new")),
    cnt(sb.from("leads").select("*", { count: "exact", head: true }).in("status", ["contacted", "replied", "interested", "paid"])),
    cnt(sb.from("lead_followups").select("*", { count: "exact", head: true }).eq("done", false).lte("due_date", today)),
    cnt(sb.from("approval_requests").select("*", { count: "exact", head: true }).eq("status", "pending")),
    cnt(sb.from("scheduled_posts").select("*", { count: "exact", head: true }).eq("status", "scheduled")),
    cnt(sb.from("scheduled_posts").select("*", { count: "exact", head: true }).eq("status", "published")),
    cnt(sb.from("scheduled_posts").select("*", { count: "exact", head: true }).eq("status", "posted_manually")),
    cnt(sb.from("scheduled_posts").select("*", { count: "exact", head: true }).eq("status", "failed")),
  ]);
  const broken = signed.error || unpaid.error || newL.err;
  const activeClients = new Set((signed.data ?? []).map((c: any) => c.client_id)).size;
  const overdue = (unpaid.data ?? []).filter((i: any) => i.due_date < today).length;

  const cards: [string, string | number, string?][] = [
    ["Active clients", activeClients, "with a signed contract"], ["Monthly recurring revenue", sumBy(signed.data, "price_monthly"), "signed contracts"],
    ["Outstanding payments", sumBy(unpaid.data, "amount"), overdue ? `${overdue} overdue` : "none overdue"], ["New leads", newL.n],
    ["Leads contacted", contacted.n], ["Follow-ups due", due.n, "today or earlier"], ["Awaiting client approval", pending.n],
    ["Scheduled", sched.n], ["Failed posts", failedPosts.n, failedPosts.n ? "see Calendar to retry" : undefined], ["Published (platform-confirmed)", pub.n], ["Posted manually", manual.n],
  ];
  return (
    <main className="max-w-3xl mx-auto p-4 pb-24 space-y-6">
      <h1 className="font-display text-3xl font-bold">SHENANIGANS</h1>
      {broken && <p className="rounded-lg bg-bad/10 border border-bad/40 p-3 text-sm">Some numbers couldn&apos;t load. Run supabase/setup-all.sql in Supabase, then refresh.</p>}
      <div className="grid grid-cols-2 gap-3">
        {cards.map(([label, val, sub]) => (
          <div key={label} className="bg-panel border border-line rounded-xl p-4"><p className="text-xs text-mute">{label}</p><p className="font-display text-2xl font-bold mt-1 break-words">{val}</p>{sub && <p className="text-xs text-mute mt-1">{sub}</p>}</div>
        ))}
      </div>
      <section className="bg-panel border border-line rounded-xl p-4"><h2 className="font-semibold">Monthly content performance</h2><p className="text-sm text-mute mt-1">No Instagram or TikTok account is connected, so there are no real metrics to show. Numbers will appear here once connections exist; nothing is estimated.</p></section>
      <div className="grid grid-cols-2 gap-3 text-center">
        {[["/references", "Reference Studio"], ["/footage", "Footage and editing"], ["/calendar", "Approvals and calendar"], ["/leads", "Leads and pipeline"], ["/money", "Contracts and invoices"], ["/settings", "Settings"]].map(([h, l]) => <Link key={h} href={h} className="rounded-xl border border-line py-4">{l}</Link>)}
      </div>
    </main>
  );
}
