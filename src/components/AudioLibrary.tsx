"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";

export default function AudioLibrary() {
  const sb = useMemo(() => supabaseBrowser(), []);
  const [tracks, setTracks] = useState<any[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const { data } = await sb.from("music_tracks").select("*").order("created_at", { ascending: false }); setTracks(data ?? []); }, [sb]);
  useEffect(() => { load(); }, [load]);

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; const f = new FormData(form); const file = f.get("file");
    if (!(file instanceof File) || !file.size) return;
    if (!f.get("licence")) { setMsg("Tick the box to confirm you have the right to use this track."); return; }
    if (file.size > 15 * 1024 * 1024) { setMsg("Audio files must be under 15 MB."); return; }
    const ext = (file.name.split(".").pop() ?? "mp3").toLowerCase(); if (!["mp3", "m4a", "wav", "aac", "ogg"].includes(ext)) { setMsg("Use an mp3, m4a, wav, aac or ogg file."); return; }
    setBusy(true); const path = `${crypto.randomUUID()}.${ext}`;
    const up = await sb.storage.from("audio").upload(path, file, { contentType: file.type || undefined });
    if (up.error) { setBusy(false); setMsg(up.error.message); return; }
    const { error } = await sb.from("music_tracks").insert({ name: String(f.get("name") || file.name), kind: String(f.get("kind")), storage_path: path });
    setBusy(false); if (error) { setMsg(error.message); return; } form.reset(); load();
  }
  async function remove(t: any) { if (!confirm("Delete this track?")) return; await sb.storage.from("audio").remove([t.storage_path]); await sb.from("music_tracks").delete().eq("id", t.id); load(); }
  const input = "w-full rounded-lg bg-ink border border-line px-3 py-3";
  return (
    <section className="bg-panel border border-line rounded-xl p-4 space-y-3">
      <h2 className="font-semibold">Audio library</h2>
      <p className="text-xs text-mute">Upload music and short sound effects you have the right to use (your own, bought, or royalty-free with a licence that allows client social posts). The app doesn&apos;t supply music, and it can&apos;t check licences for you.</p>
      {msg && <p role="status" onClick={() => setMsg(null)} className="text-sm text-warn">{msg}</p>}
      <form onSubmit={add} className="space-y-2">
        <input name="file" type="file" accept="audio/*" required className={input} />
        <div className="grid grid-cols-2 gap-2"><input name="name" placeholder="Name" className={input} /><select name="kind" className={input}><option value="music">Music</option><option value="sfx">Sound effect</option></select></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="licence" className="size-5 accent-[#ff5a36]" />I have the right to use this track in client content</label>
        <button disabled={busy} className="w-full rounded-lg border border-line py-3 disabled:opacity-60">{busy ? "Uploading…" : "Add to library"}</button>
      </form>
      {tracks.map((t) => <div key={t.id} className="flex justify-between text-sm"><span>{t.name} <span className="text-mute">({t.kind})</span></span><button className="text-bad" onClick={() => remove(t)}>Delete</button></div>)}
    </section>
  );
}
