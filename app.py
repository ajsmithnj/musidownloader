from flask import Flask, render_template, request, jsonify, send_file
from flask_cors import CORS
import yt_dlp
import os
import threading
import uuid
import json
import re
from pathlib import Path
from datetime import datetime

app = Flask(__name__)
CORS(app)

DOWNLOAD_DIR = Path("downloads")
DOWNLOAD_DIR.mkdir(exist_ok=True)

HISTORY_FILE = Path("history.json")
AUDIO_EXTS = ["mp3", "flac", "m4a", "ogg", "opus"]

download_jobs = {}

# ── History ─────────────────────────────────────────────────────────────────

def load_history():
    if HISTORY_FILE.exists():
        try:
            return json.loads(HISTORY_FILE.read_text(encoding="utf-8"))
        except Exception:
            return []
    return []

def save_history(history):
    HISTORY_FILE.write_text(
        json.dumps(history, ensure_ascii=False, indent=2), encoding="utf-8"
    )

def append_history(entry):
    history = load_history()
    history.insert(0, entry)
    save_history(history[:500])

# ── Helpers ──────────────────────────────────────────────────────────────────

def format_duration(seconds):
    if not seconds:
        return "0:00"
    minutes = int(seconds) // 60
    secs = int(seconds) % 60
    return f"{minutes}:{secs:02d}"


def search_youtube(query, max_results=12):
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": True,
        "default_search": "ytsearch",
    }
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        results = ydl.extract_info(f"ytsearch{max_results}:{query}", download=False)
        tracks = []
        for entry in results.get("entries", []):
            if not entry:
                continue
            vid_id = entry.get("id", "")
            tracks.append({
                "id": vid_id,
                "title": entry.get("title", "Unknown"),
                "duration": format_duration(entry.get("duration")),
                "duration_raw": entry.get("duration", 0),
                "thumbnail": f"https://img.youtube.com/vi/{vid_id}/mqdefault.jpg",
                "url": f"https://www.youtube.com/watch?v={vid_id}",
                "uploader": entry.get("uploader", "Unknown Artist"),
                "view_count": entry.get("view_count", 0),
            })
        return tracks


def get_url_info(url):
    flat_opts = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": "in_playlist",
        "ignoreerrors": True,
    }
    with yt_dlp.YoutubeDL(flat_opts) as ydl:
        info = ydl.extract_info(url, download=False)
        if info.get("_type") == "playlist":
            entries = []
            for entry in info.get("entries", []) or []:
                if not entry:
                    continue
                vid_id = entry.get("id", "")
                entries.append({
                    "id": vid_id,
                    "title": entry.get("title", "Unknown"),
                    "duration": format_duration(entry.get("duration")),
                    "thumbnail": f"https://img.youtube.com/vi/{vid_id}/mqdefault.jpg",
                    "url": f"https://www.youtube.com/watch?v={vid_id}",
                    "uploader": entry.get("uploader", "Unknown Artist"),
                })
            return {
                "type": "playlist",
                "title": info.get("title", "Playlist"),
                "count": len(entries),
                "entries": entries,
            }
        else:
            vid_id = info.get("id", "")
            return {
                "type": "single",
                "id": vid_id,
                "title": info.get("title", "Unknown"),
                "duration": format_duration(info.get("duration")),
                "thumbnail": info.get("thumbnail") or f"https://img.youtube.com/vi/{vid_id}/mqdefault.jpg",
                "url": url,
                "uploader": info.get("uploader", "Unknown Artist"),
            }


def embed_tags_mutagen(filepath, title, uploader, thumbnail_url):
    """Use mutagen to embed ID3 tags + album art into MP3."""
    try:
        import urllib.request
        from mutagen.id3 import ID3, TIT2, TPE1, TALB, APIC
        from mutagen.id3 import error as ID3Error

        try:
            tags = ID3(str(filepath))
        except ID3Error:
            tags = ID3()

        tags["TIT2"] = TIT2(encoding=3, text=title)
        tags["TPE1"] = TPE1(encoding=3, text=uploader)
        tags["TALB"] = TALB(encoding=3, text=uploader)

        if thumbnail_url:
            try:
                req = urllib.request.Request(
                    thumbnail_url,
                    headers={"User-Agent": "Mozilla/5.0"}
                )
                with urllib.request.urlopen(req, timeout=8) as r:
                    img_data = r.read()
                tags["APIC"] = APIC(
                    encoding=3,
                    mime="image/jpeg",
                    type=3,
                    desc="Cover",
                    data=img_data,
                )
            except Exception:
                pass

        tags.save(str(filepath), v2_version=3)
    except Exception:
        pass  # mutagen is best-effort


def run_download(url, job_id, quality="192", fmt="mp3"):
    download_jobs[job_id]["status"] = "downloading"

    def hook(d):
        if d["status"] == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate", 0)
            done = d.get("downloaded_bytes", 0)
            pct = int(done / total * 90) if total > 0 else 0
            download_jobs[job_id]["progress"] = pct
            speed = d.get("speed", 0)
            download_jobs[job_id]["speed"] = round((speed or 0) / 1024, 1)
        elif d["status"] == "finished":
            download_jobs[job_id]["progress"] = 95
            download_jobs[job_id]["status"] = "converting"

    # Quality for lossless formats is irrelevant
    q_str = str(quality) if fmt not in ("flac",) else "0"

    postprocessors = [
        {
            "key": "FFmpegExtractAudio",
            "preferredcodec": fmt,
            "preferredquality": q_str,
        },
        {"key": "FFmpegMetadata", "add_metadata": True},
    ]
    # EmbedThumbnail supported on mp3 + m4a via ffmpeg
    if fmt in ("mp3", "m4a"):
        postprocessors.append({"key": "EmbedThumbnail", "already_have_thumbnail": False})

    ydl_opts = {
        "format": "bestaudio[ext=webm]/bestaudio[ext=m4a]/bestaudio/best[height<=720]/best",
        "outtmpl": str(DOWNLOAD_DIR / "%(title)s.%(ext)s"),
        "postprocessors": postprocessors,
        "progress_hooks": [hook],
        "quiet": True,
        "no_warnings": True,
        "ignoreerrors": False,
        "skip_unavailable_fragments": True,
        "writethumbnail": fmt in ("mp3", "m4a"),
    }

    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=True)
            title = info.get("title", "Unknown")
            uploader = info.get("uploader", "Unknown Artist")
            thumbnail = info.get("thumbnail") or download_jobs[job_id].get("thumbnail", "")

            # Resolve actual output filename
            raw_stem = Path(ydl.prepare_filename(info)).stem
            filename = f"{raw_stem}.{fmt}"
            actual_fmt = fmt
            if not (DOWNLOAD_DIR / filename).exists():
                for ext in AUDIO_EXTS:
                    candidate = DOWNLOAD_DIR / f"{raw_stem}.{ext}"
                    if candidate.exists():
                        filename = candidate.name
                        actual_fmt = ext
                        break

            # Extra mutagen tagging for MP3 (ensures clean ID3 + album art)
            if actual_fmt == "mp3":
                embed_tags_mutagen(DOWNLOAD_DIR / filename, title, uploader, thumbnail)

            download_jobs[job_id]["status"] = "done"
            download_jobs[job_id]["progress"] = 100
            download_jobs[job_id]["filename"] = filename
            download_jobs[job_id]["title"] = title
            download_jobs[job_id]["format"] = actual_fmt

            # Persist to history
            append_history({
                "id": job_id,
                "title": title,
                "uploader": uploader,
                "url": url,
                "thumbnail": thumbnail,
                "format": actual_fmt,
                "quality": quality if actual_fmt != "flac" else "lossless",
                "filename": filename,
                "downloaded_at": datetime.now().isoformat(),
            })

    except Exception as e:
        download_jobs[job_id]["status"] = "error"
        download_jobs[job_id]["error"] = str(e)


# ── Routes ───────────────────────────────────────────────────────────────────

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/search")
def api_search():
    q = request.args.get("q", "").strip()
    if not q:
        return jsonify({"error": "No query"}), 400
    try:
        results = search_youtube(q)
        return jsonify({"results": results, "query": q})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/info")
def api_info():
    url = request.args.get("url", "").strip()
    if not url:
        return jsonify({"error": "No URL"}), 400
    try:
        info = get_url_info(url)
        return jsonify(info)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/download", methods=["POST"])
def api_download():
    data = request.json or {}
    url = data.get("url", "").strip()
    title = data.get("title", "Unknown")
    thumbnail = data.get("thumbnail", "")
    quality = str(data.get("quality", "192"))
    fmt = data.get("format", "mp3").lower()
    if fmt not in ("mp3", "flac", "m4a", "ogg"):
        fmt = "mp3"
    if quality not in ("128", "192", "320"):
        quality = "192"
    if not url:
        return jsonify({"error": "No URL"}), 400

    job_id = str(uuid.uuid4())
    download_jobs[job_id] = {
        "status": "queued",
        "progress": 0,
        "url": url,
        "title": title,
        "thumbnail": thumbnail,
        "filename": "",
        "speed": 0,
        "format": fmt,
        "quality": quality,
    }
    t = threading.Thread(target=run_download, args=(url, job_id, quality, fmt), daemon=True)
    t.start()
    return jsonify({"job_id": job_id})


@app.route("/api/progress/<job_id>")
def api_progress(job_id):
    job = download_jobs.get(job_id)
    if not job:
        return jsonify({"status": "not_found"}), 404
    return jsonify(job)


@app.route("/api/jobs")
def api_jobs():
    return jsonify({"jobs": list(download_jobs.values())})


@app.route("/api/library")
def api_library():
    files = []
    for ext in AUDIO_EXTS:
        for f in DOWNLOAD_DIR.glob(f"*.{ext}"):
            size_mb = round(f.stat().st_size / (1024 * 1024), 2)
            files.append({
                "name": f.name,
                "size_mb": size_mb,
                "stem": f.stem,
                "ext": ext,
                "mtime": f.stat().st_mtime,
            })
    files.sort(key=lambda x: x["mtime"], reverse=True)
    for f in files:
        del f["mtime"]
    return jsonify({"files": files, "count": len(files)})


@app.route("/api/check-duplicate")
def api_check_duplicate():
    title = request.args.get("title", "").strip().lower()
    if not title:
        return jsonify({"duplicate": False})
    for ext in AUDIO_EXTS:
        for f in DOWNLOAD_DIR.glob(f"*.{ext}"):
            stem_lower = f.stem.lower()
            if title in stem_lower or stem_lower in title:
                return jsonify({"duplicate": True, "filename": f.name})
    return jsonify({"duplicate": False})


@app.route("/api/history")
def api_history():
    history = load_history()
    return jsonify({"history": history[:100]})


@app.route("/api/stream/<path:filename>")
def api_stream(filename):
    filepath = DOWNLOAD_DIR / filename
    if not filepath.exists():
        return jsonify({"error": "Not found"}), 404
    ext = filepath.suffix.lower()
    mime_map = {
        ".mp3": "audio/mpeg",
        ".flac": "audio/flac",
        ".m4a": "audio/mp4",
        ".ogg": "audio/ogg",
        ".opus": "audio/ogg",
    }
    return send_file(filepath, mimetype=mime_map.get(ext, "audio/mpeg"))


@app.route("/api/file/<path:filename>")
def api_file(filename):
    filepath = DOWNLOAD_DIR / filename
    if not filepath.exists():
        return jsonify({"error": "Not found"}), 404
    return send_file(filepath, as_attachment=True, download_name=filename)


@app.route("/api/delete/<path:filename>", methods=["DELETE"])
def api_delete(filename):
    filepath = DOWNLOAD_DIR / filename
    if filepath.exists():
        filepath.unlink()
        return jsonify({"success": True})
    return jsonify({"error": "Not found"}), 404


@app.route("/api/stats")
def api_stats():
    files = []
    for ext in AUDIO_EXTS:
        files.extend(DOWNLOAD_DIR.glob(f"*.{ext}"))
    total_size = sum(f.stat().st_size for f in files) / (1024 * 1024)
    active = sum(1 for j in download_jobs.values() if j["status"] in ("downloading", "converting", "queued"))
    done = sum(1 for j in download_jobs.values() if j["status"] == "done")
    return jsonify({
        "library_count": len(files),
        "total_size_mb": round(total_size, 1),
        "active_downloads": active,
        "completed_downloads": done,
    })


if __name__ == "__main__":
    app.run(debug=True, host="127.0.0.1", port=5000)
