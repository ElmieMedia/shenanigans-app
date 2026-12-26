export const METRICS = ["views", "reach", "likes", "comments", "shares", "saves", "follower_growth", "website_clicks", "leads_generated"] as const;

/** Engagement rate = (likes+comments+shares+saves) / reach, only when all five figures were entered. */
export function engagementRate(m: { metric: string; value: number }[]): number | null {
  const get = (k: string) => m.filter((x) => x.metric === k).reduce((a, x) => a + Number(x.value), 0);
  const has = (k: string) => m.some((x) => x.metric === k);
  if (!["reach", "likes", "comments", "shares", "saves"].every(has)) return null;
  const reach = get("reach"); if (reach <= 0) return null;
  return Math.round(((get("likes") + get("comments") + get("shares") + get("saves")) / reach) * 1000) / 10;
}

export async function getReport(db: any, clientId: string, month: string) {
  const start = `${month}-01`;
  const [y, mo] = month.split("-").map(Number);
  const end = new Date(Date.UTC(mo === 12 ? y + 1 : y, mo === 12 ? 0 : mo, 1)).toISOString().slice(0, 10);
  const chain = "clip_candidates!inner(footage_items!inner(filming_sessions!inner(client_id)))";
  const f = "clip_candidates.footage_items.filming_sessions.client_id";
  const { data: client } = await db.from("clients").select("business_name, category").eq("id", clientId).single();
  const { data: jobs } = await db.from("render_jobs").select(`id, reel_content(score, flagged), ${chain}`).eq(f, clientId).eq("status", "done").gte("finished_at", start).lt("finished_at", end);
  const ids = (jobs ?? []).map((j: any) => j.id);
  const { data: apps } = ids.length ? await db.from("approval_requests").select("status").in("job_id", ids) : { data: [] };
  const { data: posts } = await db.from("scheduled_posts").select(`status, render_jobs!inner(${chain})`).eq(`render_jobs.${f}`, clientId).gte("scheduled_for", start).lt("scheduled_for", end);
  const { data: metrics } = await db.from("report_metrics").select("platform, metric, value").eq("client_id", clientId).eq("month", start);
  const scores = (jobs ?? []).map((j: any) => j.reel_content?.score).filter((n: any) => typeof n === "number");
  const count = (arr: any[], s: string) => (arr ?? []).filter((x) => x.status === s).length;
  return {
    client, month, reelsCreated: ids.length, scored: scores.length, avgScore: scores.length ? Math.round(scores.reduce((a: number, b: number) => a + b, 0) / scores.length) : null,
    approvals: { approved: count(apps, "approved"), changes: count(apps, "changes_requested"), pending: count(apps, "pending") },
    posts: { scheduled: count(posts, "scheduled"), posted_manually: count(posts, "posted_manually"), published: count(posts, "published") },
    metrics: metrics ?? [], engagement: engagementRate(metrics ?? []),
  };
}
export type ReportData = Awaited<ReturnType<typeof getReport>>;
