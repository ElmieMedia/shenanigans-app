"use client";
import { useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import AudioLibrary from "./AudioLibrary";

type F = { k: string; label: string; type: "number" | "text" | "area" | "check" | "select"; hint?: string; nullable?: boolean };
const SECTIONS: { title: string; note?: string; fields: F[] }[] = [
  { title: "Agency", fields: [{ k: "agency_name", label: "Agency name", type: "text" }, { k: "agency_email", label: "Agency email", type: "text" }, { k: "agency_phone", label: "Agency phone", type: "text" }] },
  { title: "Prices and payments", fields: [
    { k: "currency", label: "Currency", type: "select" }, { k: "package_price", label: "Content package price per month", type: "number", nullable: true }, { k: "website_price", label: "Website build price", type: "number", nullable: true },
    { k: "monthly_management_fee", label: "Monthly management fee", type: "number", nullable: true }, { k: "contract_min_months", label: "Minimum contract length (months)", type: "number" }, { k: "cancellation_notice_days", label: "Cancellation notice (days)", type: "number" },
    { k: "payment_info", label: "Payment information", type: "area", hint: "Bank details or payment instructions. Added to the invoice reminders you copy." }] },
  { title: "Content targets", fields: [
    { k: "reels_per_month", label: "Reels per client per month", type: "number" }, { k: "posts_per_week", label: "Posts per week", type: "number" },
    { k: "min_video_score", label: "Minimum video score (1–100)", type: "number", hint: "Reels below this are flagged for improvement." }, { k: "posting_times", label: "Posting times", type: "text", hint: "24-hour, comma separated, e.g. 12:00, 18:00" }] },
  { title: "Lead filters", note: "Used to score leads and filter Google Maps results.", fields: [
    { k: "lead_min_followers", label: "Minimum followers", type: "number" }, { k: "lead_max_followers", label: "Maximum followers", type: "number" }, { k: "lead_min_rating", label: "Minimum Google rating", type: "number" }, { k: "lead_inactive_days", label: "Days without a post to count as inactive", type: "number" }] },
  { title: "AI editing preferences", note: "Defaults for each new edit. You can still change them per Reel.", fields: [
    { k: "pref_captions", label: "Captions on by default", type: "check" }, { k: "pref_zoom", label: "Slow zoom on by default", type: "check" }, { k: "pref_watermark", label: "Business name on by default", type: "check" }, { k: "pref_trim_pauses", label: "Trim long pauses by default", type: "check" },
    { k: "pref_caption_tone", label: "Caption tone", type: "text", hint: "e.g. friendly and playful, short sentences" }, { k: "pref_content_language", label: "Caption language", type: "text" }] },
  { title: "Notifications", note: "Email alerts need a Resend account (see DEPLOY.md).", fields: [
    { k: "notify_email", label: "Send alerts to this email", type: "text" }, { k: "notify_on_approval", label: "Client approves or asks for changes", type: "check" }, { k: "notify_on_post_published", label: "A post is published", type: "check" },
    { k: "notify_on_post_failed", label: "A post fails", type: "check" }, { k: "notify_on_booking", label: "New website booking request", type: "check" }] },
];
const ALL = SECTIONS.flatMap((s) => s.fields);

export default function SettingsForm() {
  const sb = useMemo(() => supabaseBrowser(), []);
  const [v, setV] = useState<Record<string, any> | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [logo, setLogo] = useState<File | null>(null);

  useEffect(() => {
    sb.from("agency_settings").select("*").eq("id", 1).single().then(({ data, error }) => {
      if (error) { setMsg(`Couldn't load settings: ${error.message}. Did you run supabase/setup-all.sql?`); return; }
      setV({ ...data, posting_times: data.posting_times.join(", ") });
    });
  }, [sb]);

  async function save(e: React.FormEvent) {
    e.preventDefault(); if (!v) return;
    const times = String(v.posting_times).split(",").map((t) => t.trim()).filter(Boolean);
    if (!times.length || times.some((t) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t))) { setMsg("Posting times must look like 12:00, 18:00 (24-hour, comma separated)."); return; }
    if (v.notify_email && !/^\S+@\S+\.\S+$/.test(v.notify_email)) { setMsg("That notification email doesn't look right."); return; }
    if (Number(v.lead_min_followers) > Number(v.lead_max_followers)) { setMsg("Minimum followers can't be above the maximum."); return; }
    const row: Record<string, unknown> = { posting_times: times, updated_at: new Date().toISOString() };
    for (const f of ALL) { if (f.k === "posting_times") continue; const x = v[f.k]; row[f.k] = f.type === "number" ? (x === "" || x == null ? (f.nullable ? null : 0) : Number(x)) : x ?? ""; }
    if (logo) {
      if (logo.size > 2 * 1024 * 1024) { setMsg("Logo must be under 2 MB."); return; }
      const ext = ({ "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" } as Record<string, string>)[logo.type]; if (!ext) { setMsg("Logo must be PNG, JPG or WebP."); return; }
      const path = `agency/logo.${ext}`; const up = await sb.storage.from("logos").upload(path, logo, { upsert: true, contentType: logo.type }); if (up.error) { setMsg(up.error.message); return; }
      row.agency_logo_path = path;
    }
    const { error } = await sb.from("agency_settings").update(row).eq("id", 1);
    setMsg(error ? error.message : "Saved. New work uses these values; signed contracts keep their original terms."); if (!error) setLogo(null);
  }
  const input = "w-full rounded-lg bg-ink border border-line px-3 py-3";
  const set = (k: string, val: any) => setV((x) => x && { ...x, [k]: val });

  return (
    <main className="max-w-xl mx-auto p-4 pb-24 space-y-6">
      <header><h1 className="font-display text-3xl font-bold">Settings</h1><p className="text-mute text-sm">Everything here is editable.</p></header>
      {msg && <p role="status" onClick={() => setMsg(null)} className="rounded-lg bg-panel border border-line px-3 py-2 text-sm">{msg}</p>}
      {v && (
        <form onSubmit={save} className="space-y-6">
          {SECTIONS.map((sec) => (
            <section key={sec.title} className="bg-panel border border-line rounded-xl p-4 space-y-4">
              <div><h2 className="font-semibold">{sec.title}</h2>{sec.note && <p className="text-xs text-mute">{sec.note}</p>}</div>
              {sec.title === "Agency" && <label className="block space-y-1"><span className="text-sm">Agency logo (PNG, JPG or WebP, under 2 MB)</span><input type="file" accept="image/png,image/jpeg,image/webp" className={input} onChange={(e) => setLogo(e.target.files?.[0] ?? null)} /><span className="text-xs text-mute">{v.agency_logo_path ? "A logo is saved." : "No logo yet."}</span></label>}
              {sec.fields.map((f) => (
                <label key={f.k} className={f.type === "check" ? "flex items-center gap-3" : "block space-y-1"}>
                  {f.type === "check" ? <><input type="checkbox" className="size-5 accent-[#ff5a36]" checked={!!v[f.k]} onChange={(e) => set(f.k, e.target.checked)} /><span className="text-sm">{f.label}</span></> : <>
                    <span className="text-sm">{f.label}</span>
                    {f.type === "select" ? <select className={input} value={v[f.k]} onChange={(e) => set(f.k, e.target.value)}>{["ZAR", "USD", "GBP"].map((c) => <option key={c}>{c}</option>)}</select>
                      : f.type === "area" ? <textarea rows={3} className={input} value={v[f.k] ?? ""} onChange={(e) => set(f.k, e.target.value)} />
                      : <input className={input} type={f.type === "number" ? "number" : "text"} step={f.type === "number" ? "any" : undefined} value={v[f.k] ?? ""} onChange={(e) => set(f.k, e.target.value)} />}
                    {f.hint && <span className="text-xs text-mute">{f.hint}</span>}</>}
                </label>))}
            </section>))}
          <button className="w-full rounded-lg bg-flame text-black font-semibold py-3">Save settings</button>
        </form>)}
      <AudioLibrary />
      <section className="bg-panel border border-line rounded-xl p-4 space-y-2">
        <h2 className="font-semibold">Backup</h2>
        <p className="text-xs text-mute">Downloads all your records (clients, contracts, invoices, leads, scores, schedules and so on) as one file. It does not include video, logo or audio files, passwords or tokens. Supabase&apos;s paid plans also keep automatic backups.</p>
        <a href="/api/export" className="block text-center rounded-lg border border-line py-3 text-sm">Download data backup</a>
      </section>
    </main>
  );
}
