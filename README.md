# 🎵 WavVault — Music Downloader

A sleek, music downloader dashboard. Search YouTube, download MP3s, manage your library, and play tracks — all from localhost.

---

## ⚙️ Requirements

- **Python 3.8+**
- **FFmpeg** (required for MP3 conversion)

### Install FFmpeg

**Windows:**
1. Download from https://ffmpeg.org/download.html (get the "Windows builds" from gyan.dev)
2. Extract and add the `bin/` folder to your system PATH
3. Or use: `winget install ffmpeg`

**macOS:**
```bash
brew install ffmpeg
```

**Linux (Ubuntu/Debian):**
```bash
sudo apt install ffmpeg
```

---

## 🚀 Setup & Launch

```bash
# 1. Install Python dependencies
pip install -r requirements.txt

# 2. Run the app
python app.py
```

3. Open your browser: **http://127.0.0.1:5000**

---

## ✨ Features

- 🔍 **Search** — Search YouTube for any song, artist, or album (no API key needed)
- ⬇️ **Download** — Download as high-quality MP3 (192kbps)
- 📋 **Playlist support** — Paste any YouTube playlist URL and download all tracks
- 🎵 **Built-in player** — Play downloaded tracks directly in the browser
- 📚 **Library** — Browse, play, download, or delete your saved tracks
- 📊 **Dashboard** — Stats, quick search, recent tracks
- 🔄 **Live progress** — Real-time download progress with speed indicator

---

## 📁 Structure

```
wavvault/
├── app.py              # Flask backend
├── requirements.txt
├── templates/
│   └── index.html      # Main UI
├── static/
│   ├── css/style.css
│   └── js/app.js
└── downloads/          # Your MP3 files (auto-created)
```

---

## ❓ FAQ

**Why do I need FFmpeg?**
yt-dlp downloads audio in the best available format (often .webm or .m4a) and FFmpeg converts it to MP3.

**Is this legal?**
Downloading copyrighted content may violate YouTube's terms of service and copyright law. Only download content you have the right to download (public domain, Creative Commons, your own content, etc.).

**Can I use Spotify links?**
No — yt-dlp does not support Spotify audio download. However, searching by song name will find it on YouTube.
