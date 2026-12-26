"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import ReportView from "./ReportView";
import { METRICS, type ReportData } from "@/lib/reportData";

export default function Reports() {
  const sb = useMemo(() => supabaseBrowser(), []);
  const [clients, setClients] = useState<any[]>([]);
  const [id, setId] = useState("");
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [data, setData] = useState<ReportData | null>(null);
  const [link, setLink] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const fail = (e: { message: string } | null) => { if (e) setMsg(e.message); return !!e; };

  useEffect(() => { sb.from("clients").select("id,business_name").order("business_name").then(({ data, error }) => { if (!fail(error)) setClients(data ?? []); }); }, [sb]);
  const load = useCallback(async () => {
    if (!id || !/^\d{4}-\d{2}$/.test(month)) { setData(null); return; }
    const res = await fetch(`/api/reports/data?clientId=${id}&month=${month}`); const j = await res.json().catch(() => ({}));
    if (!res.ok || j.error) { setMsg(j.error ?? "Couldn't build the report. Did you run supabase/setup-all.sql?"); setData(null); } else setData(j);
  }, [id, month]);
  useEffect(() => { setLink(""); load(); }, [load]);

  async function addMetric(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; const f = new FormData(form); const v = Number(f.get("value"));
    if (!Number.isFinite(v)) { setMsg("Enter a number."); return; }
    const { error } = await sb.from("report_metrics").upsert({ client_id: id, month: `${month}-01`, platform: String(f.get("platform")), metric: String(f.get("metric")), value: v }, { onConflict: "client_id,month,platform,metric" });
    if (!fail(error)) { form.reset(); load(); }
  }
  async function removeMetric(platform: string, metric: string) { const { error } = await sb.from("report_metrics").delete().eq("client_id", id).eq("month", `${month}-01`).eq("platform", platform).eq("metric", metric); if (!fail(error)) load(); }
  async function share() {
    const res = await fetch("/api/links/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "report", clientId: id, month }) });
    const j = await res.json().catch(() => ({})); if (j.url) setLink(j.url); else setMsg(j.error ?? "Couldn't create the link.");
  }
  const input = "w-full rounded-lg bg-ink border border-line px-3 py-3"; const btn = "rounded-lg border border-line px-3 py-2 text-sm";

  return (
    <main className="max-w-3xl mx-auto p-4 pb-24 space-y-6">
      <header><h1 className="font-display text-3xl font-bold">Reports</h1><p className="text-mute text-sm">Monthly client reports you can share.</p></header>
      {msg && <p role="status" onClick={() => setMsg(null)} className="rounded-lg bg-panel border border-line px-3 py-2 text-sm">{msg}</p>}
      <section className="bg-panel border border-line rounded-xl p-4 grid grid-cols-2 gap-2">
        <select className={input} value={id} onChange={(e) => setId(e.target.value)}><option value="">Choose client</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.business_name}</option>)}</select>
        <input type="month" className={input} value={month} onChange={(e) => setMonth(e.target.value)} />
      </section>
      {data && (<>
        <section className="bg-panel border border-line rounded-xl p-4 space-y-3"><h2 className="font-semibold">Platform figures</h2>
          <p className="text-xs text-mute">Instagram and TikTok aren&apos;t connected, so enter figures from each platform&apos;s own insights screen. They&apos;re labelled “entered by your agency” in the report.</p>
          <form onSubmit={addMetric} className="grid grid-cols-3 gap-2">
            <select name="platform" className={input}>{["instagram", "tiktok", "website", "other"].map((p) => <option key={p}>{p}</option>)}</select>
            <select name="metric" className={input}>{METRICS.map((m) => <option key={m} value={m}>{m.replace("_", " ")}</option>)}</select>
            <input name="value" type="number" step="any" required placeholder="Value" className={input} />
            <button className="col-span-3 rounded-lg border border-line py-3">Save figure</button>
          </form>
          {(data.metrics as any[]).map((m) => <div key={m.platform + m.metric} className="flex justify-between text-sm"><span>{m.metric.replace("_", " ")} ({m.platform}): {m.value}</span><button className="text-bad" onClick={() => removeMetric(m.platform, m.metric)}>Remove</button></div>)}
        </section>
        <section className="bg-ink border border-line rounded-xl p-4"><ReportView data={data} /></section>
        <section className="space-y-2"><button className={btn} onClick={share}>Create client share link</button>
          {link && <div className="space-y-2"><input readOnly className={input} value={link} onFocus={(e) => e.target.select()} /><div className="flex gap-2"><button className={btn} onClick={() => navigator.clipboard.writeText(link)}>Copy</button><a className={btn} target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent("Here's your monthly report: " + link)}`}>Share on WhatsApp</a></div><p className="text-xs text-mute">Shown once, valid 30 days, opens only this client&apos;s report for this month. The page has a Save as PDF button.</p></div>}</section>
      </>)}
    </main>
  );
}
