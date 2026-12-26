import type { ReportData } from "@/lib/reportData";
const LABEL: Record<string, string> = { views: "Views", reach: "Reach", likes: "Likes", comments: "Comments", shares: "Shares", saves: "Saves", follower_growth: "Follower growth", website_clicks: "Website clicks", leads_generated: "Leads generated" };
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });

export default function ReportView({ data }: { data: ReportData }) {
  const m = data.metrics as { platform: string; metric: string; value: number }[];
  return (
    <article className="space-y-5">
      <header><p className="text-mute text-sm">Monthly content report</p><h1 className="font-display text-3xl font-bold">{data.client?.business_name}</h1><p className="text-mute">{monthName(data.month)}</p></header>
      <section className="grid grid-cols-2 gap-3">
        {[["Reels created", data.reelsCreated], ["Average quality score", data.avgScore != null ? `${data.avgScore}/100` : "n/a"], ["Approved by you", data.approvals.approved], ["Changes requested", data.approvals.changes], ["Scheduled", data.posts.scheduled], ["Posted", data.posts.posted_manually + data.posts.published]].map(([l, v]) => (
          <div key={String(l)} className="bg-panel border border-line rounded-xl p-4"><p className="text-xs text-mute">{l}</p><p className="font-display text-2xl font-bold">{v}</p></div>))}
      </section>
      <p className="text-xs text-mute">Quality scores are AI critiques of each video, not predictions of views.</p>
      <section className="bg-panel border border-line rounded-xl p-4 space-y-2">
        <h2 className="font-semibold">Platform results</h2>
        {m.length === 0 ? <p className="text-sm text-mute">No platform figures are available for this month.</p> : (<>
          <p className="text-xs text-mute">Figures below were entered by your agency from the platform&apos;s own insights. They were not pulled automatically.</p>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">{m.map((x) => <div key={x.platform + x.metric} className="contents"><dt className="text-mute">{LABEL[x.metric]} ({x.platform})</dt><dd className="text-right">{Number(x.value).toLocaleString()}</dd></div>)}</dl>
          {data.engagement != null ? <p className="text-sm">Engagement rate: <b>{data.engagement}%</b> <span className="text-xs text-mute">(calculated from the figures above: likes, comments, shares and saves divided by reach)</span></p> : <p className="text-xs text-mute">Engagement rate isn&apos;t shown because reach, likes, comments, shares and saves weren&apos;t all provided.</p>}
        </>)}
        <p className="text-xs text-mute">Metrics not listed are unavailable, not zero.</p>
      </section>
    </article>
  );
}
