"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { scoreLead, DEFAULT_FILTERS, type LeadFilters } from "@/lib/leadScore";

type Lead = any;
const STATUSES = ["new", "contacted", "replied", "interested", "paid", "lost"];
const KINDS: [string, string][] = [["whatsapp", "WhatsApp"], ["instagram_dm", "Instagram DM"], ["email", "Email"], ["call_script", "Call script"], ["followup", "Follow-up"]];
const TIER: Record<string, string> = { HOT: "text-bad", WARM: "text-warn", SKIP: "text-mute" };
const NA = <span className="text-mute italic">not provided</span>;

export default function Leads() {
  const sb = useMemo(() => supabaseBrowser(), []);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [filter, setFilter] = useState("all");
  const [open, setOpen] = useState<string | null>(null);
  const [followups, setFollowups] = useState<any[]>([]);
  const [notes, setNotes] = useState<any[]>([]);
  const [draft, setDraft] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [filters, setFilters] = useState<LeadFilters>(DEFAULT_FILTERS);
  const [found, setFound] = useState<any[]>([]);
  const [onlyGood, setOnlyGood] = useState(false);
  const [onlyNoSite, setOnlyNoSite] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const fail = (e: { message: string } | null) => { if (e) setMsg(e.message); return !!e; };

  const load = useCallback(async () => {
    const { data, error } = await sb.from("leads").select("*").order("score", { ascending: false, nullsFirst: false });
    if (!fail(error)) setLeads(data ?? []);
    const { data: f } = await sb.from("lead_followups").select("*").eq("done", false).order("due_date");
    setFollowups(f ?? []);
  }, [sb]);
  useEffect(() => { load(); sb.from("agency_settings").select("lead_min_followers,lead_max_followers,lead_min_rating,lead_inactive_days").eq("id", 1).single().then(({ data }) => data && setFilters({ minFollowers: data.lead_min_followers, maxFollowers: data.lead_max_followers, minRating: Number(data.lead_min_rating), inactiveDays: data.lead_inactive_days })); }, [load, sb]);
  useEffect(() => { if (open) sb.from("lead_notes").select("*").eq("lead_id", open).order("created_at", { ascending: false }).then(({ data }) => setNotes(data ?? [])); }, [open, sb]);

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
    const g = (k: string) => String(f.get(k) ?? "").trim() || null;
    const num = (k: string) => (g(k) == null ? null : Number(g(k)));
    const row: any = { business_name: g("business_name"), category: g("category"), city: g("city"), country: g("country"), phone: g("phone"), whatsapp: g("whatsapp"), email: g("email"), website: g("website"), website_status: g("website_status") ?? "unknown", instagram: g("instagram"), tiktok: g("tiktok"), rating: num("rating"), followers: num("followers"), last_post_date: g("last_post_date"), folder: g("folder") ?? "" };
    const sc = scoreLead(row, filters); row.score = sc.score; row.tier = sc.tier; row.signals_known = sc.known;
    const { error } = await sb.from("leads").insert(row);
    if (!fail(error)) { form.reset(); load(); }
  }
  async function setStatus(l: Lead, status: string) {
    const patch: any = { status }; if (status === "contacted" && !l.contacted_at) patch.contacted_at = new Date().toISOString();
    const { error } = await sb.from("leads").update(patch).eq("id", l.id); if (fail(error)) return;
    if (status === "contacted") {
      const { count } = await sb.from("lead_followups").select("*", { count: "exact", head: true }).eq("lead_id", l.id);
      if (!count) {
        const due = (d: number) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
        await sb.from("lead_followups").insert([[1, "Day 1"], [3, "Day 3"], [7, "Day 7"], [30, "Day 30"]].map(([d, label]) => ({ lead_id: l.id, label, due_date: due(d as number) })));
      }
    }
    load();
  }
  async function done(id: string) { await sb.from("lead_followups").update({ done: true }).eq("id", id); load(); }
  async function addNote(e: React.FormEvent<HTMLFormElement>, id: string) {
    e.preventDefault(); const form = e.currentTarget; const note = String(new FormData(form).get("note") ?? "").trim(); if (!note) return;
    const { error } = await sb.from("lead_notes").insert({ lead_id: id, note }); if (!fail(error)) { form.reset(); setOpen(null); setTimeout(() => setOpen(id), 0); }
  }
  async function generate(l: Lead, kind: string) {
    setBusy(true); const res = await fetch("/api/sales/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ leadId: l.id, kind }) });
    const j = await res.json().catch(() => ({})); setBusy(false);
    if (!res.ok || j.error) setMsg(j.error ?? "Request failed."); else setDraft({ id: l.id, text: j.text });
  }
  async function search(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = new FormData(e.currentTarget); setBusy(true); setFound([]);
    const res = await fetch("/api/leads/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ category: f.get("category"), city: f.get("city"), country: f.get("country") }) });
    const j = await res.json().catch(() => ({})); setBusy(false);
    if (!res.ok || j.error) setMsg(j.error ?? "Search failed."); else { setFound(j.places); if (!j.places.length) setMsg("No results."); }
  }
  async function saveFound(p: any, f: FormData) {
    const row: any = { business_name: p.name, category: String(f.get("category") || "") || null, city: String(f.get("city") || "") || null, country: String(f.get("country") || "") || null, phone: p.phone, website: p.website, website_status: p.website ? "unknown" : "none", rating: p.rating, source: "google_maps", google_place_id: p.place_id, maps_url: p.maps_url };
    const sc = scoreLead(row, filters); row.score = sc.score; row.tier = sc.tier; row.signals_known = sc.known;
    const { error } = await sb.from("leads").insert(row);
    if (error) setMsg(error.code === "23505" ? "Already saved." : error.message); else { setFound((l) => l.filter((x) => x.place_id !== p.place_id)); load(); }
  }
  async function remove(id: string) { if (confirm("Delete this lead?")) { await sb.from("leads").delete().eq("id", id); load(); } }

  const today = new Date().toISOString().slice(0, 10);
  const shown = leads.filter((l) => filter === "all" || l.status === filter);
  const input = "w-full rounded-lg bg-ink border border-line px-3 py-3";
  const btn = "rounded-lg border border-line px-3 py-2 text-sm";

  return (
    <main className="max-w-3xl mx-auto p-4 pb-24 space-y-6">
      <header><h1 className="font-display text-3xl font-bold">Leads</h1><p className="text-mute text-sm">Add leads you find, score them, and work them through the pipeline.</p></header>
      {msg && <p role="status" onClick={() => setMsg(null)} className="rounded-lg bg-panel border border-line px-3 py-2 text-sm">{msg}</p>}
      <p className="text-xs text-mute rounded-lg border border-line p-3">Google Maps search works once you add a Google key. Instagram and TikTok don&apos;t offer a permitted search for this, so add those details yourself. Scores only use what you enter; anything blank is left out, never guessed.</p>

      {followups.length > 0 && (
        <section className="bg-panel border border-line rounded-xl p-4 space-y-2"><h2 className="font-semibold">Follow-ups</h2>
          {followups.map((f) => { const l = leads.find((x) => x.id === f.lead_id); return (
            <div key={f.id} className="flex items-center justify-between gap-2 text-sm"><span><span className={f.due_date <= today ? "text-warn" : "text-mute"}>{f.due_date}</span> · {f.label} · {l?.business_name}</span><button className={btn} onClick={() => done(f.id)}>Done</button></div>); })}
        </section>)}

      <details className="bg-panel border border-line rounded-xl p-4">
        <summary className="font-semibold cursor-pointer">Search Google Maps</summary>
        <form onSubmit={search} className="mt-3 grid grid-cols-2 gap-2" id="gsearch">
          <input name="category" required placeholder="Category, e.g. barbershop" className={input} /><input name="city" required placeholder="City" className={input} />
          <input name="country" placeholder="Country" className={`${input} col-span-2`} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-5 accent-[#ff5a36]" checked={onlyGood} onChange={(e) => setOnlyGood(e.target.checked)} />Rating {filters.minRating}+ only</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-5 accent-[#ff5a36]" checked={onlyNoSite} onChange={(e) => setOnlyNoSite(e.target.checked)} />No website listed</label>
          <button disabled={busy} className="col-span-2 rounded-lg bg-flame text-black font-semibold py-3 disabled:opacity-60">{busy ? "Searching…" : "Search"}</button>
        </form>
        <div className="mt-3 space-y-2">
          {found.filter((p) => (!onlyGood || (p.rating ?? 0) >= filters.minRating) && (!onlyNoSite || !p.website)).map((p) => (
            <div key={p.place_id} className="rounded-lg border border-line p-3 text-sm space-y-1">
              <p className="font-medium">{p.name}</p><p className="text-xs text-mute">{p.address ?? "No address"}</p>
              <p className="text-xs">Rating: {p.rating != null ? `${p.rating} (${p.rating_count ?? "?"} reviews)` : NA} · Phone: {p.phone ?? NA} · Website on Google: {p.website ?? "none listed"}</p>
              <button className={btn} onClick={() => { const f = new FormData(document.getElementById("gsearch") as HTMLFormElement); saveFound(p, f); }}>Save as lead</button>
            </div>))}
        </div>
        <p className="text-xs text-mute mt-2">Results come straight from Google. Followers and last-post date aren&apos;t available from Google, so those signals stay unknown until you add them. “No website listed” means Google has none on file, which may be out of date. Google bills for searches.</p>
      </details>

      <details className="bg-panel border border-line rounded-xl p-4">
        <summary className="font-semibold cursor-pointer">Add a lead</summary>
        <form onSubmit={add} className="mt-3 grid grid-cols-2 gap-2">
          <input name="business_name" required placeholder="Business name" className={`${input} col-span-2`} />
          <input name="category" placeholder="Category" className={input} /><input name="folder" placeholder="Folder" className={input} />
          <input name="city" placeholder="City" className={input} /><input name="country" placeholder="Country" className={input} />
          <input name="phone" placeholder="Phone" className={input} /><input name="whatsapp" placeholder="WhatsApp" className={input} />
          <input name="email" type="email" placeholder="Email" className={input} /><input name="website" placeholder="Website" className={input} />
          <select name="website_status" className={`${input} col-span-2`}><option value="unknown">Website quality: unknown</option><option value="none">No website</option><option value="poor">Poor website</option><option value="ok">Good website</option></select>
          <input name="instagram" placeholder="Instagram link" className={input} /><input name="tiktok" placeholder="TikTok link" className={input} />
          <input name="rating" type="number" step="0.1" min="0" max="5" placeholder="Google rating" className={input} /><input name="followers" type="number" min="0" placeholder="Followers" className={input} />
          <label className="col-span-2 text-xs text-mute">Date of last post<input name="last_post_date" type="date" className={input} /></label>
          <button className="col-span-2 rounded-lg bg-flame text-black font-semibold py-3">Save lead</button>
        </form>
      </details>

      <div className="flex gap-2 overflow-x-auto">{["all", ...STATUSES].map((s) => <button key={s} onClick={() => setFilter(s)} className={`${btn} shrink-0 ${filter === s ? "bg-flame text-black border-flame" : ""}`}>{s}</button>)}</div>

      {shown.length === 0 && <p className="text-mute text-sm">No leads here yet.</p>}
      {shown.map((l) => (
        <article key={l.id} className="bg-panel border border-line rounded-xl p-4 space-y-2">
          <div className="flex justify-between gap-3" onClick={() => setOpen(open === l.id ? null : l.id)}>
            <div className="min-w-0"><p className="font-medium">{l.business_name}</p><p className="text-xs text-mute">{[l.category, l.city, l.country].filter(Boolean).join(" · ") || "No details"}{l.folder ? ` · folder: ${l.folder}` : ""}</p></div>
            <div className="text-right shrink-0">{l.tier ? <p className={`font-semibold ${TIER[l.tier]}`}>{l.tier} {l.score}</p> : <p className="text-mute text-sm">Not scored</p>}<p className="text-xs text-mute">{l.signals_known} of 4 signals known</p></div>
          </div>
          {open === l.id && (
            <div className="space-y-3 pt-2 border-t border-line text-sm">
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
                <dt className="text-mute">Phone</dt><dd>{l.phone ?? NA}</dd><dt className="text-mute">WhatsApp</dt><dd>{l.whatsapp ?? NA}</dd><dt className="text-mute">Email</dt><dd className="break-all">{l.email ?? NA}</dd>
                <dt className="text-mute">Website</dt><dd className="break-all">{l.website ?? NA} ({l.website_status})</dd><dt className="text-mute">Instagram</dt><dd className="break-all">{l.instagram ?? NA}</dd><dt className="text-mute">TikTok</dt><dd className="break-all">{l.tiktok ?? NA}</dd>
                <dt className="text-mute">Followers</dt><dd>{l.followers ?? NA}</dd><dt className="text-mute">Rating</dt><dd>{l.rating ?? NA}</dd><dt className="text-mute">Last post</dt><dd>{l.last_post_date ?? NA}</dd>
              </dl>
              <select className={input} value={l.status} onChange={(e) => setStatus(l, e.target.value)}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
              <p className="text-xs text-mute">Moving to “contacted” creates Day 1, 3, 7 and 30 follow-ups.</p>
              <div className="flex flex-wrap gap-2">{KINDS.map(([k, label]) => <button key={k} disabled={busy} className={btn} onClick={() => generate(l, k)}>{label}</button>)}</div>
              {draft && draft.id === l.id && (<div className="space-y-2"><textarea className={input} rows={8} value={draft.text} onChange={(e) => setDraft({ id: l.id, text: e.target.value })} />
                <div className="flex gap-2"><button className={btn} onClick={() => navigator.clipboard.writeText(draft.text)}>Copy</button>{l.whatsapp && <a className={btn} target="_blank" rel="noreferrer" href={`https://wa.me/${l.whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(draft.text)}`}>Open in WhatsApp</a>}</div></div>)}
              <form onSubmit={(e) => addNote(e, l.id)} className="flex gap-2"><input name="note" className={input} placeholder="Record a conversation…" /><button className={btn}>Add</button></form>
              {notes.map((n) => <p key={n.id} className="text-xs"><span className="text-mute">{new Date(n.created_at).toLocaleString()}</span> · {n.note}</p>)}
              <button className={`${btn} text-bad`} onClick={() => remove(l.id)}>Delete lead</button>
            </div>)}
        </article>
      ))}
    </main>
  );
}
