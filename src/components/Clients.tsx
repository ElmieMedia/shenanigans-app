"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import OnboardingForm from "./OnboardingForm";

const CATS = ["barbershop", "car_wash", "clothing_store", "restaurant", "nail_salon", "gym", "other"];

export default function Clients() {
  const sb = useMemo(() => supabaseBrowser(), []);
  const [clients, setClients] = useState<any[]>([]);
  const [id, setId] = useState("");
  const [profile, setProfile] = useState<any>(null);
  const [link, setLink] = useState("");
  const [agency, setAgency] = useState("");
  const [ig, setIg] = useState<any>(null);
  const [wifi, setWifi] = useState<{ ssid: string; password: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const client = clients.find((c) => c.id === id);
  const fail = (e: { message: string } | null) => { if (e) setMsg(e.message); return !!e; };

  const loadClients = useCallback(async () => { const { data, error } = await sb.from("clients").select("*").order("business_name"); if (!fail(error)) setClients(data ?? []); }, [sb]);
  const loadProfile = useCallback(async (cid: string) => { const { data, error } = await sb.from("client_profiles").select("*").eq("client_id", cid).maybeSingle(); if (error) setMsg(`${error.message}. Did you run supabase/setup-all.sql?`); setProfile(data); }, [sb]);
  useEffect(() => { loadClients(); sb.from("agency_settings").select("agency_name").eq("id", 1).single().then(({ data }) => setAgency(data?.agency_name ?? "")); }, [loadClients, sb]);
  const loadIg = useCallback(async (cid: string) => { const { data } = await sb.from("social_connections").select("account_id,created_at").eq("client_id", cid).eq("platform", "instagram").maybeSingle(); setIg(data); }, [sb]);
  useEffect(() => { setProfile(null); setLink(""); setWifi(null); setIg(null); if (id) { loadProfile(id); loadIg(id); } }, [id, loadProfile]);

  async function addClient(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
    const { data, error } = await sb.from("clients").insert({ business_name: String(f.get("name")), category: String(f.get("category")) }).select().single();
    if (!fail(error)) { form.reset(); await loadClients(); setId(data!.id); }
  }
  async function makeLink() {
    const res = await fetch("/api/links/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "onboarding", clientId: id }) });
    const j = await res.json().catch(() => ({})); if (j.url) setLink(j.url); else setMsg(j.error ?? "Couldn't create the link.");
  }
  async function saveAdmin(fd: FormData): Promise<string | null> {
    const g = (k: string) => String(fd.get(k) ?? "").trim() || null;
    const row: any = { client_id: id, updated_at: new Date().toISOString(), onboarding_status: "complete", completed_at: profile?.completed_at ?? new Date().toISOString() };
    for (const k of ["address", "business_hours", "services", "prices", "contact_email", "contact_phone", "whatsapp", "filming_availability", "instagram", "tiktok", "facebook", "website_url", "content_preferences", "excluded_content"]) row[k] = g(k);
    row.brand_colors = [g("brand_color_1"), g("brand_color_2")].filter(Boolean);
    const logo = fd.get("logo");
    if (logo instanceof File && logo.size > 0) {
      if (logo.size > 2 * 1024 * 1024) return "Logo must be under 2 MB.";
      const ext = ({ "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" } as Record<string, string>)[logo.type]; if (!ext) return "Logo must be PNG, JPG or WebP.";
      const path = `${id}/logo.${ext}`; const { error } = await sb.storage.from("logos").upload(path, logo, { upsert: true, contentType: logo.type }); if (error) return error.message; row.logo_path = path;
    }
    const { error } = await sb.from("client_profiles").upsert(row, { onConflict: "client_id" }); if (error) return error.message;
    loadProfile(id); return null;
  }
  async function wifiCall(body: any) {
    const res = await fetch("/api/clients/wifi", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ clientId: id, ...body }) });
    return { ok: res.ok, j: await res.json().catch(() => ({})) };
  }
  async function saveWifi(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
    const { ok, j } = await wifiCall({ action: "save", ssid: f.get("ssid"), password: f.get("password") });
    setMsg(ok ? "Wi-Fi details saved (password encrypted)." : j.error); if (ok) { form.reset(); loadProfile(id); }
  }
  async function connectIg(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
    const res = await fetch("/api/social/connect", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "save", clientId: id, accountId: f.get("account"), token: f.get("token") }) });
    const j = await res.json().catch(() => ({})); if (!res.ok) { setMsg(j.error ?? "Couldn't connect."); return; }
    form.reset(); setMsg(`Connected${j.username ? ` as @${j.username}` : ""}.`); loadIg(id);
  }
  async function disconnectIg() { await fetch("/api/social/connect", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "remove", clientId: id }) }); loadIg(id); }
  async function reveal() { const { ok, j } = await wifiCall({ action: "reveal" }); if (ok) { setWifi(j); setTimeout(() => setWifi(null), 30000); } else setMsg(j.error); }
  async function welcomeSent() { await sb.from("client_profiles").update({ welcome_sent_at: new Date().toISOString() }).eq("client_id", id); loadProfile(id); }

  const welcome = client ? `Hi ${client.business_name}! Welcome aboard. Thanks for trusting us with your content. Next, we'll arrange a time to film at your business${profile?.filming_availability ? ` (you mentioned: ${profile.filming_availability.replace(/\n/g, ", ")})` : ""}. Nothing is ever posted without your approval. Reply here any time with questions. ${agency || "[Your name]"}` : "";
  const input = "w-full rounded-lg bg-ink border border-line px-3 py-3"; const btn = "rounded-lg border border-line px-3 py-2 text-sm";

  return (
    <main className="max-w-3xl mx-auto p-4 pb-24 space-y-6">
      <header><h1 className="font-display text-3xl font-bold">Clients</h1><p className="text-mute text-sm">Onboarding details and brand info.</p></header>
      {msg && <p role="status" onClick={() => setMsg(null)} className="rounded-lg bg-panel border border-line px-3 py-2 text-sm">{msg}</p>}
      <section className="bg-panel border border-line rounded-xl p-4 space-y-3">
        <select className={input} value={id} onChange={(e) => setId(e.target.value)}><option value="">{clients.length ? "Choose a client" : "No clients yet"}</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.business_name}</option>)}</select>
        <form onSubmit={addClient} className="grid grid-cols-[1fr_auto] gap-2"><input name="name" required placeholder="New client name" className={input} /><select name="category" className={input}>{CATS.map((c) => <option key={c} value={c}>{c.replace("_", " ")}</option>)}</select><button className="col-span-2 rounded-lg bg-flame text-black font-semibold py-3">Add client</button></form>
      </section>

      {client && (<>
        <section className="bg-panel border border-line rounded-xl p-4 space-y-3">
          <div className="flex justify-between"><h2 className="font-semibold">Onboarding</h2><span className={profile?.onboarding_status === "complete" ? "text-ok" : "text-mute"}>{profile?.onboarding_status === "complete" ? "complete" : "not started"}</span></div>
          <button className={btn} onClick={makeLink}>Create link for the client to fill in</button>
          {link && <div className="space-y-2"><input readOnly className={input} value={link} onFocus={(e) => e.target.select()} /><div className="flex gap-2"><button className={btn} onClick={() => navigator.clipboard.writeText(link)}>Copy</button><a className={btn} target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`Hi! Please fill in your business details here so we can get started: ${link}`)}`}>Share on WhatsApp</a></div><p className="text-xs text-mute">Shown once. Works one time and expires in 14 days. It only opens this client&apos;s form.</p></div>}
        </section>

        <section className="bg-panel border border-line rounded-xl p-4 space-y-3"><h2 className="font-semibold">Business details {profile?.logo_path && <span className="text-xs text-ok font-normal">· logo saved</span>}</h2>
          <OnboardingForm key={id + (profile?.updated_at ?? "")} initial={profile ?? undefined} onSubmit={saveAdmin} submitLabel="Save details" /></section>

        <section className="bg-panel border border-line rounded-xl p-4 space-y-3"><h2 className="font-semibold">Wi-Fi (only if needed on shoot day)</h2>
          <p className="text-xs text-mute">The password is encrypted before it&apos;s stored and only shown to you when you tap Reveal. It is never sent to the client form.</p>
          {profile?.wifi_ssid && <div className="flex items-center gap-2 text-sm"><span>Saved network: {profile.wifi_ssid}</span><button className={btn} onClick={reveal}>Reveal</button></div>}
          {wifi && <p className="rounded-lg bg-ink border border-line p-3 text-sm">Network: <b>{wifi.ssid}</b><br />Password: <b>{wifi.password || "(none saved)"}</b><br /><span className="text-xs text-mute">Hides after 30 seconds.</span></p>}
          <form onSubmit={saveWifi} className="grid grid-cols-2 gap-2"><input name="ssid" required placeholder="Network name" className={input} /><input name="password" type="password" autoComplete="off" placeholder="Password" className={input} /><button className="col-span-2 rounded-lg border border-line py-3">Save Wi-Fi details</button></form>
        </section>

        <section className="bg-panel border border-line rounded-xl p-4 space-y-3"><h2 className="font-semibold">Instagram publishing</h2>
          <p className="text-xs text-mute">Needs the client&apos;s Instagram Business or Creator account linked to a Facebook Page, and a Meta developer app with the content-publishing permission approved by Meta. Paste the account ID and a long-lived access token from that app. The token is encrypted and never shown again.</p>
          {ig ? <div className="flex items-center justify-between text-sm"><span className="text-ok">Connected (account {ig.account_id})</span><button className={btn} onClick={disconnectIg}>Disconnect</button></div> : (
            <form onSubmit={connectIg} className="space-y-2"><input name="account" required placeholder="Instagram account ID (digits)" inputMode="numeric" className={input} /><input name="token" type="password" autoComplete="off" required placeholder="Access token" className={input} /><button className="w-full rounded-lg border border-line py-3">Connect and test</button></form>)}
        </section>

        <section className="bg-panel border border-line rounded-xl p-4 space-y-3"><h2 className="font-semibold">Welcome message</h2>
          <textarea readOnly className={input} rows={6} value={welcome} />
          <div className="flex flex-wrap gap-2"><button className={btn} onClick={() => navigator.clipboard.writeText(welcome)}>Copy</button>{profile?.whatsapp && <a className={btn} target="_blank" rel="noreferrer" href={`https://wa.me/${profile.whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(welcome)}`}>Open in WhatsApp</a>}<button className={btn} onClick={welcomeSent}>Mark welcome sent</button></div>
          <p className="text-xs text-mute">{profile?.welcome_sent_at ? `Marked sent ${new Date(profile.welcome_sent_at).toLocaleDateString()}.` : "Sending is manual; automatic WhatsApp isn't connected."}</p>
        </section>
      </>)}
    </main>
  );
}
