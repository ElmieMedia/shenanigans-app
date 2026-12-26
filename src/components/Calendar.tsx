"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";

export default function Calendar() {
  const sb = useMemo(() => supabaseBrowser(), []);
  const [posts, setPosts] = useState<any[]>([]);
  const [approved, setApproved] = useState<any[]>([]);
  const [changes, setChanges] = useState<any[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [view, setView] = useState<"list" | "grid">("grid");
  const [cursor, setCursor] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const fail = (e: { message: string } | null) => { if (e) setMsg(e.message); return !!e; };
  const SEL = "render_jobs(reel_content(caption, suggested_post_time), clip_candidates(footage_items(filming_sessions(clients(business_name)))))";

  const load = useCallback(async () => {
    const [p, a, c] = await Promise.all([
      sb.from("scheduled_posts").select(`*, ${SEL}`).order("scheduled_for"),
      sb.from("approval_requests").select(`*, ${SEL}`).eq("status", "approved"),
      sb.from("approval_requests").select(`*, ${SEL}`).eq("status", "changes_requested").order("responded_at", { ascending: false }),
    ]);
    if (p.error) { setMsg("Run supabase/setup-all.sql in Supabase first."); return; }
    setPosts(p.data ?? []); setApproved(a.data ?? []); setChanges(c.data ?? []);
  }, [sb]);
  useEffect(() => { load(); }, [load]);

  const name = (r: any) => r.render_jobs?.clip_candidates?.footage_items?.filming_sessions?.clients?.business_name ?? "Client";
  const unscheduled = approved.filter((a) => !posts.some((p) => p.job_id === a.job_id && p.status !== "cancelled"));

  async function schedule(e: React.FormEvent<HTMLFormElement>, a: any) {
    e.preventDefault(); const f = new FormData(e.currentTarget); const when = String(f.get("when"));
    if (!when) { setMsg("Pick a date and time."); return; }
    const { error } = await sb.from("scheduled_posts").insert({ job_id: a.job_id, platform: String(f.get("platform")), scheduled_for: new Date(when).toISOString() });
    if (!fail(error)) load();
  }
  async function runPublisher() {
    setRunning(true); const res = await fetch("/api/publish/run", { method: "POST" }); const j = await res.json().catch(() => ({})); setRunning(false);
    setMsg(!res.ok || j.error ? j.error ?? "Publisher failed." : j.checked ? `Checked ${j.checked} due post(s). See the statuses below.` : "Nothing due right now."); load();
  }
  async function setStatus(id: string, status: string) { const { error } = await sb.from("scheduled_posts").update({ status, error: null }).eq("id", id); if (!fail(error)) load(); }
  const input = "w-full rounded-lg bg-ink border border-line px-3 py-3"; const btn = "rounded-lg border border-line px-3 py-2 text-sm";
  const color: Record<string, string> = { publishing: "text-warn", scheduled: "text-warn", published: "text-ok", posted_manually: "text-ok", failed: "text-bad", cancelled: "text-mute" };

  return (
    <main className="max-w-3xl mx-auto p-4 pb-24 space-y-6">
      <header><h1 className="font-display text-3xl font-bold">Calendar</h1><p className="text-mute text-sm">Approved Reels and what&apos;s scheduled.</p></header>
      {msg && <p role="status" onClick={() => setMsg(null)} className="rounded-lg bg-panel border border-line px-3 py-2 text-sm">{msg}</p>}
      <div className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm space-y-2">
        <p><b>Instagram</b> posts go out automatically only if the client&apos;s account is connected (Clients page), Meta has approved your app, and the worker runs the publisher (or you tap the button below). <b>TikTok</b> isn&apos;t automated: post it yourself and tap “Mark as posted”. “Published” is shown only after Instagram confirms.</p>
        <button disabled={running} onClick={runPublisher} className="rounded-lg border border-line px-3 py-2 disabled:opacity-60">{running ? "Publishing…" : "Publish due Instagram posts now"}</button></div>

      {changes.length > 0 && <section className="space-y-2"><h2 className="font-semibold">Clients asked for changes</h2>{changes.map((c) => <div key={c.id} className="bg-panel border border-bad/40 rounded-xl p-4 text-sm"><p className="font-medium">{name(c)}</p><p className="mt-1">{c.client_comment}</p><p className="text-xs text-mute mt-2">Go to Footage, edit the clip again, then send a new approval request.</p></div>)}</section>}

      <section className="space-y-3"><h2 className="font-semibold">Approved, not yet scheduled</h2>
        {unscheduled.length === 0 && <p className="text-mute text-sm">Nothing waiting.</p>}
        {unscheduled.map((a) => (
          <form key={a.id} onSubmit={(e) => schedule(e, a)} className="bg-panel border border-line rounded-xl p-4 space-y-2">
            <p className="font-medium">{name(a)}</p><p className="text-sm text-mute line-clamp-2">{a.render_jobs?.reel_content?.caption}</p>
            <p className="text-xs text-mute">Client&apos;s planned date: {a.publish_date ?? "none"} · suggested time: {a.render_jobs?.reel_content?.suggested_post_time ?? "none"}</p>
            <div className="grid grid-cols-2 gap-2"><select name="platform" className={input}><option value="instagram">Instagram Reels</option><option value="tiktok">TikTok</option></select><input name="when" type="datetime-local" required className={input} /></div>
            <button className="w-full rounded-lg bg-flame text-black font-semibold py-3">Schedule</button>
          </form>))}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between"><h2 className="font-semibold">Schedule</h2><div className="flex gap-2"><button className={`${btn} ${view === "grid" ? "bg-flame text-black border-flame" : ""}`} onClick={() => setView("grid")}>Month</button><button className={`${btn} ${view === "list" ? "bg-flame text-black border-flame" : ""}`} onClick={() => setView("list")}>List</button></div></div>
        {view === "grid" && (() => {
          const y = cursor.getFullYear(), m = cursor.getMonth(); const lead = (new Date(y, m, 1).getDay() + 6) % 7; const days = new Date(y, m + 1, 0).getDate();
          const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
          const byDay: Record<string, any[]> = {}; posts.filter((p) => p.status !== "cancelled").forEach((p) => { (byDay[key(new Date(p.scheduled_for))] ??= []).push(p); });
          const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
          return (<div className="space-y-2">
            <div className="flex items-center justify-between"><button className={btn} onClick={() => setCursor(new Date(y, m - 1, 1))}>‹</button><p className="font-medium">{cursor.toLocaleDateString("en", { month: "long", year: "numeric" })}</p><button className={btn} onClick={() => setCursor(new Date(y, m + 1, 1))}>›</button></div>
            <div className="grid grid-cols-7 gap-1 text-center text-xs text-mute">{["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <div key={i}>{d}</div>)}</div>
            <div className="grid grid-cols-7 gap-1">{cells.map((d, i) => { if (!d) return <div key={i} />; const k = key(new Date(y, m, d)); const list = byDay[k] ?? []; return (
              <button key={i} onClick={() => setPickedDay(k === pickedDay ? null : k)} className={`aspect-square rounded-lg border text-sm flex flex-col items-center justify-center ${k === pickedDay ? "border-flame" : "border-line"}`}><span>{d}</span>{list.length > 0 && <span className="flex gap-0.5 mt-0.5">{list.slice(0, 3).map((p) => <i key={p.id} className={`size-1.5 rounded-full ${p.status === "failed" ? "bg-bad" : p.status === "scheduled" || p.status === "publishing" ? "bg-warn" : "bg-ok"}`} />)}</span>}</button>); })}</div>
            {pickedDay && <p className="text-xs text-mute">Showing {pickedDay}. Tap the day again to see everything.</p>}
          </div>);
        })()}
        {posts.length === 0 && <p className="text-mute text-sm">No scheduled posts.</p>}
        {posts.filter((p) => view === "list" || !pickedDay || new Date(p.scheduled_for).toLocaleDateString("sv") === pickedDay).map((p) => (
          <article key={p.id} className="bg-panel border border-line rounded-xl p-4 space-y-2">
            <div className="flex justify-between gap-2"><p className="font-medium">{name(p)} · {p.platform}</p><span className={color[p.status]}>{p.status.replace("_", " ")}</span></div>
            <p className="text-sm text-mute">{new Date(p.scheduled_for).toLocaleString()}</p>
            <p className="text-sm line-clamp-2">{p.render_jobs?.reel_content?.caption}</p>
            {p.error && <p className="text-sm text-bad">{p.error}</p>}
            <div className="flex gap-2">
              {p.status === "scheduled" && <><button className={btn} onClick={() => setStatus(p.id, "posted_manually")}>Mark as posted</button><button className={btn} onClick={() => setStatus(p.id, "cancelled")}>Cancel</button></>}
              {(p.status === "failed" || p.status === "cancelled" || (p.status === "publishing" && Date.now() - new Date(p.scheduled_for).getTime() > 20 * 60000)) && <button className={btn} onClick={() => setStatus(p.id, "scheduled")}>{p.status === "failed" ? "Retry" : "Reschedule"}</button>}
              {p.status === "publishing" && <span className="text-xs text-mute">If this stays stuck, check Instagram before retrying so it isn&apos;t posted twice.</span>}
              {p.status === "published" && p.platform_post_id && <span className="text-xs text-mute">Instagram media ID {p.platform_post_id}</span>}
            </div>
          </article>))}
      </section>
    </main>
  );
}
