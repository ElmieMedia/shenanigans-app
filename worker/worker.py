import os, shutil, tempfile, time, traceback, urllib.parse
import requests
import pipeline
import analysis
import json

URL = os.environ["SUPABASE_URL"].rstrip("/")
KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
MODEL = os.environ.get("WHISPER_MODEL", "base")
APP_URL = os.environ.get("APP_URL", "").rstrip("/")        # optional: your Vercel address, to trigger auto-publishing
CRON_SECRET = os.environ.get("CRON_SECRET", "")
H = {"apikey": KEY, "Authorization": f"Bearer {KEY}"}
GEMINI_KEY = os.environ.get("GEMINI_API_KEY", "")
MAX_CLIP = 90
MAX_CLIPS_PER_REEL = 6
now_iso = lambda: time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def rest(method, path, **kw):
    r = requests.request(method, f"{URL}/rest/v1/{path}", headers={**H, "Content-Type": "application/json", "Prefer": "return=representation"}, timeout=60, **kw)
    if not r.ok:
        raise RuntimeError(f"Database error {r.status_code}: {r.text[:300]}")
    return r.json() if r.text else None


def update(job_id, **fields):
    rest("PATCH", f"render_jobs?id=eq.{job_id}", json=fields)


def download(bucket, path, dest):
    with requests.get(f"{URL}/storage/v1/object/{bucket}/{urllib.parse.quote(path)}", headers=H, stream=True, timeout=120) as r:
        if not r.ok:
            raise RuntimeError(f"Couldn't download {bucket} file ({r.status_code}).")
        with open(dest, "wb") as f:
            for chunk in r.iter_content(1024 * 1024):
                f.write(chunk)


def upload(bucket, path, src):
    with open(src, "rb") as f:
        r = requests.post(f"{URL}/storage/v1/object/{bucket}/{urllib.parse.quote(path)}", headers={**H, "Content-Type": "video/mp4", "x-upsert": "true"}, data=f, timeout=600)
    if not r.ok:
        raise RuntimeError(f"Couldn't save the finished video ({r.status_code}): {r.text[:200]}. Free Supabase projects cap files at 50 MB.")


def fetch_audio(work, track_id, kind, notes):
    if not track_id:
        return None
    rows = rest("GET", f"music_tracks?id=eq.{track_id}&select=*")
    if not rows:
        notes.append(f"The chosen {kind} track no longer exists, so it was skipped."); return None
    dest = os.path.join(work, f"{kind}_{track_id}{os.path.splitext(rows[0]['storage_path'])[1] or '.mp3'}")
    download("audio", rows[0]["storage_path"], dest)
    return dest


def process(job):
    notes = []
    opts = job.get("options") or {}
    style = pipeline.sanitize_style(opts.get("style"))
    row = rest("GET", f"render_jobs?id=eq.{job['id']}&select=clip_id")[0]
    clip_ids = [row["clip_id"]] + [c for c in (opts.get("extra_clip_ids") or []) if isinstance(c, str)]
    clip_ids = clip_ids[:MAX_CLIPS_PER_REEL]
    multi = len(clip_ids) > 1
    q = ",".join(clip_ids)
    clips = {c["id"]: c for c in rest("GET", f"clip_candidates?id=in.({q})&select=*,footage_items(title,storage_path,filming_sessions(client_id,clients(business_name)))")}
    work = tempfile.mkdtemp(prefix="reel_")
    try:
        first = clips[clip_ids[0]]["footage_items"]
        client_id = first["filming_sessions"]["client_id"]
        business = first["filming_sessions"]["clients"]["business_name"]
        sources = {}
        seg_paths, seg_durs = [], []
        music = fetch_audio(work, opts.get("music_id"), "music", notes)
        sfx = fetch_audio(work, opts.get("sfx_id"), "sfx", notes)
        beat = None
        if opts.get("beat_sync"):
            if music:
                beat = pipeline.beat_info(music)
                notes.append(f"Beat sync: {60 / beat[0]:.0f} BPM detected, zoom pulses on each beat." if beat else "Beat sync: no steady beat found in this track, so it was skipped.")
            else:
                notes.append("Beat sync needs a music track, so it was skipped.")
        for idx, cid in enumerate(clip_ids):
            clip = clips[cid]; foot = clip["footage_items"]
            if foot["storage_path"] not in sources:
                dest = os.path.join(work, f"src{len(sources)}.mp4"); download("footage", foot["storage_path"], dest); sources[foot["storage_path"]] = dest
            src = sources[foot["storage_path"]]
            total = pipeline.source_duration(src)
            start = float(clip["start_seconds"]); dur = min(float(clip["end_seconds"]) - start, MAX_CLIP)
            if start >= total:
                raise RuntimeError(f"Clip {idx + 1} starts at {start:.0f}s but the footage is only {total:.0f}s long. Re-run 'Find best moments'.")
            dur = min(dur, total - start)
            label = f"Clip {idx + 1}: " if multi else ""

            words, segments = [], None
            if opts.get("captions", True) and pipeline.has_audio(src):
                wav = os.path.join(work, f"a{idx}.wav")
                pipeline.run(["ffmpeg", "-y", "-ss", f"{start:.3f}", "-t", f"{dur:.3f}", "-i", src, "-vn", "-ac", "1", "-ar", "16000", wav])
                words, lang = pipeline.transcribe(wav, MODEL)
                notes.append(f"{label}{len(words)} words detected (language: {lang}). Check caption spelling.")
                if not words:
                    notes.append(f"{label}No speech detected, so no spoken captions.")
            elif opts.get("captions", True):
                notes.append(f"{label}Footage has no audio, so no captions.")
            out_dur = dur
            if opts.get("trim_pauses") and words:
                segments = pipeline.plan_trim(words, dur, gap=style["trim_gap"])
                if segments:
                    words = pipeline.retime(words, segments); out_dur = sum(b - a for a, b in segments)
                    notes.append(f"{label}Trimmed {dur - out_dur:.1f}s of pauses.")
                else:
                    notes.append(f"{label}No pauses long enough to trim.")
            elif opts.get("trim_pauses"):
                notes.append(f"{label}Pause trimming needs detected speech, so it was skipped.")

            hook = (opts.get("hook_text") or "").strip() if idx == 0 else ""
            mark = business if opts.get("watermark", True) else ""
            ass_name = None
            if words or hook or mark:
                ass_name = f"cap{idx}.ass"
                with open(os.path.join(work, ass_name), "w", encoding="utf-8") as f:
                    f.write(pipeline.build_ass(words, hook, mark, out_dur, style))
            seg_out = os.path.join(work, f"seg{idx}.mp4")
            pipeline.render(src, start, dur, seg_out, work, ass_name, style, zoom=opts.get("zoom", True), segments=segments, force_audio=True, beat=beat, time_shift=sum(seg_durs) - idx * 0.35)
            seg_paths.append(seg_out); seg_durs.append(pipeline.source_duration(seg_out))

        joined = os.path.join(work, "joined.mp4")
        pipeline.join(seg_paths, seg_durs, joined, work, transition=str(opts.get("transition") or "fade"))
        if multi:
            notes.append(f"Joined {len(clip_ids)} clips with a '{opts.get('transition') if opts.get('transition') in pipeline.TRANSITIONS else 'fade'}' transition.")
        total_dur = pipeline.source_duration(joined)

        final = joined
        if music or sfx:
            final = os.path.join(work, "reel.mp4")
            pipeline.add_audio(joined, final, total_dur, work, music, sfx)
            notes.append("Added " + " and ".join([x for x, y in (("music (ducked under speech)", music), ("a sound effect", sfx)) if y]) + ". Only use tracks you have the licence for.")
        out_path = f"{client_id}/{job['id']}.mp4"
        upload("renders", out_path, final)
        notes.append("Cuts are not snapped to the beat; the beat only drives zoom pulses.")
        update(job["id"], status="done", output_path=out_path, duration_seconds=round(total_dur, 2), log="\n".join(notes), finished_at=now_iso())
        print(f"done {job['id']}", flush=True)
    finally:
        shutil.rmtree(work, ignore_errors=True)


def analyze_footage(item):
    notes_id = item["id"]
    def fail(msg):
        rest("PATCH", f"footage_items?id=eq.{notes_id}", json={"status": "failed", "status_detail": msg[:500]})
    if not GEMINI_KEY:
        return fail("No GEMINI_API_KEY is set on the worker, so nothing was analysed.")
    work = tempfile.mkdtemp(prefix="ana_")
    try:
        full = rest("GET", f"footage_items?id=eq.{notes_id}&select=*,filming_sessions(client_id,clients(business_name,category))")[0]
        sess = full["filming_sessions"]; client = sess["clients"]
        src = os.path.join(work, "src.mp4"); download("footage", full["storage_path"], src)
        total = pipeline.source_duration(src)
        if total > analysis.MAX_SECONDS:
            return fail("This recording is over 3 hours. Split it into shorter files.")
        proxy = os.path.join(work, "proxy.mp4"); analysis.make_proxy(src, proxy, work)
        cols = rest("GET", f"reference_collections?client_id=eq.{sess['client_id']}&select=name,style_description,reference_items(status,analysis)") or []
        notes = []
        for c in cols:
            learned = [r["analysis"]["recreate_for_client"] for r in (c.get("reference_items") or []) if r.get("status") == "analyzed" and (r.get("analysis") or {}).get("recreate_for_client")][:3]
            bits = [f'Collection "{c["name"]}"', c.get("style_description") and f"Style brief: {c['style_description']}", learned and "Learned from analysed references: " + " | ".join(learned)]
            notes.append(". ".join(b for b in bits if b))
        uri = analysis.upload_to_gemini(proxy, full.get("title") or "footage", GEMINI_KEY)
        parsed = json.loads(analysis.generate(uri, analysis.build_prompt(client, "\n".join(notes)), GEMINI_KEY))
        clips = analysis.clean_clips(parsed, total)
        rest("DELETE", f"clip_candidates?footage_id=eq.{notes_id}&review_status=eq.suggested")
        if clips:
            rest("POST", "clip_candidates", json=[{**c, "footage_id": notes_id} for c in clips])
        rest("PATCH", f"footage_items?id=eq.{notes_id}", json={"status": "analyzed", "summary": parsed.get("summary"), "status_detail": None if clips else "The AI found no strong moments in this file.", "analyzed_at": now_iso()})
        print(f"analysed {notes_id}: {len(clips)} clips", flush=True)
    except Exception as e:
        traceback.print_exc(); fail(str(e))
    finally:
        shutil.rmtree(work, ignore_errors=True)


def claim_footage():
    rows = rest("GET", "footage_items?status=eq.queued&order=created_at&limit=1&select=id") or []
    if not rows:
        return None
    got = rest("PATCH", f"footage_items?id=eq.{rows[0]['id']}&status=eq.queued", json={"status": "analyzing", "status_detail": None})
    return got[0] if got else None


def trigger_publisher():
    if not (APP_URL and CRON_SECRET):
        return
    try:
        r = requests.post(f"{APP_URL}/api/publish/run", headers={"Authorization": f"Bearer {CRON_SECRET}"}, timeout=290)
        print(f"publisher: {r.status_code} {r.text[:200]}", flush=True)
    except Exception as e:
        print(f"publisher call failed: {e}", flush=True)


def main():
    print("Worker started.", flush=True)
    last_requeue = last_pub = 0
    while True:
        try:
            if time.time() - last_requeue > 300:
                requests.post(f"{URL}/rest/v1/rpc/requeue_stuck_render_jobs", headers=H, json={}, timeout=30)
                last_requeue = time.time()
            if time.time() - last_pub > 300:
                last_pub = time.time(); trigger_publisher()
            foot = claim_footage()
            if foot:
                analyze_footage(foot); continue
            r = requests.post(f"{URL}/rest/v1/rpc/claim_render_job", headers=H, json={}, timeout=30)
            jobs = r.json() if r.ok else []
            if not jobs:
                time.sleep(5); continue
            job = jobs[0]
            try:
                process(job)
            except Exception as e:
                traceback.print_exc()
                update(job["id"], status="failed", error=str(e)[:900], finished_at=now_iso())
        except Exception:
            traceback.print_exc(); time.sleep(10)


if __name__ == "__main__":
    main()
