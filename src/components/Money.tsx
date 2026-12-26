"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { LEGAL_REVIEW_FLAGS, defaultTerms } from "@/lib/contractTerms";

const sym = (c: string) => ({ ZAR: "R", USD: "$", GBP: "£" } as Record<string, string>)[c] ?? c;

export default function Money() {
  const sb = useMemo(() => supabaseBrowser(), []);
  const [clients, setClients] = useState<any[]>([]);
  const [contracts, setContracts] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [cfg, setCfg] = useState<any>(null);
  const [form, setForm] = useState({ client_id: "", months: 3, price: "", currency: "ZAR", start: new Date().toISOString().slice(0, 10), terms: "" });
  const [msg, setMsg] = useState<string | null>(null);
  const fail = (e: { message: string } | null) => { if (e) setMsg(e.message); return !!e; };

  const load = useCallback(async () => {
    const [c, k, i, s] = await Promise.all([sb.from("clients").select("id,business_name").order("business_name"), sb.from("contracts").select("*, clients(business_name)").order("created_at", { ascending: false }), sb.from("invoices").select("*, clients(business_name)").order("due_date", { ascending: false }), sb.from("agency_settings").select("*").eq("id", 1).single()]);
    setClients(c.data ?? []); setContracts(k.data ?? []); setInvoices(i.data ?? []);
    if (k.error || i.error) setMsg("Run supabase/setup-all.sql in Supabase first.");
    if (s.data) { setCfg(s.data); setForm((f) => (f.price ? f : { ...f, currency: s.data.currency, price: s.data.monthly_management_fee ?? s.data.package_price ?? "", months: s.data.contract_min_months })); }
  }, [sb]);
  useEffect(() => { load(); }, [load]);

  const terms = form.terms || defaultTerms({ months: form.months, price: Number(form.price || 0), currency: form.currency, noticeDays: cfg?.cancellation_notice_days ?? 30, startDate: form.start, agency: cfg?.agency_name || undefined });

  async function createContract(e: React.FormEvent) {
    e.preventDefault();
    if (!form.client_id || !form.price) { setMsg("Choose a client and enter the monthly price."); return; }
    const { error } = await sb.from("contracts").insert({ client_id: form.client_id, months: form.months, start_date: form.start, price_monthly: Number(form.price), currency: form.currency, terms, legal_flags: LEGAL_REVIEW_FLAGS });
    if (!fail(error)) { setForm((f) => ({ ...f, terms: "" })); load(); }
  }
  async function sign(c: any) {
    if (!confirm("Mark as signed? After this the terms and price are locked.")) return;
    const { error } = await sb.from("contracts").update({ status: "signed", signed_at: new Date().toISOString() }).eq("id", c.id); if (!fail(error)) load();
  }
  async function invoiceFor(c: any) {
    const first = new Date(); first.setMonth(first.getMonth() + 1, 1);
    const number = `INV-${new Date().toISOString().slice(0, 7).replace("-", "")}-${String(invoices.length + 1).padStart(3, "0")}`;
    const { error } = await sb.from("invoices").insert({ contract_id: c.id, client_id: c.client_id, number, amount: c.price_monthly, currency: c.currency, due_date: first.toISOString().slice(0, 10) });
    if (!fail(error)) load();
  }
  async function patchInvoice(id: string, patch: any) { const { error } = await sb.from("invoices").update(patch).eq("id", id); if (!fail(error)) load(); }
  const today = new Date().toISOString().slice(0, 10);
  const input = "w-full rounded-lg bg-ink border border-line px-3 py-3"; const btn = "rounded-lg border border-line px-3 py-2 text-sm";

  return (
    <main className="max-w-3xl mx-auto p-4 pb-24 space-y-6">
      <header><h1 className="font-display text-3xl font-bold">Money</h1><p className="text-mute text-sm">Contracts, invoices and payments.</p></header>
      {msg && <p role="status" onClick={() => setMsg(null)} className="rounded-lg bg-panel border border-line px-3 py-2 text-sm">{msg}</p>}

      <details className="bg-panel border border-line rounded-xl p-4"><summary className="font-semibold cursor-pointer">New contract</summary>
        <form onSubmit={createContract} className="mt-3 space-y-2">
          <select className={input} value={form.client_id} onChange={(e) => setForm({ ...form, client_id: e.target.value })}><option value="">Choose client</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.business_name}</option>)}</select>
          <div className="grid grid-cols-3 gap-2">
            <select className={input} value={form.months} onChange={(e) => setForm({ ...form, months: Number(e.target.value), terms: "" })}>{[3, 6, 12].map((m) => <option key={m} value={m}>{m} months</option>)}</select>
            <select className={input} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value, terms: "" })}>{["ZAR", "USD", "GBP"].map((c) => <option key={c}>{c}</option>)}</select>
            <input className={input} type="number" min="0" placeholder="Monthly price" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value, terms: "" })} />
          </div>
          <input className={input} type="date" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value, terms: "" })} />
          <textarea className={input} rows={14} value={terms} onChange={(e) => setForm({ ...form, terms: e.target.value })} />
          <div className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-xs"><p className="font-semibold text-warn">Needs legal review (South African law)</p><ul className="list-disc pl-4 mt-1">{LEGAL_REVIEW_FLAGS.map((f) => <li key={f}>{f}</li>)}</ul><p className="mt-1 text-mute">I&apos;m not a lawyer. Have an attorney check these before a client signs.</p></div>
          <button className="w-full rounded-lg bg-flame text-black font-semibold py-3">Save draft contract</button>
        </form>
      </details>

      <section className="space-y-3"><h2 className="font-semibold">Contracts</h2>
        {contracts.length === 0 && <p className="text-mute text-sm">None yet.</p>}
        {contracts.map((c) => (
          <article key={c.id} className="bg-panel border border-line rounded-xl p-4 space-y-2">
            <div className="flex justify-between"><p className="font-medium">{c.clients?.business_name}</p><span className={c.status === "signed" ? "text-ok" : "text-mute"}>{c.status}</span></div>
            <p className="text-sm text-mute">{c.months} months from {c.start_date} · {sym(c.currency)}{c.price_monthly}/month</p>
            <details><summary className="text-sm cursor-pointer">Terms</summary><pre className="whitespace-pre-wrap text-xs mt-2">{c.terms}</pre></details>
            <div className="flex gap-2">{c.status === "draft" && <button className={btn} onClick={() => sign(c)}>Mark signed</button>}{c.status === "signed" && <button className={btn} onClick={() => invoiceFor(c)}>Create next invoice</button>}</div>
            {c.status === "signed" && <p className="text-xs text-mute">Signed {new Date(c.signed_at).toLocaleDateString()}. Terms are locked, so later settings changes don&apos;t affect this contract.</p>}
          </article>))}
      </section>

      <section className="space-y-3"><h2 className="font-semibold">Invoices</h2>
        {invoices.length === 0 && <p className="text-mute text-sm">None yet.</p>}
        {invoices.map((i) => { const overdue = i.status === "unpaid" && i.due_date < today; return (
          <article key={i.id} className="bg-panel border border-line rounded-xl p-4 space-y-2">
            <div className="flex justify-between"><p className="font-medium">{i.number} · {i.clients?.business_name}</p><span className={i.status === "paid" ? "text-ok" : overdue ? "text-bad" : "text-warn"}>{overdue ? "overdue" : i.status}</span></div>
            <p className="text-sm text-mute">{sym(i.currency)}{i.amount} · due {i.due_date}{i.paid_at ? ` · paid ${i.paid_at}` : ""}</p>
            {i.payment_link && <a href={i.payment_link} className="text-sm underline break-all" target="_blank" rel="noreferrer">{i.payment_link}</a>}
            {i.status === "unpaid" && (<div className="space-y-2">
              <div className="flex flex-wrap gap-2"><button className={btn} onClick={() => patchInvoice(i.id, { status: "paid", paid_at: today })}>Mark paid</button><button className={btn} onClick={() => patchInvoice(i.id, { status: "void" })}>Void</button>
                <button className={btn} onClick={() => navigator.clipboard.writeText(`Hi, a friendly reminder that invoice ${i.number} for ${sym(i.currency)}${i.amount} is ${overdue ? "overdue" : "due"} on ${i.due_date}.${i.payment_link ? ` You can pay here: ${i.payment_link}` : ""}${cfg?.payment_info ? ` Payment details: ${cfg.payment_info}` : ""} Thank you!${cfg?.agency_name ? ` ${cfg.agency_name}` : ""}`).then(() => setMsg("Reminder copied. Paste it into WhatsApp or email."))}>Copy reminder</button></div>
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get("link") ?? "").trim(); if (v) patchInvoice(i.id, { payment_link: v }); }}><input name="link" placeholder="Paste payment link" className={input} defaultValue={i.payment_link ?? ""} /><button className={btn}>Save</button></form>
            </div>)}
          </article>); })}
        <p className="text-xs text-mute">Payment links are pasted in from your payment provider; automatic link creation and sending reminders isn&apos;t connected yet.</p>
      </section>
    </main>
  );
}
