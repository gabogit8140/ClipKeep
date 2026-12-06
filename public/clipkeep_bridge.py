#!/usr/bin/env python3
"""
Clipkeep Local Bridge for a-Shell mini (iPhone / iPad)

Runs yt-dlp locally on your iPhone or iPad inside a-Shell mini and serves
private loopback-only requests (http://127.0.0.1:8787) to the Clipkeep
GitHub Pages PWA.

One-time setup inside a-Shell mini:
  pip install --upgrade yt-dlp
  python3 clipkeep_bridge.py
"""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, quote, urljoin
import importlib
import ipaddress
import json
import mimetypes
import os
import re
import runpy
import shutil
import site
import socket
import sys
import tempfile
import urllib.error
import urllib.request


def ensure_yt_dlp():
    try:
        import yt_dlp  # type: ignore
        return yt_dlp
    except ImportError:
        pass

    print("Installing yt-dlp in a-Shell mini (first time only)...", flush=True)
    original_argv = sys.argv[:]
    installed = False
    for pip_args in (
        ["pip", "install", "--no-deps", "-U", "yt-dlp"],
        ["pip", "install", "-U", "yt-dlp"],
    ):
        try:
            sys.argv = pip_args
            runpy.run_module("pip", run_name="__main__")
            installed = True
            break
        except SystemExit as exc:
            if exc.code in (0, None):
                installed = True
                break
        except Exception as exc:
            print(f"pip attempt failed ({exc}), trying fallback...", flush=True)
        finally:
            sys.argv = original_argv

    user_site = site.getusersitepackages()
    if user_site and os.path.isdir(user_site) and user_site not in sys.path:
        site.addsitedir(user_site)
    importlib.invalidate_caches()

    try:
        import yt_dlp  # type: ignore
        return yt_dlp
    except ImportError:
        if not installed:
            raise SystemExit(
                "Could not auto-install yt-dlp.\n"
                "Run these two commands separately in a-Shell mini:\n"
                "  pip install --no-deps -U yt-dlp\n"
                "  python3 clipkeep_bridge.py"
            )
        raise


yt_dlp = ensure_yt_dlp()

HOST = "127.0.0.1"
PORT = 8787
MAX_FILESIZE_BYTES = 250 * 1024 * 1024
FORMAT_ID_RE = re.compile(r"^[a-zA-Z0-9+_.-]{1,64}$")
ALLOWED_ORIGIN_RE = re.compile(
    r"^https://[a-z0-9-]+\.github\.io$|"
    r"^http://(localhost|127\.0\.0\.1)(:\d+)?$"
)


def is_origin_allowed(origin: str | None) -> bool:
    if not origin:
        return False
    return bool(ALLOWED_ORIGIN_RE.match(origin))


def validate_public_url(raw_url: str) -> str:
    if not isinstance(raw_url, str):
        raise ValueError("Please provide a valid media URL.")
    trimmed = raw_url.strip()
    if not trimmed or len(trimmed) > 2048:
        raise ValueError("Media URL must be between 1 and 2048 characters.")
    parsed = urlparse(trimmed)
    if parsed.scheme not in ("http", "https"):
        raise ValueError("Only http:// and https:// URLs are supported.")
    if parsed.username or parsed.password:
        raise ValueError("URLs with embedded credentials are not allowed.")
    host = (parsed.hostname or "").lower()
    if (
        not host
        or host == "localhost"
        or host.endswith(".localhost")
        or host.endswith(".local")
        or host.endswith(".internal")
        or host in ("metadata.google.internal", "metadata")
    ):
        raise ValueError("Local or internal network addresses are not permitted.")
    try:
        infos = socket.getaddrinfo(host, None)
    except OSError:
        raise ValueError("Could not resolve hostname.")
    for info in infos:
        ip_str = info[4][0]
        ip = ipaddress.ip_address(ip_str)
        if getattr(ip, "ipv4_mapped", None) is not None:
            ip = ip.ipv4_mapped
        if (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_unspecified
        ):
            raise ValueError("Restricted network address is not permitted.")
    return trimmed


def format_duration(seconds) -> str:
    if not isinstance(seconds, (int, float)) or seconds < 0:
        return "0:00"
    total = int(round(seconds))
    h, rem = divmod(total, 3600)
    m, s = divmod(rem, 60)
    if h > 0:
        return f"{h}:{m:02d}:{s:02d}"
    return f"{m}:{s:02d}"


def sanitize_filename(title: str, ext: str) -> str:
    clean = re.sub(r"[^\x20-\x7E]", "", title or "")
    clean = re.sub(r'[\\/:*?"<>|]', "", clean)
    clean = re.sub(r"\s+", " ", clean).strip()[:96]
    safe_ext = re.sub(r"[^a-zA-Z0-9]", "", ext or "").lower() or "mp4"
    return f"{clean or 'clipkeep-media'}.{safe_ext}"


def mime_for_ext(ext: str, mode: str) -> str:
    table = {
        "mp4": "video/mp4",
        "m4v": "video/mp4",
        "mov": "video/quicktime",
        "webm": "audio/webm" if mode == "audio" else "video/webm",
        "m4a": "audio/mp4",
        "mp3": "audio/mpeg",
        "aac": "audio/aac",
        "ogg": "audio/ogg",
        "opus": "audio/opus",
        "wav": "audio/wav",
    }
    return table.get(ext.lower()) or mimetypes.guess_type(f"a.{ext}")[0] or (
        "audio/mp4" if mode == "audio" else "video/mp4"
    )


def normalize_inspection(info: dict, original_url: str) -> dict:
    raw_formats = info.get("formats") or []
    mapped = []

    for fmt in raw_formats:
        fmt_id = fmt.get("format_id")
        if not fmt_id or not FORMAT_ID_RE.match(str(fmt_id)) or fmt.get("ext") == "mhtml":
            continue
        vcodec = fmt.get("vcodec") or "none"
        acodec = fmt.get("acodec") or "none"
        has_video = vcodec != "none"
        has_audio = acodec != "none"
        ext = str(fmt.get("ext") or "mp4").lower()
        height = fmt.get("height")
        if isinstance(height, int) and height > 0:
            resolution = f"{height}p"
        elif fmt.get("resolution") and fmt.get("resolution") != "audio only":
            resolution = str(fmt.get("resolution"))
        else:
            resolution = "Video" if has_video else "Audio"

        tbr_raw = fmt.get("tbr") or fmt.get("abr")
        tbr = int(round(tbr_raw)) if isinstance(tbr_raw, (int, float)) else None
        filesize = fmt.get("filesize") or fmt.get("filesize_approx")
        fps_raw = fmt.get("fps")
        fps = int(round(fps_raw)) if isinstance(fps_raw, (int, float)) else None

        url_val = fmt.get("url")
        proto = str(fmt.get("protocol") or "")
        direct_url = (
            url_val
            if isinstance(url_val, str)
            and url_val.startswith(("https://", "http://"))
            and "mhtml" not in proto
            else None
        )

        if has_video:
            fps_note = f" {fps}fps" if fps and fps >= 48 else ""
            audio_note = "" if has_audio else " (video + best audio)"
            label = f"{resolution} {ext.upper()}{fps_note}{audio_note}"
        else:
            tbr_note = f" · {tbr} kbps" if tbr else ""
            label = f"{ext.upper()} Audio{tbr_note}"

        mapped.append(
            {
                "formatId": str(fmt_id),
                "ext": ext,
                "resolution": resolution,
                "fps": fps,
                "vcodec": str(vcodec),
                "acodec": str(acodec),
                "filesize": filesize if isinstance(filesize, (int, float)) else None,
                "tbr": tbr,
                "directUrl": direct_url,
                "hasVideo": has_video,
                "hasAudio": has_audio,
                "isProgressive": has_video and has_audio,
                "label": label,
            }
        )

    def height_key(item):
        m = re.match(r"(\d+)", item["resolution"])
        return int(m.group(1)) if m else 0

    video_sorted = sorted(
        [f for f in mapped if f["hasVideo"]],
        key=lambda f: (
            height_key(f),
            1 if f["isProgressive"] else 0,
            1 if f["ext"] == "mp4" else 0,
            f["tbr"] or 0,
        ),
        reverse=True,
    )
    seen_v, video_formats = set(), []
    for f in video_sorted:
        k = (f["resolution"], f["ext"], f["isProgressive"])
        if k not in seen_v and len(video_formats) < 8:
            seen_v.add(k)
            video_formats.append(f)

    audio_sorted = sorted(
        [f for f in mapped if not f["hasVideo"] and f["hasAudio"]],
        key=lambda f: (1 if f["ext"] in ("m4a", "mp3", "aac") else 0, f["tbr"] or 0),
        reverse=True,
    )
    seen_a, audio_formats = set(), []
    for f in audio_sorted:
        k = (f["ext"], f["tbr"] or 0)
        if k not in seen_a and len(audio_formats) < 6:
            seen_a.add(k)
            audio_formats.append(f)

    direct_video_url = (
        next((f["directUrl"] for f in video_formats if f["isProgressive"] and f["ext"] == "mp4" and f["directUrl"]), None)
        or next((f["directUrl"] for f in video_formats if f["isProgressive"] and f["directUrl"]), None)
        or next((f["directUrl"] for f in video_formats if f["directUrl"]), None)
        or (info.get("url") if isinstance(info.get("url"), str) and info["url"].startswith("http") else None)
    )
    direct_audio_url = (
        next((f["directUrl"] for f in audio_formats if f["ext"] in ("m4a", "mp3") and f["directUrl"]), None)
        or next((f["directUrl"] for f in audio_formats if f["directUrl"]), None)
        or direct_video_url
    )

    duration = info.get("duration") if isinstance(info.get("duration"), (int, float)) else None
    thumb = info.get("thumbnail") if isinstance(info.get("thumbnail"), str) and info["thumbnail"].startswith("http") else None

    return {
        "id": str(info.get("id") or "media"),
        "title": str(info.get("title") or "Untitled Media").strip(),
        "uploader": str(info.get("uploader") or info.get("channel") or info.get("extractor_key") or "Unknown Creator"),
        "duration": duration,
        "durationString": str(info.get("duration_string") or format_duration(duration)),
        "thumbnail": thumb,
        "extractor": str(info.get("extractor_key") or info.get("extractor") or "Web"),
        "webpageUrl": str(info.get("webpage_url") or original_url),
        "uploadDate": info.get("upload_date") if isinstance(info.get("upload_date"), str) else None,
        "viewCount": info.get("view_count") if isinstance(info.get("view_count"), int) else None,
        "description": str(info.get("description") or "").strip()[:320],
        "directVideoUrl": direct_video_url,
        "directAudioUrl": direct_audio_url,
        "videoFormats": video_formats,
        "audioFormats": audio_formats,
    }


def download_media(url: str, mode: str, format_id: str | None, audio_format: str):
    job_dir = tempfile.mkdtemp(prefix="clipkeep-")
    has_ffmpeg = shutil.which("ffmpeg") is not None
    opts: dict = {
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "outtmpl": os.path.join(job_dir, "media.%(ext)s"),
        "max_filesize": MAX_FILESIZE_BYTES,
        "socket_timeout": 20,
        "retries": 2,
    }

    if mode == "audio":
        target_ext = "mp3" if audio_format == "mp3" else "m4a"
        opts["format"] = format_id if format_id else "bestaudio[ext=m4a]/bestaudio/best"
        if has_ffmpeg:
            opts["postprocessors"] = [
                {
                    "key": "FFmpegExtractAudio",
                    "preferredcodec": target_ext,
                    "preferredquality": "0",
                }
            ]
    else:
        if format_id:
            opts["format"] = f"{format_id}+bestaudio[ext=m4a]/{format_id}+bestaudio/{format_id}"
        else:
            opts["format"] = (
                "bestvideo[vcodec^=avc1][height<=1080]+bestaudio[ext=m4a]/"
                "best[ext=mp4][height<=1080]/bestvideo[height<=1080]+bestaudio/best"
            )
        if has_ffmpeg:
            opts["merge_output_format"] = "mp4"

    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            ydl.download([url])
        files = [f for f in os.listdir(job_dir) if not f.endswith((".part", ".ytdl"))]
        if not files:
            raise RuntimeError("yt-dlp finished without creating a media file.")
        file_path = os.path.realpath(os.path.join(job_dir, files[0]))
        if not file_path.startswith(os.path.realpath(job_dir) + os.sep):
            raise RuntimeError("Output path verification failed.")
        size = os.path.getsize(file_path)
        if size <= 0 or size > MAX_FILESIZE_BYTES:
            raise RuntimeError("File exceeded the 250 MB limit or was empty.")
        ext = os.path.splitext(file_path)[1].lstrip(".").lower() or ("m4a" if mode == "audio" else "mp4")
        return job_dir, file_path, ext, mime_for_ext(ext, mode), size
    except Exception:
        shutil.rmtree(job_dir, ignore_errors=True)
        raise


class ClipkeepBridgeHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        print(f"[Clipkeep a-Shell] {self.command} {self.path}")

    def _send_cors(self):
        origin = self.headers.get("Origin")
        if is_origin_allowed(origin):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header(
                "Access-Control-Expose-Headers",
                "X-Media-Filename, X-Media-Ext, X-Media-Mime, Content-Length",
            )

    def _send_json(self, status: int, payload: dict):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self._send_cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length") or "0")
        if length <= 0 or length > 1_000_000:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def do_OPTIONS(self):
        self.send_response(204)
        self._send_cors()
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/health":
            self._send_json(
                200,
                {
                    "ok": True,
                    "runtime": "a-Shell mini",
                    "ytdlpVersion": getattr(yt_dlp.version, "__version__", "installed"),
                    "ffmpegAvailable": shutil.which("ffmpeg") is not None,
                },
            )
            return

        if parsed.path == "/api/thumbnail":
            qs = parse_qs(parsed.query)
            raw_url = (qs.get("url") or [""])[0]
            try:
                class _NoRedirect(urllib.request.HTTPRedirectHandler):
                    def redirect_request(self, req, fp, code, msg, headers, newurl):
                        return None

                opener = urllib.request.build_opener(_NoRedirect)
                current = validate_public_url(raw_url)
                resp = None
                for _ in range(3):
                    req = urllib.request.Request(current, headers={"User-Agent": "Clipkeep/1.0"})
                    try:
                        resp = opener.open(req, timeout=10)
                        break
                    except urllib.error.HTTPError as he:
                        if 300 <= he.code < 400 and he.headers.get("Location"):
                            current = validate_public_url(urljoin(current, he.headers["Location"]))
                            continue
                        raise
                if resp is None:
                    raise ValueError("Too many redirects.")
                with resp:
                    ctype = resp.headers.get("Content-Type", "")
                    if not ctype.startswith("image/"):
                        self.send_response(415)
                        self._send_cors()
                        self.end_headers()
                        return
                    data = resp.read(2 * 1024 * 1024 + 1)
                    if len(data) > 2 * 1024 * 1024:
                        self.send_response(413)
                        self._send_cors()
                        self.end_headers()
                        return
                    self.send_response(200)
                    self._send_cors()
                    self.send_header("Content-Type", ctype)
                    self.send_header("Content-Length", str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
            except Exception:
                self.send_response(400)
                self._send_cors()
                self.end_headers()
            return

        self._send_json(404, {"error": "Not found"})

    def do_POST(self):
        parsed = urlparse(self.path)
        try:
            body = self._read_json()
        except Exception:
            self._send_json(400, {"error": "Invalid JSON body."})
            return

        if parsed.path == "/api/ytdlp/inspect":
            try:
                valid_url = validate_public_url(body.get("url", ""))
                with yt_dlp.YoutubeDL({"noplaylist": True, "quiet": True, "no_warnings": True}) as ydl:
                    info = ydl.extract_info(valid_url, download=False)
                self._send_json(200, normalize_inspection(info or {}, valid_url))
            except Exception as exc:
                self._send_json(400, {"error": str(exc)[:220]})
            return

        if parsed.path == "/api/ytdlp/download":
            job_dir = None
            try:
                valid_url = validate_public_url(body.get("url", ""))
                mode = "audio" if body.get("mode") == "audio" else "video"
                audio_fmt = "mp3" if body.get("audioFormat") == "mp3" else "m4a"
                fmt_id = (body.get("formatId") or "").strip() or None
                if fmt_id and not FORMAT_ID_RE.match(fmt_id):
                    raise ValueError("Invalid format selection.")
                title = str(body.get("title") or "clipkeep-media")

                job_dir, file_path, ext, mime_type, size = download_media(valid_url, mode, fmt_id, audio_fmt)
                filename = sanitize_filename(title, ext)

                self.send_response(200)
                self._send_cors()
                self.send_header("Content-Type", mime_type)
                self.send_header("Content-Length", str(size))
                self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
                self.send_header("X-Media-Filename", quote(filename))
                self.send_header("X-Media-Ext", ext)
                self.send_header("X-Media-Mime", mime_type)
                self.send_header("Cache-Control", "no-store")
                self.end_headers()

                with open(file_path, "rb") as fh:
                    shutil.copyfileobj(fh, self.wfile, length=65536)
            except Exception as exc:
                self._send_json(400, {"error": str(exc)[:220]})
            finally:
                if job_dir:
                    shutil.rmtree(job_dir, ignore_errors=True)
            return

        self._send_json(404, {"error": "Not found"})


class ReusableThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True


def main():
    server = ReusableThreadingHTTPServer((HOST, PORT), ClipkeepBridgeHandler)
    print(f"Clipkeep a-Shell mini bridge ready on http://{HOST}:{PORT}", flush=True)
    print("Switch back to Clipkeep — setup will verify automatically.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nBridge stopped.")


if __name__ == "__main__":
    main()
