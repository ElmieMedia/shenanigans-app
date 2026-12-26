"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";

export default function Websites() {
  const sb = useMemo(() => supabaseBrowser(), []);
  const [clients, setClients] = useState<any[]>([]);
  const [id, setId] = useState("");
  const [site, setSite] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [bookings, setBookings] = useState<any[]>([]);
  const [audit, setAudit] = useState<any>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const fail = (e: { message: string } | null) => { if (e) setMsg(e.message); return !!e; };

  useEffect(() => { sb.from("clients").select("id,business_name").order("business_name").then(({ data, error }) => { if (!fail(error)) setClients(data ?? []); }); }, [sb]);
  const load = useCallback(async (cid: string) => { const { data, error } = await sb.from("websites").select("*").eq("client_id", cid).maybeSingle(); if (error) setMsg(`${error.message}. Did you run supabase/setup-all.sql?`); setSite(data); }, [sb]);
  useEffect(() => { setSite(null); setBookings([]); if (id) load(id); }, [id, load]);
  useEffect(() => { if (site?.id) sb.from("bookings").select("*").eq("website_id", site.id).order("created_at", { ascending: false }).then(({ data }) => setBookings(data ?? [])); }, [site?.id, sb]);
  async function setBooking(b: any, status: string) { const { error } = await sb.from("bookings").update({ status }).eq("id", b.id); if (!fail(error)) setBookings((l) => l.map((x) => (x.id === b.id ? { ...x, status } : x))); }

  async function generate(e: React.FormEvent<HTMLFormElement>, rebuild: boolean) {
    e.preventDefault(); const f = new FormData(e.currentTarget); setBusy(true); setMsg(null);
    const body: any = { clientId: id, description: String(f.get("description") ?? ""), reelLinks: String(f.get("reels") ?? "").split("\n").map((s) => s.trim()).filter(Boolean) };
    if (rebuild) { body.headline = String(f.get("headline") ?? ""); body.tagline = String(f.get("tagline") ?? ""); body.about = String(f.get("about") ?? ""); }
    const res = await fetch("/api/sites/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({})); setBusy(false);
    if (!res.ok || j.error) setMsg(j.error ?? "Request failed."); else { setMsg("Page built."); load(id); }
  }
  async function rewrite(form: HTMLFormElement) {
    const f = new FormData(form); setBusy(true); setMsg(null);
    const res = await fetch("/api/sites/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ clientId: id, description: String(f.get("description") ?? ""), reelLinks: String(f.get("reels") ?? "").split("\n").map((x) => x.trim()).filter(Boolean) }) });
    const j = await res.json().catch(() => ({})); setBusy(false);
    if (!res.ok || j.error) setMsg(j.error ?? "Request failed."); else { setMsg("Copy rewritten."); load(id); }
  }
  function shrink(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const img = new Image(); const url = URL.createObjectURL(file);
      img.onload = () => { const r = Math.min(1, 900 / Math.max(img.width, img.height)); const c = document.createElement("canvas"); c.width = Math.round(img.width * r); c.height = Math.round(img.height * r); c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); resolve(c.toDataURL("image/jpeg", 0.78)); };
      img.onerror = () => reject(new Error("Couldn't read that image.")); img.src = url;
    });
  }
  async function addPhotos(files: FileList | null) {
    if (!files?.length || !site) return; const room = 6 - (site.photos?.length ?? 0);
    if (room <= 0) { setMsg("Up to 6 photos."); return; }
    try { const added = await Promise.all(Array.from(files).slice(0, room).map(shrink)); const photos = [...(site.photos ?? []), ...added];
      const { error } = await sb.from("websites").update({ photos }).eq("id", site.id); if (!fail(error)) { setMsg("Photos saved. Tap Rebuild to show them."); load(id); } } catch (e) { setMsg((e as Error).message); }
  }
  async function removePhoto(i: number) { const photos = site.photos.filter((_: string, k: number) => k !== i); const { error } = await sb.from("websites").update({ photos }).eq("id", site.id); if (!fail(error)) load(id); }
  async function togglePublish() { const { error } = await sb.from("websites").update({ published: !site.published }).eq("id", site.id); if (!fail(error)) load(id); }
  function download() { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([site.html], { type: "text/html" })); a.download = `${site.slug}.html`; a.click(); }
  async function runAudit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setAudit(null);
    const res = await fetch("/api/audit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: new FormData(e.currentTarget).get("url") }) });
    const j = await res.json().catch(() => ({})); setBusy(false); if (j.error) setMsg(j.error); else setAudit(j);
  }
  const input = "w-full rounded-lg bg-ink border border-line px-3 py-3"; const btn = "rounded-lg border border-line px-3 py-2 text-sm";
  const url = site ? `${location.origin}/s/${site.slug}` : "";

  return (
    <main className="max-w-3xl mx-auto p-4 pb-24 space-y-6">
      <header><h1 className="font-display text-3xl font-bold">Websites</h1><p className="text-mute text-sm">Build a mobile-friendly site from a client&apos;s onboarding details, or audit an existing one.</p></header>
      {msg && <p role="status" onClick={() => setMsg(null)} className="rounded-lg bg-panel border border-line px-3 py-2 text-sm">{msg}</p>}

      <section className="bg-panel border border-line rounded-xl p-4 space-y-3"><h2 className="font-semibold">Build a site</h2>
        <select className={input} value={id} onChange={(e) => setId(e.target.value)}><option value="">Choose a client</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.business_name}</option>)}</select>
        {id && (
          <form ref={formRef} key={site?.updated_at ?? "new"} onSubmit={(e) => generate(e, !!site)} className="space-y-2">
            <textarea name="description" rows={3} defaultValue={site?.description ?? ""} placeholder="Describe the business in your own words (what they do, what makes them special)" className={input} />
            <textarea name="reels" rows={2} defaultValue={(site?.reel_links ?? []).join("\n")} placeholder="Links to posted Reels, one per line (optional)" className={input} />
            {site && <><input name="headline" defaultValue={site.headline} placeholder="Headline" className={input} /><input name="tagline" defaultValue={site.tagline} placeholder="Tagline" className={input} /><textarea name="about" rows={3} defaultValue={site.about} placeholder="About" className={input} /></>}
            <button disabled={busy} className="w-full rounded-lg bg-flame text-black font-semibold py-3 disabled:opacity-60">{busy ? "Working…" : site ? "Rebuild with my edits" : "Generate website"}</button>
            {site && <button type="button" disabled={busy} className={`${btn} w-full`} onClick={() => formRef.current && rewrite(formRef.current)}>Rewrite the copy with AI</button>}
          </form>)}
        <p className="text-xs text-mute">Uses only what the client entered in onboarding (services, prices, hours, address, WhatsApp, brand colour, logo). Anything missing shows as a dashed placeholder, nothing is invented. Photos and real reviews must be added later. Visitors can send a booking request (name, phone, service, preferred time) and a WhatsApp button. Requests show below. It isn&apos;t a live calendar, so you confirm times yourself.</p>
      </section>

      {site && (<section className="bg-panel border border-line rounded-xl p-4 space-y-3"><h2 className="font-semibold">Photos ({site.photos?.length ?? 0}/6)</h2>
        <input type="file" accept="image/*" multiple className={input} onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
        <div className="grid grid-cols-3 gap-2">{(site.photos ?? []).map((p: string, i: number) => <div key={i} className="relative"><img src={p} alt="" className="aspect-square object-cover rounded-lg" /><button onClick={() => removePhoto(i)} className="absolute top-1 right-1 bg-black/70 rounded px-2 text-xs">×</button></div>)}</div>
        <p className="text-xs text-mute">Photos are shrunk on your phone before saving. Only use photos the client has agreed can be shown.</p></section>)}

      {site?.html && (<section className="bg-panel border border-line rounded-xl p-4 space-y-3"><h2 className="font-semibold">Preview</h2>
        <iframe title="Preview" sandbox="" srcDoc={site.html} className="w-full h-[32rem] rounded-lg bg-white" />
        <div className="flex flex-wrap gap-2"><button className={btn} onClick={togglePublish}>{site.published ? "Unpublish" : "Publish"}</button><button className={btn} onClick={download}>Download .html</button></div>
        {site.published ? <div className="space-y-1"><input readOnly className={input} value={url} onFocus={(e) => e.target.select()} /><p className="text-xs text-mute">Live at this address, hosted by this app. A custom domain would need extra setup. The page is static and script-free by design.</p></div> : <p className="text-xs text-mute">Not published. Only you can see the preview.</p>}
      </section>)}

      {site && bookings.length > 0 && (<section className="bg-panel border border-line rounded-xl p-4 space-y-3"><h2 className="font-semibold">Booking requests ({bookings.length})</h2>
        {bookings.map((b) => (<div key={b.id} className="rounded-lg border border-line p-3 text-sm space-y-1"><div className="flex justify-between"><p className="font-medium">{b.name} · {b.phone}</p><span className={b.status === "confirmed" ? "text-ok" : b.status === "declined" ? "text-bad" : "text-warn"}>{b.status}</span></div>
          <p className="text-xs text-mute">{[b.service, b.preferred_time].filter(Boolean).join(" · ")} · {new Date(b.created_at).toLocaleString()}</p>{b.message && <p>{b.message}</p>}
          <div className="flex gap-2"><button className={btn} onClick={() => setBooking(b, "confirmed")}>Confirmed</button><button className={btn} onClick={() => setBooking(b, "declined")}>Declined</button><a className={btn} href={`https://wa.me/${b.phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer">WhatsApp</a></div></div>))}
      </section>)}

      <section className="bg-panel border border-line rounded-xl p-4 space-y-3"><h2 className="font-semibold">Audit an existing website</h2>
        <form onSubmit={runAudit} className="flex gap-2"><input name="url" required placeholder="example.com" inputMode="url" className={input} /><button disabled={busy} className={btn}>Audit</button></form>
        {audit && <div className="space-y-3"><p className="text-xs text-mute break-all">Checked {audit.finalUrl}</p>
          {audit.checks.map((c: any) => <div key={c.id} className="flex gap-3 text-sm"><span className={c.pass ? "text-ok" : c.weight === "high" ? "text-bad" : "text-warn"}>{c.pass ? "Pass" : "Fix"}</span><div><p>{c.label}</p><p className="text-xs text-mute">{c.detail}</p></div></div>)}
          {audit.advice && <div className="rounded-lg border border-line p-3 text-sm whitespace-pre-line"><p className="font-medium mb-1">Suggested improvements (AI)</p>{audit.advice}</div>}
          <p className="text-xs text-mute">This checks the page&apos;s code, not how it looks on a real phone or how fast it loads for visitors.</p></div>}
      </section>
    </main>
  );
}
