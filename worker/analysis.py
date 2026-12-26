"""Footage analysis that runs on the worker, so long recordings (an hour or more) aren't limited by web-request size and time."""
import os
import time
import requests
import pipeline

GEMINI = "https://generativelanguage.googleapis.com"
MODEL = "gemini-2.5-flash"
MAX_SECONDS = 3 * 3600


def make_proxy(src, out, workdir):
    """Small 480p copy for the AI to watch. Timestamps stay identical to the original."""
    pipeline.run(["ffmpeg", "-y", "-i", src, "-vf", "scale=-2:480", "-r", "12", "-c:v", "libx264", "-preset", "veryfast", "-crf", "32", "-c:a", "aac", "-b:a", "48k", "-ac", "1", out], cwd=workdir)


def upload_to_gemini(path, name, key):
    size = os.path.getsize(path)
    start = requests.post(f"{GEMINI}/upload/v1beta/files?key={key}", headers={"X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start", "X-Goog-Upload-Header-Content-Length": str(size), "X-Goog-Upload-Header-Content-Type": "video/mp4", "Content-Type": "application/json"}, json={"file": {"display_name": name}}, timeout=60)
    url = start.headers.get("x-goog-upload-url")
    if not start.ok or not url:
        raise RuntimeError(f"AI service refused the upload (HTTP {start.status_code}). Check GEMINI_API_KEY.")
    with open(path, "rb") as f:
        up = requests.post(url, headers={"X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize", "Content-Length": str(size)}, data=f, timeout=1800)
    file = up.json().get("file") if up.ok else None
    if not file or not file.get("uri"):
        raise RuntimeError("AI service couldn't store the video.")
    t0 = time.time(); state = file.get("state")
    while state == "PROCESSING" and time.time() - t0 < 900:
        time.sleep(5); state = requests.get(f"{GEMINI}/v1beta/{file['name']}?key={key}", timeout=60).json().get("state")
    if state != "ACTIVE":
        raise RuntimeError("AI service couldn't process this video.")
    return file["uri"]


def build_prompt(client, style_notes):
    cat = (client.get("category") or "local").replace("_", " ")
    return f"""You are a short-form video editor picking moments from raw footage shot at a {cat} business called "{client.get('business_name', 'the client')}".
This may be a long recording. Find up to 12 of the strongest moments spread across the whole video that could each become part of a 15-30 second vertical Reel. Prefer clips with a visually striking first second, clear action, a satisfying result, or personality. Skip dead air, shaky or blurry parts, and anything showing private customer details.
{('The agency preferred editing style for this client:' + chr(10) + style_notes + chr(10) + 'Pick moments that suit this style.') if style_notes else ''}
Only describe what is actually in the video. Use real timestamps in seconds from the start of THIS video. Never invent moments.
Return JSON: {{"summary": "1-2 sentences on what this footage contains", "clips": [{{"start_seconds": number, "end_seconds": number, "label": "short name", "hook_idea": "a hook line for the first second", "reason": "why this moment is strong"}}]}}"""


def generate(uri, prompt, key):
    r = requests.post(f"{GEMINI}/v1beta/models/{MODEL}:generateContent?key={key}", json={"contents": [{"parts": [{"fileData": {"mimeType": "video/mp4", "fileUri": uri}}, {"text": prompt}]}], "generationConfig": {"responseMimeType": "application/json", "mediaResolution": "MEDIA_RESOLUTION_LOW"}}, timeout=900)
    out = r.json(); text = (((out.get("candidates") or [{}])[0].get("content") or {}).get("parts") or [{}])[0].get("text")
    if not r.ok or not text:
        raise RuntimeError(f"AI analysis failed: {(out.get('error') or {}).get('message', r.status_code)}")
    return text


def clean_clips(parsed, total_seconds):
    """Keep only clips with sane timestamps that exist in the video. Anything else is dropped, never repaired by guessing."""
    out = []
    for c in (parsed.get("clips") or []):
        try:
            a, b = float(c["start_seconds"]), float(c["end_seconds"])
        except (KeyError, TypeError, ValueError):
            continue
        if a < 0 or b <= a or a >= total_seconds or b > total_seconds + 1:
            continue
        out.append({"start_seconds": a, "end_seconds": min(b, total_seconds), "label": str(c.get("label", ""))[:120], "hook_idea": str(c.get("hook_idea", ""))[:300], "reason": str(c.get("reason", ""))[:500]})
    return out
