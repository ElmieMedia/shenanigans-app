"use client";
import { useState } from "react";

export default function ApprovalActions({ token }: { token: string }) {
  const [mode, setMode] = useState<"choose" | "changes" | "done">("choose");
  const [text, setText] = useState(""); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  async function send(decision: "approve" | "changes") {
    setBusy(true); setErr(null);
    const res = await fetch("/api/approve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, decision, comment: text }) });
    const j = await res.json().catch(() => ({})); setBusy(false);
    if (!res.ok) { setErr(j.error ?? "Something went wrong."); return; }
    setResult(decision === "approve" ? "Approved. Thank you!" : "Thanks. We'll make those changes."); setMode("done");
  }
  if (mode === "done") return <p className="rounded-lg bg-panel border border-line p-4 text-sm">{result}</p>;
  return (
    <div className="space-y-3">
      {err && <p role="alert" className="text-bad text-sm">{err}</p>}
      {mode === "choose" ? (<>
        <button disabled={busy} onClick={() => send("approve")} className="w-full rounded-lg bg-ok text-black font-semibold py-4">Approve</button>
        <button disabled={busy} onClick={() => setMode("changes")} className="w-full rounded-lg border border-line py-4">Request changes</button>
      </>) : (<>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={1000} placeholder="What would you like changed?" className="w-full rounded-lg bg-ink border border-line px-3 py-3" />
        <button disabled={busy} onClick={() => send("changes")} className="w-full rounded-lg bg-flame text-black font-semibold py-4">Send changes</button>
        <button onClick={() => setMode("choose")} className="w-full rounded-lg border border-line py-3 text-sm">Back</button>
      </>)}
    </div>
  );
}
