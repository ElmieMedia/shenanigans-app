"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { startTus } from "@/lib/tusUpload";

type Client = { id: string; business_name: string };
type Session = { id: string; client_id: string; session_date: string; notes: string };
type Footage = { id: string; title: string; storage_path: string; size_bytes: number | null; status: string; status_detail: string | null; summary: string | null };
type Clip = { id: string; footage_id: string; start_seconds: number; end_seconds: number; label: string; hook_idea: string; reason: string; review_status: string };
type Job = { id: string; clip_id: string; status: string; output_path: string | null; error: string | null; log: string | null; created_at: string };
type Reel = { job_id: string; hook: string; payoff: string; caption: string; description: string; hashtags: string[]; cta: string; suggested_post_time: string | null; score: number; score_breakdown: Record<string, number>; score_notes: string; threshold: number; flagged: boolean; generated_at: string; edited_at: string | null };
type Up = { key: string; name: string; progress: number; state: "uploading" | "failed" | "done"; error?: string; file: File };

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export default function Footage() {
  const sb = useMemo(() => supabaseBrowser(), []);
  const [clients, setClients] = useState<Client[]>([]);
  const [clientId, setClientId] = useState("");
  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionId, setSessionId] = useState("");
  const [footage, setFootage] = useState<Footage[]>([]);
  const [clips, setClips] = useState<Clip[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [content, setContent] = useState<Record<string, Reel>>({});
  const [approvals, setApprovals] = useState<Record<string, any>>({});
  const [link, setLink] = useState<{ id: string; url: string } | null>(null);
  const [tracks, setTracks] = useState<any[]>([]);
  const [styles, setStyles] = useState<any[]>([]);
  const [prefs, setPrefs] = useState<any>({ pref_captions: true, pref_zoom: true, pref_watermark: true, pref_trim_pauses: false });
  const [combo, setCombo] = useState<string[]>([]);
  const [busyJob, setBusyJob] = useState<string | null>(null);
  const [reel, setReel] = useState<{ id: string; url: string } | null>(null);
  const [ups, setUps] = useState<Up[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [player, setPlayer] = useState<{ clipId: string; url: string; start: number } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const fail = (e: { message: string } | null) => { if (e) setMsg(e.message); return !!e; };

  useEffect(() => { sb.from("agency_settings").select("pref_captions,pref_zoom,pref_watermark,pref_trim_pauses").eq("id", 1).single().then(({ data }) => data && setPrefs(data)); }, [sb]);
  useEffect(() => { sb.from("music_tracks").select("id,name,kind").order("name").then(({ data }) => setTracks(data ?? [])); }, [sb]);
  useEffect(() => { setStyles([]); setCombo([]); if (clientId) sb.from("reference_collections").select("id,name,render_style").eq("client_id", clientId).not("render_style", "is", null).then(({ data }) => setStyles(data ?? [])); }, [clientId, sb]);
  useEffect(() => { sb.from("clients").select("id,business_name").order("business_name").then(({ data, error }) => { if (!fail(error)) setClients(data ?? []); }); }, [sb]);
  useEffect(() => {
    setSessions([]); setSessionId("");
    if (clientId) sb.from("filming_sessions").select("*").eq("client_id", clientId).order("session_date", { ascending: false }).then(({ data, error }) => { if (!fail(error)) { setSessions(data ?? []); setSessionId(data?.[0]?.id ?? ""); } });
  }, [clientId, sb]);

  const loadFootage = useCallback(async (sid: string) => {
    const { data: f, error } = await sb.from("footage_items").select("*").eq("session_id", sid).order("created_at");
    if (fail(error)) return; setFootage(f ?? []);
    const ids = (f ?? []).map((x) => x.id);
    if (!ids.length) { setClips([]); setJobs([]); return; }
    const { data: c } = await sb.from("clip_candidates").select("*").in("footage_id", ids).order("start_seconds");
    setClips(c ?? []);
    const cids = (c ?? []).map((x) => x.id);
    if (cids.length) { const { data: j } = await sb.from("render_jobs").select("*").in("clip_id", cids).order("created_at", { ascending: false }); const jl = j ?? []; setJobs(jl);
      if (jl.length) { const { data: rc } = await sb.from("reel_content").select("*").in("job_id", jl.map((x) => x.id)); setContent(Object.fromEntries((rc ?? []).map((r) => [r.job_id, r as Reel]))); }
      if (jl.length) { const { data: ap } = await sb.from("approval_requests").select("*").in("job_id", jl.map((x) => x.id)).order("created_at"); setApprovals(Object.fromEntries((ap ?? []).filter((a) => a.status !== "expired").map((a) => [a.job_id, a]))); }
    } else setJobs([]);
  }, [sb]);
  useEffect(() => { setFootage([]); setClips([]); setJobs([]); if (sessionId) loadFootage(sessionId); }, [sessionId, loadFootage]);
  useEffect(() => {
    if (!sessionId || !footage.some((x) => x.status === "queued" || x.status === "analyzing")) return;
    const t = setTimeout(() => loadFootage(sessionId), 8000);
    return () => clearTimeout(t);
  }, [footage, sessionId, loadFootage]);
  useEffect(() => {
    if (!sessionId || !jobs.some((j) => j.status === "queued" || j.status === "rendering")) return;
    const t = setTimeout(() => loadFootage(sessionId), 5000);
    return () => clearTimeout(t);
  }, [jobs, sessionId, loadFootage]);

  async function addSession(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    const { data, error } = await sb.from("filming_sessions").insert({ client_id: clientId, session_date: String(f.get("date")), notes: String(f.get("notes") ?? "") }).select().single();
    if (fail(error)) return; setSessions((s) => [data!, ...s]); setSessionId(data!.id);
  }

  async function begin(u: Up) {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { setMsg("You're signed out. Sign in again."); return; }
    const patch = (p: Partial<Up>) => setUps((l) => l.map((x) => (x.key === u.key ? { ...x, ...p } : x)));
    const objectName = `${clientId}/${sessionId}/${crypto.randomUUID()}-${u.file.name.replace(/[^\w.\-]/g, "_")}`;
    patch({ state: "uploading", error: undefined, progress: 0 });
    await startTus({
      bucket: "footage", objectName, file: u.file, accessToken: session.access_token,
      onProgress: (progress) => patch({ progress }),
      onError: (error) => patch({ state: "failed", error }),
      onSuccess: async () => {
        const { error } = await sb.from("footage_items").insert({ session_id: sessionId, title: u.file.name, storage_path: objectName, size_bytes: u.file.size, mime_type: u.file.type });
        if (error) { patch({ state: "failed", error: error.message }); return; }
        patch({ state: "done", progress: 100 }); loadFootage(sessionId);
      },
    });
  }
  function pick(files: FileList | null) {
    if (!files?.length || !sessionId) return;
    const list: Up[] = Array.from(files).filter((f) => f.type.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(f.name)).map((file) => ({ key: crypto.randomUUID(), name: file.name, progress: 0, state: "uploading", file }));
    if (!list.length) { setMsg("Pick video files (mp4, mov, webm)."); return; }
    setUps((u) => [...list, ...u]); list.forEach(begin);
  }

  async function analyze(f: Footage) {
    setFootage((l) => l.map((x) => (x.id === f.id ? { ...x, status: "analyzing", status_detail: null } : x)));
    const res = await fetch("/api/footage/analyze", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ footageId: f.id }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.error) setMsg(body.error ?? "Analysis request failed."); else if (body.status === "queued") setMsg("Large file: queued for the worker, which can handle recordings of an hour or more.");
    loadFootage(sessionId);
  }
  async function removeFootage(f: Footage) {
    if (!confirm("Remove this footage and its clips?")) return;
    await sb.storage.from("footage").remove([f.storage_path]);
    const { error } = await sb.from("footage_items").delete().eq("id", f.id);
    if (!fail(error)) loadFootage(sessionId);
  }
  async function review(c: Clip, review_status: string) {
    const { error } = await sb.from("clip_candidates").update({ review_status }).eq("id", c.id);
    if (!fail(error)) setClips((l) => l.map((x) => (x.id === c.id ? { ...x, review_status } : x)));
  }
  async function queueEdit(e: React.FormEvent<HTMLFormElement>, c: Clip) {
    e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
    const styleId = String(f.get("style") ?? ""); const style = styles.find((x) => x.id === styleId)?.render_style ?? null;
    const options: any = { hook_text: String(f.get("hook") ?? ""), captions: f.get("captions") === "on", zoom: f.get("zoom") === "on", watermark: f.get("mark") === "on", trim_pauses: f.get("trim") === "on", beat_sync: f.get("beat") === "on" };
    if (style) options.style = style; if (f.get("music")) options.music_id = String(f.get("music")); if (f.get("sfx")) options.sfx_id = String(f.get("sfx"));
    const { error } = await sb.from("render_jobs").insert({ clip_id: c.id, options });
    if (fail(error)) return; setMsg("Queued. The editing worker will pick it up shortly."); loadFootage(sessionId);
  }
  async function queueCombo() {
    const ids = combo.filter((id) => clips.some((c) => c.id === id && c.review_status === "approved")); if (ids.length < 2) { setMsg("Pick at least two approved clips."); return; }
    const first = clips.find((c) => c.id === ids[0])!;
    const { error } = await sb.from("render_jobs").insert({ clip_id: ids[0], options: { hook_text: first.hook_idea, captions: true, zoom: true, watermark: true, trim_pauses: false, extra_clip_ids: ids.slice(1), transition: (document.getElementById("transition") as HTMLSelectElement | null)?.value ?? "fade" } });
    if (fail(error)) return; setCombo([]); setMsg(`Queued one Reel from ${ids.length} clips.`); loadFootage(sessionId);
  }
  async function generate(j: Job) {
    setBusyJob(j.id);
    const res = await fetch("/api/reels/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jobId: j.id }) });
    const body = await res.json().catch(() => ({}));
    setBusyJob(null);
    if (!res.ok || body.error) setMsg(body.error ?? "Request failed."); else loadFootage(sessionId);
  }
  async function saveContent(e: React.FormEvent<HTMLFormElement>, jobId: string) {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    const tags = String(f.get("hashtags") ?? "").split(/[\s,]+/).map((t) => t.replace(/^#*/, "")).filter(Boolean).map((t) => "#" + t);
    const patch = { hook: String(f.get("hook")), caption: String(f.get("caption")), description: String(f.get("description")), cta: String(f.get("cta")), hashtags: tags, edited_at: new Date().toISOString() };
    const { error } = await sb.from("reel_content").update(patch).eq("job_id", jobId);
    if (!fail(error)) { setContent((c) => ({ ...c, [jobId]: { ...c[jobId], ...patch } })); setMsg("Saved."); }
  }
  async function sendApproval(e: React.FormEvent<HTMLFormElement>, j: Job, flagged: boolean) {
    e.preventDefault(); const date = String(new FormData(e.currentTarget).get("date") ?? "");
    if (flagged && !confirm("This Reel is below your minimum score. Send it to the client anyway?")) return;
    const res = await fetch("/api/approvals/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jobId: j.id, publishDate: date || null }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.error) { setMsg(body.error ?? "Request failed."); return; }
    setLink({ id: j.id, url: body.url }); loadFootage(sessionId);
  }
  async function watch(j: Job, download = false) {
    if (!j.output_path) return;
    const { data, error } = await sb.storage.from("renders").createSignedUrl(j.output_path, 900, download ? { download: `reel-${j.id.slice(0, 6)}.mp4` } : undefined);
    if (fail(error)) return;
    if (download) window.open(data!.signedUrl, "_blank"); else setReel({ id: j.id, url: data!.signedUrl });
  }
  async function play(c: Clip, f: Footage) {
    const { data, error } = await sb.storage.from("footage").createSignedUrl(f.storage_path, 900);
    if (!fail(error)) setPlayer({ clipId: c.id, url: data!.signedUrl, start: c.start_seconds });
  }

  const input = "w-full rounded-lg bg-ink border border-line px-3 py-3";
  const btn = "rounded-lg border border-line px-3 py-2 text-sm";
  const approved = clips.filter((c) => c.review_status === "approved").length;

  return (
    <main className="max-w-3xl mx-auto p-4 pb-24 space-y-6">
      <header className="flex items-end justify-between">
        <div><h1 className="font-display text-3xl font-bold">Footage</h1><p className="text-mute text-sm">Upload a shoot, let the AI find the best moments, approve what to edit.</p></div>
        <div className="flex gap-2"><Link href="/references" className={btn}>References</Link><Link href="/settings" className={btn}>Settings</Link></div>
      </header>
      {msg && <p role="status" onClick={() => setMsg(null)} className="rounded-lg bg-panel border border-line px-3 py-2 text-sm">{msg}</p>}

      <section className="bg-panel border border-line rounded-xl p-4 space-y-3">
        <select className={input} value={clientId} onChange={(e) => setClientId(e.target.value)}>
          <option value="">{clients.length ? "Choose a client" : "No clients yet. Add one in References"}</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.business_name}</option>)}
        </select>
        {clientId && (<>
          <select className={input} value={sessionId} onChange={(e) => setSessionId(e.target.value)}>
            <option value="">{sessions.length ? "Choose a filming session" : "No sessions yet. Create one below"}</option>
            {sessions.map((s) => <option key={s.id} value={s.id}>{s.session_date}{s.notes ? ` · ${s.notes.slice(0, 30)}` : ""}</option>)}
          </select>
          <form onSubmit={addSession} className="grid grid-cols-2 gap-2">
            <input name="date" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} className={input} />
            <input name="notes" className={input} placeholder="Notes (optional)" />
            <button className="col-span-2 rounded-lg bg-flame text-black font-semibold py-3">New filming session</button>
          </form>
        </>)}
      </section>

      {sessionId && (<>
        <section className="bg-panel border border-line rounded-xl p-4 space-y-3">
          <input ref={picker} type="file" accept="video/*" multiple hidden onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
          <button onClick={() => picker.current?.click()} className="w-full rounded-lg bg-flame text-black font-semibold py-4">Upload footage</button>
          <p className="text-xs text-mute">Uploads resume automatically if your connection drops. Files over 200 MB are analysed by the editing worker, so full-length recordings work.</p>
          {ups.map((u) => (
            <div key={u.key} className="rounded-lg border border-line p-3 text-sm space-y-1">
              <div className="flex justify-between gap-2"><span className="truncate">{u.name}</span><span className={u.state === "failed" ? "text-bad" : u.state === "done" ? "text-ok" : "text-warn"}>{u.state === "uploading" ? `${u.progress}%` : u.state}</span></div>
              <div className="h-1.5 rounded bg-ink overflow-hidden"><div className="h-full bg-flame transition-all" style={{ width: `${u.progress}%` }} /></div>
              {u.state === "failed" && <div className="flex items-center gap-3"><span className="text-bad">{u.error}</span><button className={btn} onClick={() => begin(u)}>Retry</button></div>}
            </div>
          ))}
        </section>

        {combo.length >= 2 && <div className="space-y-2"><select id="transition" className={input} defaultValue="fade">{["fade", "fadeblack", "dissolve", "slideleft", "slideright", "wipeleft", "circleopen", "pixelize", "radial", "smoothleft"].map((t) => <option key={t} value={t}>Transition: {t}</option>)}</select><button onClick={queueCombo} className="w-full rounded-lg bg-flame text-black font-semibold py-3">Combine {combo.length} clips into one Reel</button></div>}
        <p className="text-sm text-mute">{approved} clip{approved === 1 ? "" : "s"} approved for editing.</p>
        {footage.length === 0 && <p className="text-mute text-sm">No footage in this session yet.</p>}
        {footage.map((f) => (
          <article key={f.id} className="bg-panel border border-line rounded-xl p-4 space-y-3">
            <div className="flex justify-between gap-3">
              <div className="min-w-0"><p className="font-medium truncate">{f.title}</p><p className="text-xs text-mute">{f.size_bytes ? `${(f.size_bytes / 1048576).toFixed(1)} MB` : ""}</p></div>
              <span className={`text-sm shrink-0 ${f.status === "analyzed" ? "text-ok" : f.status === "failed" ? "text-bad" : f.status === "analyzing" ? "text-warn" : "text-mute"}`}>{f.status}</span>
            </div>
            {f.status_detail && <p className="text-sm text-mute">{f.status_detail}</p>}
            {f.summary && <p className="text-sm">{f.summary}</p>}
            <div className="flex gap-2"><button className={btn} disabled={f.status === "analyzing"} onClick={() => analyze(f)}>{f.status === "analyzed" ? "Re-analyze" : "Find best moments"}</button><button className={`${btn} text-bad`} onClick={() => removeFootage(f)}>Remove</button></div>
            {clips.filter((c) => c.footage_id === f.id).map((c) => (
              <div key={c.id} className="rounded-lg border border-line p-3 space-y-2">
                <div className="flex justify-between gap-2"><p className="font-medium">{c.label || "Clip"} <span className="text-mute font-normal">{fmt(c.start_seconds)}–{fmt(c.end_seconds)}</span></p>
                  <span className={`text-xs ${c.review_status === "approved" ? "text-ok" : c.review_status === "rejected" ? "text-bad" : "text-mute"}`}>{c.review_status}</span></div>
                {c.hook_idea && <p className="text-sm"><span className="text-mute">Hook idea: </span>{c.hook_idea}</p>}
                {c.reason && <p className="text-sm text-mute">{c.reason}</p>}
                {player?.clipId === c.id && <video key={player.url} src={`${player.url}#t=${player.start},${c.end_seconds}`} controls autoPlay playsInline className="w-full max-h-96 rounded-lg bg-black" />}
                <div className="flex flex-wrap gap-2"><button className={btn} onClick={() => play(c, f)}>Play clip</button><button className={`${btn} text-ok`} onClick={() => review(c, "approved")}>Approve</button><button className={`${btn} text-bad`} onClick={() => review(c, "rejected")}>Reject</button></div>
                {c.review_status === "approved" && (
                  <div className="border-t border-line pt-3 space-y-3">
                    <form key={c.id + jobs.length + (prefs.pref_captions ? "a" : "b")} onSubmit={(e) => queueEdit(e, c)} className="space-y-2">
                      <input name="hook" className={input} defaultValue={c.hook_idea} placeholder="Hook text shown in the first seconds (optional)" />
                      <div className="flex flex-wrap gap-4 text-sm">
                        <label className="flex items-center gap-2"><input type="checkbox" name="captions" defaultChecked={prefs.pref_captions} className="size-5 accent-[#ff5a36]" />Captions</label>
                        <label className="flex items-center gap-2"><input type="checkbox" name="zoom" defaultChecked={prefs.pref_zoom} className="size-5 accent-[#ff5a36]" />Slow zoom</label>
                        <label className="flex items-center gap-2"><input type="checkbox" name="mark" defaultChecked={prefs.pref_watermark} className="size-5 accent-[#ff5a36]" />Business name</label>
                        <label className="flex items-center gap-2"><input type="checkbox" name="trim" defaultChecked={prefs.pref_trim_pauses} className="size-5 accent-[#ff5a36]" />Trim long pauses</label>
                        <label className="flex items-center gap-2"><input type="checkbox" name="beat" className="size-5 accent-[#ff5a36]" />Pulse to music beat</label>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-mute">
                        <label>Style<select name="style" className={input}><option value="">Default</option>{styles.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
                        <label>Music<select name="music" className={input}><option value="">None</option>{tracks.filter((t) => t.kind === "music").map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
                        <label>Sound effect<select name="sfx" className={input}><option value="">None</option>{tracks.filter((t) => t.kind === "sfx").map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
                      </div>
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-5 accent-[#ff5a36]" checked={combo.includes(c.id)} onChange={(e) => setCombo((l) => e.target.checked ? [...l, c.id] : l.filter((x) => x !== c.id))} />Include in a combined Reel</label>
                      <button className="w-full rounded-lg bg-flame text-black font-semibold py-3">Edit into Reel</button>
                    </form>
                    {jobs.filter((j) => j.clip_id === c.id).map((j) => (
                      <div key={j.id} className="rounded-lg bg-ink border border-line p-3 text-sm space-y-2">
                        <div className="flex justify-between"><span className="text-mute">{new Date(j.created_at).toLocaleString()}</span><span className={j.status === "done" ? "text-ok" : j.status === "failed" ? "text-bad" : "text-warn"}>{j.status}</span></div>
                        {j.status === "queued" && <p className="text-mute">Waiting for the editing worker. If this never moves, the worker isn&apos;t running (see DEPLOY.md part 6).</p>}
                        {j.error && <p className="text-bad">{j.error}</p>}
                        {j.log && <p className="text-mute whitespace-pre-line">{j.log}</p>}
                        {reel?.id === j.id && <video key={reel.url} src={reel.url} controls autoPlay playsInline className="w-full max-h-[28rem] rounded-lg bg-black" />}
                        {j.status === "done" && <div className="flex gap-2"><button className={btn} onClick={() => watch(j)}>Watch</button><button className={btn} onClick={() => watch(j, true)}>Download</button></div>}
                        {j.status === "done" && !content[j.id] && <button className={`${btn} w-full`} disabled={busyJob === j.id} onClick={() => generate(j)}>{busyJob === j.id ? "Writing and scoring… this can take a minute" : "Write caption and score"}</button>}
                        {content[j.id] && (() => { const r = content[j.id]; return (
                          <div className="space-y-3 border-t border-line pt-3">
                            <div className={`rounded-lg p-3 ${r.flagged ? "bg-bad/10 border border-bad/40" : "bg-ok/10 border border-ok/40"}`}>
                              <p className="font-semibold">{r.score}/100 <span className="font-normal text-mute">(minimum {r.threshold})</span></p>
                              <p className={r.flagged ? "text-bad" : "text-ok"}>{r.flagged ? "Below your minimum. Improve it before it goes to the client." : "Meets your minimum. Ready for your review."}</p>
                              <dl className="mt-2 grid grid-cols-2 gap-x-3 text-xs text-mute">{Object.entries(r.score_breakdown).map(([k, n]) => <div key={k} className="flex justify-between"><dt>{k.replace(/_/g, " ")}</dt><dd className="text-white">{n}</dd></div>)}</dl>
                              {r.score_notes && <p className="mt-2 text-sm whitespace-pre-line">{r.score_notes}</p>}
                              <p className="mt-2 text-xs text-mute">AI-estimated by watching the video. It is a critique, not a prediction of views.</p>
                            </div>
                            <form key={r.generated_at + (r.edited_at ?? "")} onSubmit={(e) => saveContent(e, j.id)} className="space-y-2">
                              <label className="block text-xs text-mute">Hook<input name="hook" defaultValue={r.hook} className={input} /></label>
                              <label className="block text-xs text-mute">Caption<textarea name="caption" rows={4} defaultValue={r.caption} className={input} /></label>
                              <label className="block text-xs text-mute">Description<textarea name="description" rows={3} defaultValue={r.description} className={input} /></label>
                              <label className="block text-xs text-mute">Call to action<input name="cta" defaultValue={r.cta} className={input} /></label>
                              <label className="block text-xs text-mute">Hashtags<textarea name="hashtags" rows={2} defaultValue={r.hashtags.join(" ")} className={input} /></label>
                              <p className="text-xs text-mute">Suggested posting time: {r.suggested_post_time ?? "not set"} (from your Settings schedule). Replace any [placeholders] before use.</p>
                              <div className="flex gap-2"><button className={btn}>Save edits</button><button type="button" className={btn} disabled={busyJob === j.id} onClick={() => generate(j)}>{busyJob === j.id ? "Working…" : "Rewrite and re-score"}</button></div>
                            </form>
                            <div className="border-t border-line pt-3 space-y-2">
                              <p className="text-sm font-medium">Client approval</p>
                              {approvals[j.id] && <p className="text-sm">Status: <span className={approvals[j.id].status === "approved" ? "text-ok" : approvals[j.id].status === "pending" ? "text-warn" : "text-bad"}>{approvals[j.id].status.replace("_", " ")}</span>{approvals[j.id].client_comment ? ` · “${approvals[j.id].client_comment}”` : ""}</p>}
                              {(!approvals[j.id] || approvals[j.id].status !== "approved") && (
                                <form onSubmit={(e) => sendApproval(e, j, r.flagged)} className="flex gap-2"><input type="date" name="date" className={input} defaultValue={new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10)} /><button className={btn}>{approvals[j.id] ? "New link" : "Get approval link"}</button></form>)}
                              {link?.id === j.id && (<div className="space-y-2"><input readOnly className={input} value={link.url} onFocus={(e) => e.target.select()} />
                                <div className="flex gap-2"><button className={btn} onClick={() => navigator.clipboard.writeText(link.url)}>Copy link</button><a className={btn} target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent("Hi! Here's your Reel to approve before we post it: " + link.url)}`}>Share on WhatsApp</a></div>
                                <p className="text-xs text-mute">This link is shown once and expires in 14 days. It only opens this one Reel. WhatsApp sharing is manual; automatic WhatsApp messages aren&apos;t connected.</p></div>)}
                              {approvals[j.id]?.status === "approved" && <p className="text-xs text-mute">Approved. Schedule it on the Calendar page.</p>}
                            </div>
                          </div>); })()}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </article>
        ))}
      </>)}
    </main>
  );
}
