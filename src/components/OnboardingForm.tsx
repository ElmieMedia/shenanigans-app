"use client";
import { useState } from "react";

const TEXT: [string, string, "text" | "area" | "email" | "tel"][] = [
  ["address", "Business address", "text"], ["business_hours", "Business hours", "area"], ["services", "Services (one per line)", "area"], ["prices", "Prices (one per line)", "area"],
  ["contact_email", "Contact email", "email"], ["contact_phone", "Contact phone", "tel"], ["whatsapp", "WhatsApp number (with country code)", "tel"],
  ["filming_availability", "When can we film? (days and times)", "area"], ["instagram", "Instagram link", "text"], ["tiktok", "TikTok link", "text"], ["facebook", "Facebook link", "text"], ["website_url", "Website address", "text"],
  ["content_preferences", "What kind of content do you like? (style, vibe, examples)", "area"], ["excluded_content", "Anything we must NOT film or show?", "area"],
];

export default function OnboardingForm({ initial, onSubmit, submitLabel }: { initial?: Record<string, any>; onSubmit: (fd: FormData) => Promise<string | null>; submitLabel: string }) {
  const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [ok, setOk] = useState(false);
  const input = "w-full rounded-lg bg-ink border border-line px-3 py-3";
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setMsg(null);
    const err = await onSubmit(new FormData(e.currentTarget)); setBusy(false);
    if (err) setMsg(err); else { setOk(true); setMsg("Saved."); }
  }
  if (ok && submitLabel.startsWith("Submit")) return <p className="rounded-lg bg-panel border border-line p-4">Thank you! Your details have been sent.</p>;
  return (
    <form onSubmit={submit} className="space-y-3">
      {TEXT.map(([k, label, t]) => (
        <label key={k} className="block text-sm space-y-1"><span>{label}</span>
          {t === "area" ? <textarea name={k} rows={3} maxLength={2000} defaultValue={initial?.[k] ?? ""} className={input} /> : <input name={k} type={t} maxLength={500} defaultValue={initial?.[k] ?? ""} className={input} />}</label>))}
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm space-y-1 block"><span>Main brand colour</span><input name="brand_color_1" type="color" defaultValue={initial?.brand_colors?.[0] ?? "#ff5a36"} className="w-full h-12 rounded-lg bg-ink border border-line" /></label>
        <label className="text-sm space-y-1 block"><span>Second brand colour</span><input name="brand_color_2" type="color" defaultValue={initial?.brand_colors?.[1] ?? "#111111"} className="w-full h-12 rounded-lg bg-ink border border-line" /></label>
      </div>
      <label className="block text-sm space-y-1"><span>Logo (PNG, JPG or WebP, under 2 MB)</span><input name="logo" type="file" accept="image/png,image/jpeg,image/webp" className={input} /></label>
      {msg && <p role="status" className={ok ? "text-ok text-sm" : "text-bad text-sm"}>{msg}</p>}
      <button disabled={busy} className="w-full rounded-lg bg-flame text-black font-semibold py-3 disabled:opacity-60">{busy ? "Saving…" : submitLabel}</button>
    </form>
  );
}
