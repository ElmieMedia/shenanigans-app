"""Turns approved clips into finished 9:16 Reels using ffmpeg + Whisper captions."""
import json
import re
import math
import shutil
import subprocess

DEFAULT_STYLE = {"caption_position": "bottom", "accent": "#ff5a36", "caption_size": 82, "zoom_max": 1.12, "contrast": 1.06, "saturation": 1.12, "words_per_chunk": 3, "trim_gap": 0.8}


def sanitize_style(raw):
    s = dict(DEFAULT_STYLE)
    if not isinstance(raw, dict):
        return s
    def num(k, lo, hi, cast=float):
        try:
            v = cast(raw[k]); s[k] = max(lo, min(hi, v))
        except (KeyError, TypeError, ValueError):
            pass
    num("caption_size", 60, 100, int); num("zoom_max", 1.0, 1.25); num("contrast", 1.0, 1.2); num("saturation", 1.0, 1.4); num("words_per_chunk", 1, 4, int); num("trim_gap", 0.4, 1.2)
    if raw.get("caption_position") in ("bottom", "middle"):
        s["caption_position"] = raw["caption_position"]
    if isinstance(raw.get("accent"), str) and re.fullmatch(r"#[0-9a-fA-F]{6}", raw["accent"]):
        s["accent"] = raw["accent"]
    return s


def run(cmd, cwd=None):
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if p.returncode != 0:
        raise RuntimeError(f"{cmd[0]} failed: {p.stderr[-800:]}")
    return p


def has_audio(path):
    p = run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "json", path])
    return bool(json.loads(p.stdout).get("streams"))


def source_duration(path):
    p = run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", path])
    return float(json.loads(p.stdout)["format"]["duration"])


def _esc(t):
    return t.replace("\\", "").replace("{", "(").replace("}", ")").replace("\n", " ").strip()


def _ts(t):
    t = max(t, 0)
    return f"{int(t // 3600)}:{int(t % 3600 // 60):02d}:{t % 60:05.2f}"


def _bgr(hex_color):
    h = hex_color.lstrip("#")
    return f"&H00{h[4:6]}{h[2:4]}{h[0:2]}&".upper()


def plan_trim(words, dur, gap=0.8, pad=0.25, min_cut=0.3):
    """Keep-segments that remove long pauses between spoken words. Returns None when nothing worth cutting (or no speech)."""
    if len(words) < 3:
        return None
    segs = []; seg_start = max(0.0, words[0]["start"] - pad) if words[0]["start"] > 0.8 else 0.0
    for a, b in zip(words, words[1:]):
        if b["start"] - a["end"] > gap and (b["start"] - pad) - (a["end"] + pad) >= min_cut:
            segs.append((seg_start, min(dur, a["end"] + pad))); seg_start = max(0.0, b["start"] - pad)
    last_end = words[-1]["end"]
    segs.append((seg_start, min(dur, last_end + 0.4) if dur - last_end > 1.2 else dur))
    segs = [(a, b) for a, b in segs if b - a > 0.2]
    removed = dur - sum(b - a for a, b in segs)
    return segs if removed >= min_cut and segs else None


def retime(words, segs):
    """Map word times from the original clip onto the trimmed timeline; drop words that fall in removed gaps."""
    out = []; offset = 0.0
    for a, b in segs:
        for w in words:
            if w["start"] >= a - 1e-6 and w["end"] <= b + 0.15:
                out.append({"w": w["w"], "start": w["start"] - a + offset, "end": min(w["end"], b) - a + offset})
        offset += b - a
    return out


def build_ass(words, hook, watermark, duration, style=None):
    st = sanitize_style(style)
    accent = _bgr(st["accent"]); n = st["words_per_chunk"]
    align, marginv = (2, 430) if st["caption_position"] == "bottom" else (5, 0)
    head = f"""[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0

[V4+ Styles]
Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding
Style: Cap,DejaVu Sans,{st['caption_size']},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,7,0,{align},70,70,{marginv},1
Style: Hook,DejaVu Sans,74,&H0000E5FF,&H0000E5FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,7,0,8,70,70,250,1
Style: Mark,DejaVu Sans,38,&H99FFFFFF,&H99FFFFFF,&H99000000,&H00000000,-1,0,0,0,100,100,0,0,1,3,0,3,50,50,70,1

[Events]
Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
"""
    ev = []
    if hook and hook.strip():
        ev.append(f"Dialogue: 1,{_ts(0)},{_ts(min(2.8, duration))},Hook,,0,0,0,,{{\\fad(120,250)}}{_esc(hook).upper()}")
    if watermark and watermark.strip():
        ev.append(f"Dialogue: 0,{_ts(0)},{_ts(duration)},Mark,,0,0,0,,{_esc(watermark)}")
    for i in range(0, len(words), n):
        chunk = words[i:i + n]
        for j, w in enumerate(chunk):
            start = w["start"]
            nxt = chunk[j + 1]["start"] if j + 1 < len(chunk) else (words[i + n]["start"] if i + n < len(words) else w["end"] + 0.4)
            end = min(nxt, w["end"] + 0.6)
            if end <= start:
                end = start + 0.15
            parts = []
            for k, x in enumerate(chunk):
                t = _esc(x["w"]).upper()
                parts.append(f"{{\\1c{accent}\\fscx112\\fscy112}}{t}{{\\r}}" if k == j else t)
            ev.append(f"Dialogue: 0,{_ts(start)},{_ts(end)},Cap,,0,0,0,,{' '.join(parts)}")
    return head + "\n".join(ev) + "\n"


_model = None


def transcribe(wav, model_name):
    global _model
    from faster_whisper import WhisperModel  # imported here so tests can run without it
    if _model is None:
        _model = WhisperModel(model_name, device="cpu", compute_type="int8")
    segs, info = _model.transcribe(wav, word_timestamps=True, vad_filter=True)
    words = [{"w": w.word.strip(), "start": w.start, "end": w.end} for s in segs for w in (s.words or []) if w.word.strip()]
    return words, info.language


BEAT_CONFIDENCE = 2.0
TRANSITIONS = {"fade", "fadeblack", "dissolve", "slideleft", "slideright", "wipeleft", "circleopen", "pixelize", "radial", "smoothleft"}


def beat_info(path, max_seconds=180):
    """Estimate the beat period (seconds) and first-beat offset of a music file. Returns None if no steady beat is found."""
    import numpy as np
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-t", str(max_seconds), "-ac", "1", "-ar", "11025", "-f", "f32le", "-"], capture_output=True).stdout
    x = np.frombuffer(raw, dtype=np.float32)
    hop = 256; n = len(x) // hop
    if n < 200:
        return None
    env = np.sqrt((x[: n * hop].reshape(n, hop) ** 2).mean(1)); fps = 11025.0 / hop
    onset = np.maximum(0, np.diff(env)); onset = np.maximum(0, onset - np.convolve(onset, np.ones(21) / 21, mode="same"))
    if onset.max() <= 0:
        return None
    ac = np.correlate(onset, onset, "full")[len(onset) - 1:]
    best_lag, best_val = None, 0.0
    for bpm in range(70, 161):
        lag = int(round(fps * 60 / bpm)); val = ac[lag] * math.exp(-0.5 * (math.log2(bpm / 115.0) / 0.6) ** 2)
        if val > best_val:
            best_lag, best_val = lag, val
    if best_lag is None:
        return None
    times = np.arange(len(onset)) / fps; p0 = best_lag / fps
    def score(p, off):
        grid = np.arange(off, times[-1], p)
        return float(np.interp(grid, times, onset).sum()) / max(len(grid), 1)
    best = (-1.0, p0, 0.0)
    for p in np.linspace(p0 * 0.96, p0 * 1.04, 81):
        for off in np.linspace(0, p, 40, endpoint=False):
            sc = score(p, off)
            if sc > best[0]:
                best = (sc, p, off)
    baseline = float(onset.mean())
    if best[0] < baseline * BEAT_CONFIDENCE:
        return None
    # onset detection reports slightly early (one analysis frame plus half a window); correct for it
    off = (best[2] + 1.5 * hop / 11025.0) % best[1]
    return float(best[1]), float(off)


def render(src, start, dur, out, workdir, ass_name, style=None, zoom=True, segments=None, force_audio=False, beat=None, time_shift=0.0):
    """Cut src at [start, start+dur] (optionally keeping only `segments`), convert to 1080x1920, grade, caption, normalise loudness."""
    st = sanitize_style(style); audio = has_audio(src)
    pulse = ""
    if beat:
        per, off = beat
        pulse = f"+0.04*exp(-9*mod(on/30+{time_shift:.3f}+{per * 1000:.3f}-{off:.3f},{per:.4f}))"
    if (zoom and st["zoom_max"] > 1.0) or pulse:
        step = ((st["zoom_max"] - 1.0) / 300.0) if (zoom and st["zoom_max"] > 1.0) else 0.0
        zmax = st["zoom_max"] if step else 1.0
        chain = ["fps=30", "scale=1620:2880:force_original_aspect_ratio=increase", "crop=1620:2880",
                 f"zoompan=z='min(1+{step:.6f}*on,{zmax:.3f}){pulse}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1080x1920:fps=30"]
    else:
        chain = ["fps=30", "scale=1080:1920:force_original_aspect_ratio=increase", "crop=1080:1920"]
    chain += [f"eq=contrast={st['contrast']:.3f}:saturation={st['saturation']:.3f}:brightness=0.01", "unsharp=5:5:0.5"]
    if ass_name:
        chain.append(f"ass={ass_name}")
    chain.append("format=yuv420p")
    cmd = ["ffmpeg", "-y", "-ss", f"{start:.3f}", "-t", f"{dur:.3f}", "-i", src]
    silent = (not audio) and force_audio
    if silent:
        cmd += ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo"]
    if segments:
        parts, labels = [], []
        for i, (a, b) in enumerate(segments):
            parts.append(f"[0:v]trim=start={a:.3f}:end={b:.3f},setpts=PTS-STARTPTS[v{i}]")
            if audio:
                parts.append(f"[0:a]atrim=start={a:.3f}:end={b:.3f},asetpts=PTS-STARTPTS[a{i}]")
                labels.append(f"[v{i}][a{i}]")
            else:
                labels.append(f"[v{i}]")
        parts.append("".join(labels) + f"concat=n={len(segments)}:v=1:a={1 if audio else 0}[vc]" + ("[ac]" if audio else ""))
        parts.append(f"[vc]{','.join(chain)}[vout]")
        if audio:
            parts.append("[ac]loudnorm=I=-16:TP=-1.5:LRA=11[aout]")
        cmd += ["-filter_complex", ";".join(parts), "-map", "[vout]"]
        cmd += ["-map", "[aout]"] if audio else (["-map", "1:a:0", "-shortest"] if silent else ["-an"])
    else:
        cmd += ["-vf", ",".join(chain)]
        if audio:
            cmd += ["-af", "loudnorm=I=-16:TP=-1.5:LRA=11"]
        elif silent:
            cmd += ["-map", "0:v:0", "-map", "1:a:0", "-shortest"]
        else:
            cmd += ["-an"]
    cmd += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-maxrate", "8M", "-bufsize", "16M", "-r", "30"]
    if audio or silent:
        cmd += ["-c:a", "aac", "-b:a", "128k"]
    cmd += ["-movflags", "+faststart", out]
    run(cmd, cwd=workdir)


def join(paths, durs, out, workdir, fade=0.35, transition="fade"):
    """Crossfade several finished segments (each must have audio) into one Reel."""
    if len(paths) == 1:
        shutil.copy(paths[0], out); return
    cmd = ["ffmpeg", "-y"]
    for p in paths:
        cmd += ["-i", p]
    parts, vprev, aprev, acc = [], "[0:v]", "[0:a]", durs[0]
    for i in range(1, len(paths)):
        parts.append(f"{vprev}[{i}:v]xfade=transition={transition if transition in TRANSITIONS else "fade"}:duration={fade}:offset={acc - fade:.3f}[v{i}]")
        parts.append(f"{aprev}[{i}:a]acrossfade=d={fade}[a{i}]")
        vprev, aprev, acc = f"[v{i}]", f"[a{i}]", acc + durs[i] - fade
    cmd += ["-filter_complex", ";".join(parts), "-map", vprev, "-map", aprev, "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-maxrate", "8M", "-bufsize", "16M", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out]
    run(cmd, cwd=workdir)


def add_audio(src, out, dur, workdir, music=None, sfx=None):
    """Mix a music bed (ducked under speech) and/or a short sound effect into a finished Reel."""
    speech = has_audio(src)
    cmd = ["ffmpeg", "-y", "-i", src]; idx = 1; mi = si = None
    if music:
        cmd += ["-stream_loop", "-1", "-i", music]; mi = idx; idx += 1
    if sfx:
        cmd += ["-i", sfx]; si = idx
    parts, mix = [], []
    if speech:
        if music:
            parts.append("[0:a]asplit=2[sp][sc]")
        else:
            parts.append("[0:a]anull[sp]")
        mix.append("[sp]")
    if music:
        parts.append(f"[{mi}:a]atrim=0:{dur:.3f},asetpts=PTS-STARTPTS,loudnorm=I={'-26' if speech else '-18'}:TP=-2:LRA=7,afade=t=out:st={max(dur - 1.5, 0):.3f}:d=1.5[m0]")
        if speech:
            parts.append("[m0][sc]sidechaincompress=threshold=0.03:ratio=10:attack=20:release=400[md]"); mix.append("[md]")
        else:
            mix.append("[m0]")
    if sfx:
        parts.append(f"[{si}:a]atrim=0:3,asetpts=PTS-STARTPTS,volume=0.8[fx]"); mix.append("[fx]")
    if len(mix) == 1:
        parts.append(f"{mix[0]}anull[aout]")
    else:
        parts.append("".join(mix) + f"amix=inputs={len(mix)}:duration=first:normalize=0,alimiter=limit=0.95[aout]")
    cmd += ["-filter_complex", ";".join(parts), "-map", "0:v", "-map", "[aout]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-t", f"{dur:.3f}", "-movflags", "+faststart", out]
    run(cmd, cwd=workdir)
