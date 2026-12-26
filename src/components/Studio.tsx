"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as tus from "tus-js-client";
import { supabaseBrowser } from "@/lib/supabase/browser";

type Client = { id: string; business_name: string; category: string };
type Collection = { id: string; client_id: string; name: string; style_description: string; instruction: string; learn_elements: string[]; render_style: Record<string, any> | null };
type Item = { id: string; collection_id: string; kind: "upload" | "link"; title: string; url: string | null; storage_path: string | null; size_bytes: number | null; status: string; status_detail: string | null; analysis: any; created_at: string };
type Upload = { key: string; name: string; progress: number; state: "uploading" | "failed" | "done"; error?: string; file: File; replaceId?: string };

const CATEGORIES = ["barbershop", "car_wash", "clothing_store", "restaurant", "nail_salon", "gym", "other"];
const ELEMENTS: [string, string][] = [
  ["hooks", "Hooks and opening seconds"], ["editing_style", "Editing style"], ["transitions", "Transitions and effects"],
  ["camera_angles", "Camera angles"], ["captions", "Captions and on-screen text"], ["pacing", "Video pacing"],
  ["storytelling", "Storytelling structure"], ["music", "Music and sound design"],
];
const STATUS_STYLE: Record<string, string> = { pending: "text-mute", analyzing: "text-warn", analyzed: "text-ok", inaccessible: "text-bad", failed: "text-bad" };

export default function Studio() {
  const sb = useMemo(() => supabaseBrowser(), []);
  const [clients, setClients] = useState<Client[]>([]);
  const [clientId, setClientId] = useState("");
  const [collections, setCollections] = useState<Collection[]>([]);
  const [collectionId, setCollectionId] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<{ id: string; url: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const replaceTarget = useRef<string | null>(null);

  const collection = collections.find((c) => c.id === collectionId);
  const fail = (e: { message: string } | null) => { if (e) setMsg(e.message); return !!e; };

  const loadClients = useCallback(async () => {
    const { data, error } = await sb.from("clients").select("*").order("business_name");
    if (fail(error)) return; setClients(data ?? []);
  }, [sb]);
  const loadCollections = useCallback(async (cid: string) => {
    const { data, error } = await sb.from("reference_collections").select("*").eq("client_id", cid).order("created_at");
    if (fail(error)) return; setCollections(data ?? []);
    setCollectionId((cur) => (data?.some((c) => c.id === cur) ? cur : data?.[0]?.id ?? ""));
  }, [sb]);
  const loadItems = useCallback(async (colId: string) => {
    const { data, error } = await sb.from("reference_items").select("*").eq("collection_id", colId).order("created_at", { ascending: false });
    if (fail(error)) return; setItems(data ?? []);
  }, [sb]);

  useEffect(() => { loadClients(); }, [loadClients]);
  useEffect(() => { setCollections([]); setCollectionId(""); setItems([]); if (clientId) loadCollections(clientId); }, [clientId, loadCollections]);
  useEffect(() => { setItems([]); if (collectionId) loadItems(collectionId); }, [collectionId, loadItems]);

  async function addClient(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    const { data, error } = await sb.from("clients").insert({ business_name: String(f.get("name")), category: String(f.get("category")) }).select().single();
    if (fail(error)) return; e.currentTarget.reset(); await loadClients(); setClientId(data!.id);
  }
  async function addCollection(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    const { data, error } = await sb.from("reference_collections").insert({ client_id: clientId, name: String(f.get("name")) }).select().single();
    if (fail(error)) return; e.currentTarget.reset(); await loadCollections(clientId); setCollectionId(data!.id);
  }
  async function saveCollection(patch: Partial<Collection>) {
    if (!collection) return;
    const { error } = await sb.from("reference_collections").update(patch).eq("id", collection.id);
    if (fail(error)) return; setCollections((cs) => cs.map((c) => (c.id === collection.id ? { ...c, ...patch } : c))); setMsg("Saved.");
  }
  async function makeStyle(clear = false) {
    if (!collection) return; setMsg(clear ? null : "Creating render style…");
    const res = await fetch("/api/references/style", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ collectionId: collection.id, clear }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.error) { setMsg(j.error ?? "Request failed."); return; }
    setMsg(clear ? "Style cleared." : "Render style saved."); loadCollections(clientId);
  }
  async function addLink(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = new FormData(e.currentTarget); const url = String(f.get("url")).trim();
    try { new URL(url); } catch { setMsg("That isn't a valid link. Include https://"); return; }
    const { error } = await sb.from("reference_items").insert({ collection_id: collectionId, kind: "link", url, title: String(f.get("title") || url) });
    if (fail(error)) return; e.currentTarget.reset(); loadItems(collectionId);
  }

  // ---------- Resumable uploads (TUS) ----------
  async function startUpload(u: Upload) {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { setMsg("You're signed out. Sign in again."); return; }
    const objectName = `${clientId}/${collectionId}/${crypto.randomUUID()}-${u.file.name.replace(/[^\w.\-]/g, "_")}`;
    const patch = (p: Partial<Upload>) => setUploads((list) => list.map((x) => (x.key === u.key ? { ...x, ...p } : x)));
    patch({ state: "uploading", error: undefined, progress: 0 });
    const upload = new tus.Upload(u.file, {
      endpoint: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/upload/resumable`,
      retryDelays: [0, 2000, 5000, 10000, 20000],
      headers: { authorization: `Bearer ${session.access_token}`, apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! },
      uploadDataDuringCreation: true, removeFingerprintOnSuccess: true,
      metadata: { bucketName: "references", objectName, contentType: u.file.type || "video/mp4", cacheControl: "3600" },
      chunkSize: 6 * 1024 * 1024,
      onError: (err) => patch({ state: "failed", error: String(err.message ?? err) }),
      onProgress: (sent, total) => patch({ progress: Math.round((sent / total) * 100) }),
      onSuccess: async () => {
        if (u.replaceId) {
          const old = items.find((i) => i.id === u.replaceId);
          const { error } = await sb.from("reference_items").update({ storage_path: objectName, size_bytes: u.file.size, mime_type: u.file.type, title: u.file.name, status: "pending", status_detail: null, analysis: null, analyzed_at: null }).eq("id", u.replaceId);
          if (error) { patch({ state: "failed", error: error.message }); return; }
          if (old?.storage_path) await sb.storage.from("references").remove([old.storage_path]);
        } else {
          const { error } = await sb.from("reference_items").insert({ collection_id: collectionId, kind: "upload", title: u.file.name, storage_path: objectName, size_bytes: u.file.size, mime_type: u.file.type });
          if (error) { patch({ state: "failed", error: error.message }); return; }
        }
        patch({ state: "done", progress: 100 }); loadItems(collectionId);
      },
    });
    const previous = await upload.findPreviousUploads();
    if (previous.length) upload.resumeFromPreviousUpload(previous[0]);
    upload.start();
  }
  function queueFiles(files: FileList | null, replaceId?: string) {
    if (!files?.length || !collectionId) return;
    const list: Upload[] = Array.from(files).filter((f) => f.type.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(f.name))
      .map((file) => ({ key: crypto.randomUUID(), name: file.name, progress: 0, state: "uploading", file, replaceId }));
    if (!list.length) { setMsg("Pick video files (mp4, mov, webm)."); return; }
    setUploads((u) => [...list, ...u]); list.forEach(startUpload);
  }

  async function preview(item: Item) {
    if (!item.storage_path) return;
    const { data, error } = await sb.storage.from("references").createSignedUrl(item.storage_path, 600);
    if (fail(error)) return; setPreviewUrl({ id: item.id, url: data!.signedUrl });
  }
  async function remove(item: Item) {
    if (!confirm("Remove this reference?")) return;
    if (item.storage_path) await sb.storage.from("references").remove([item.storage_path]);
    const { error } = await sb.from("reference_items").delete().eq("id", item.id);
    if (!fail(error)) loadItems(collectionId);
  }
  async function analyze(item: Item) {
    setItems((l) => l.map((i) => (i.id === item.id ? { ...i, status: "analyzing", status_detail: null } : i)));
    const res = await fetch("/api/analyze", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ itemId: item.id }) });
    if (!res.ok) { const j = await res.json().catch(() => ({})); setMsg(j.error ?? "Analysis request failed."); }
    loadItems(collectionId);
  }

  const input = "w-full rounded-lg bg-ink border border-line px-3 py-3";
  const btn = "rounded-lg border border-line px-3 py-2 text-sm";

  return (
    <main className="max-w-3xl mx-auto p-4 pb-24 space-y-6">
      <header className="flex items-end justify-between">
        <div><h1 className="font-display text-3xl font-bold">Reference Studio</h1><p className="text-mute text-sm">Teach the editor what good looks like for each client.</p></div>
        <div className="flex gap-2"><Link href="/footage" className={btn}>Footage</Link><button className={btn} onClick={async () => { await sb.auth.signOut(); location.href = "/login"; }}>Sign out</button></div>
      </header>
      {msg && <p role="status" className="rounded-lg bg-panel border border-line px-3 py-2 text-sm" onClick={() => setMsg(null)}>{msg}</p>}

      <section className="bg-panel border border-line rounded-xl p-4 space-y-3">
        <h2 className="font-semibold">Client</h2>
        <select className={input} value={clientId} onChange={(e) => setClientId(e.target.value)}>
          <option value="">{clients.length ? "Choose a client" : "No clients yet. Add one below"}</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.business_name} ({c.category.replace("_", " ")})</option>)}
        </select>
        <form onSubmit={addClient} className="grid grid-cols-[1fr_auto] gap-2">
          <input name="name" required className={input} placeholder="New client business name" />
          <select name="category" className={input}>{CATEGORIES.map((c) => <option key={c} value={c}>{c.replace("_", " ")}</option>)}</select>
          <button className="col-span-2 rounded-lg bg-flame text-black font-semibold py-3">Add client</button>
        </form>
      </section>

      {clientId && (
        <section className="bg-panel border border-line rounded-xl p-4 space-y-3">
          <h2 className="font-semibold">Reference collections</h2>
          <div className="flex flex-wrap gap-2">
            {collections.map((c) => <button key={c.id} onClick={() => setCollectionId(c.id)} className={`${btn} ${c.id === collectionId ? "bg-flame text-black border-flame" : ""}`}>{c.name}</button>)}
          </div>
          <form onSubmit={addCollection} className="flex gap-2">
            <input name="name" required className={input} placeholder="New collection, e.g. Fade transformations" />
            <button className={btn}>Create</button>
          </form>
        </section>
      )}

      {collection && (
        <>
          <section className="bg-panel border border-line rounded-xl p-4 space-y-3">
            <h2 className="font-semibold">Style brief</h2>
            <textarea key={collection.id + "s"} className={input} rows={3} defaultValue={collection.style_description} placeholder="Describe the editing style you want. Example: fast cuts, bold yellow captions, beat-synced zooms." onBlur={(e) => e.target.value !== collection.style_description && saveCollection({ style_description: e.target.value })} />
            <textarea key={collection.id + "i"} className={input} rows={3} defaultValue={collection.instruction} onBlur={(e) => e.target.value !== collection.instruction && saveCollection({ instruction: e.target.value })} />
            <div className="rounded-lg border border-line p-3 space-y-2 text-sm">
              <p className="font-medium">Render style</p>
              {collection.render_style ? <p className="text-mute">Captions {collection.render_style.caption_position}, accent <span style={{ color: collection.render_style.accent }}>{collection.render_style.accent}</span>, zoom up to {collection.render_style.zoom_max}x, {collection.render_style.words_per_chunk} words per caption, pauses over {collection.render_style.trim_gap}s trimmed.</p> : <p className="text-mute">None yet. Edits use default settings.</p>}
              <div className="flex gap-2"><button type="button" className={btn} onClick={() => makeStyle()}>{collection.render_style ? "Re-create from references" : "Create from references"}</button>{collection.render_style && <button type="button" className={btn} onClick={() => makeStyle(true)}>Clear</button>}</div>
              <p className="text-xs text-mute">The editor can only apply caption position, colour and size, zoom, colour grade, caption pace and pause tightness. Other effects in your references (specific transitions, music) are not copied.</p>
            </div>
            <fieldset><legend className="text-sm text-mute mb-2">What should the AI learn from these references?</legend>
              <div className="grid sm:grid-cols-2 gap-2">
                {ELEMENTS.map(([k, label]) => (
                  <label key={k} className="flex items-center gap-3 rounded-lg border border-line px-3 py-3">
                    <input type="checkbox" className="size-5 accent-[#ff5a36]" checked={collection.learn_elements.includes(k)} onChange={(e) => saveCollection({ learn_elements: e.target.checked ? [...collection.learn_elements, k] : collection.learn_elements.filter((x) => x !== k) })} />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </section>

          <section className="bg-panel border border-line rounded-xl p-4 space-y-3">
            <h2 className="font-semibold">Add references</h2>
            <input ref={fileInput} type="file" accept="video/*" multiple hidden onChange={(e) => { queueFiles(e.target.files); e.target.value = ""; }} />
            <input ref={replaceInput} type="file" accept="video/*" hidden onChange={(e) => { queueFiles(e.target.files, replaceTarget.current ?? undefined); e.target.value = ""; }} />
            <button onClick={() => fileInput.current?.click()} className="w-full rounded-lg bg-flame text-black font-semibold py-4">Choose videos to upload</button>
            <form onSubmit={addLink} className="space-y-2">
              <input name="url" required className={input} placeholder="Or paste a video link" inputMode="url" />
              <input name="title" className={input} placeholder="Label (optional)" />
              <button className={btn}>Save link</button>
            </form>
            <p className="text-xs text-mute">Links to Instagram, TikTok and YouTube can&apos;t be downloaded for analysis. Saved links are kept as inspiration, and analysis will tell you if one can&apos;t be read. For real analysis, upload the video file.</p>
            {uploads.map((u) => (
              <div key={u.key} className="rounded-lg border border-line p-3 text-sm space-y-1">
                <div className="flex justify-between gap-2"><span className="truncate">{u.name}</span><span className={u.state === "failed" ? "text-bad" : u.state === "done" ? "text-ok" : "text-warn"}>{u.state === "uploading" ? `${u.progress}%` : u.state}</span></div>
                <div className="h-1.5 rounded bg-ink overflow-hidden"><div className="h-full bg-flame transition-all" style={{ width: `${u.progress}%` }} /></div>
                {u.state === "failed" && <div className="flex items-center gap-3"><span className="text-bad">{u.error}</span><button className={btn} onClick={() => startUpload(u)}>Retry</button></div>}
              </div>
            ))}
          </section>

          <section className="space-y-3">
            <h2 className="font-semibold">References ({items.length})</h2>
            {items.length === 0 && <p className="text-mute text-sm">Nothing here yet. Upload a video or save a link above.</p>}
            {items.map((i) => (
              <article key={i.id} className="bg-panel border border-line rounded-xl p-4 space-y-2">
                <div className="flex justify-between gap-3">
                  <div className="min-w-0"><p className="font-medium truncate">{i.title || i.url}</p><p className="text-xs text-mute">{i.kind === "upload" ? `Uploaded${i.size_bytes ? ` · ${(i.size_bytes / 1048576).toFixed(1)} MB` : ""}` : i.url}</p></div>
                  <span className={`text-sm shrink-0 ${STATUS_STYLE[i.status]}`}>{i.status}</span>
                </div>
                {i.status_detail && <p className="text-sm text-mute">{i.status_detail}</p>}
                {previewUrl?.id === i.id && <video src={previewUrl.url} controls playsInline className="w-full max-h-96 rounded-lg bg-black" />}
                {i.analysis && <AnalysisView a={i.analysis} />}
                <div className="flex flex-wrap gap-2">
                  {i.kind === "upload" && <button className={btn} onClick={() => preview(i)}>Preview</button>}
                  <button className={btn} disabled={i.status === "analyzing"} onClick={() => analyze(i)}>{i.status === "analyzed" ? "Re-analyze" : "Analyze"}</button>
                  {i.kind === "upload" && <button className={btn} onClick={() => { replaceTarget.current = i.id; replaceInput.current?.click(); }}>Replace</button>}
                  <button className={`${btn} text-bad`} onClick={() => remove(i)}>Remove</button>
                </div>
              </article>
            ))}
          </section>
        </>
      )}
    </main>
  );
}

function AnalysisView({ a }: { a: any }) {
  const rows: [string, any][] = Object.entries(a).filter(([k]) => k !== "learned_elements");
  return (
    <details className="rounded-lg border border-line p-3 text-sm">
      <summary className="cursor-pointer font-medium">What the AI found</summary>
      <dl className="mt-2 space-y-2">
        {rows.map(([k, v]) => (<div key={k}><dt className="text-mute">{k.replace(/_/g, " ")}</dt><dd>{typeof v === "string" ? v : JSON.stringify(v)}</dd></div>))}
      </dl>
    </details>
  );
}
