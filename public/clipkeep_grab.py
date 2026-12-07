#!/usr/bin/env python3
"""
Clipkeep One-Shot Media Downloader for a-Shell mini (iPhone / iPad)

Runs ONLY when triggered by the "Clipkeep a-Shell" Apple Shortcut:
  1. Downloads the requested video/audio via yt-dlp into a temporary folder
  2. Serves that single file once on 127.0.0.1:8787 so Clipkeep moves it
     straight into its Offline Vault
  3. Immediately deletes the temporary file after transfer and exits —
     only ONE copy exists on the device (inside Clipkeep Vault) and
     nothing stays running in the background.
"""

from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Optional
from urllib.parse import quote, unquote, urlparse
import importlib
import mimetypes
import os
import re
import runpy
import shutil
import site
import sys
import tempfile
import threading
import webbrowser

HOST = "127.0.0.1"
PORT = 8787
HANDOFF_TIMEOUT_SECONDS = 120.0
ALLOWED_ORIGIN_RE = re.compile(
    r"^https://[a-z0-9-]+\.github\.io$|"
    r"^http://(localhost|127\.0\.0\.1)(:\d+)?$",
    re.IGNORECASE,
)


def ensure_yt_dlp():
    try:
        import yt_dlp  # type: ignore
        return yt_dlp
    except ImportError:
        pass

    print("Installing yt-dlp in a-Shell mini (first time only)...", flush=True)
    original_argv = sys.argv[:]
    for pip_args in (
        ["pip", "install", "--no-deps", "-U", "yt-dlp"],
        ["pip", "install", "-U", "yt-dlp"],
    ):
        try:
            sys.argv = pip_args
            runpy.run_module("pip", run_name="__main__")
            break
        except SystemExit as exc:
            if exc.code in (0, None):
                break
        except Exception:
            pass
        finally:
            sys.argv = original_argv

    user_site = site.getusersitepackages()
    if user_site and os.path.isdir(user_site) and user_site not in sys.path:
        site.addsitedir(user_site)
    importlib.invalidate_caches()
    import yt_dlp  # type: ignore
    return yt_dlp


def get_format_selector(mode: str, quality: str) -> str:
    if mode == "audio":
        return "bestaudio[ext=m4a]/bestaudio/best"
    if quality == "1080":
        return "best[ext=mp4][height<=1080]/best[height<=1080]/best"
    if quality == "720":
        return "best[ext=mp4][height<=720]/best[height<=720]/best"
    if quality == "480":
        return "best[ext=mp4][height<=480]/best[height<=480]/best"
    return "best[ext=mp4]/best"


def sanitize_filename(name: str, ext: str) -> str:
    clean = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', " ", name or "clipkeep-media")
    clean = re.sub(r"\s+", " ", clean).strip()[:80] or "clipkeep-media"
    clean_ext = re.sub(r"[^a-zA-Z0-9]", "", ext or "mp4").lower() or "mp4"
    return f"{clean}.{clean_ext}"


class OneShotServer(HTTPServer):
    allow_reuse_address = True


def serve_once_and_cleanup(
    job_dir: str,
    file_path: str,
    meta: dict,
    return_url: Optional[str],
) -> None:
    file_size = os.path.getsize(file_path)
    mime_type = (
        mimetypes.guess_type(file_path)[0]
        or ("audio/mp4" if meta["mode"] == "audio" else "video/mp4")
    )
    served_event = threading.Event()

    class HandoffHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args) -> None:  # noqa: A002
            pass

        def _cors_headers(self) -> bool:
            origin = self.headers.get("Origin")
            if origin and ALLOWED_ORIGIN_RE.match(origin):
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                self.send_header(
                    "Access-Control-Expose-Headers",
                    "Content-Length, X-Media-Title, X-Media-Uploader, X-Media-Duration, "
                    "X-Media-Ext, X-Media-Mode, X-Media-Filename, X-Media-Mime, "
                    "X-Media-Direct-Url, X-Media-Source-Url",
                )
                return True
            return origin is None

        def do_OPTIONS(self) -> None:
            self.send_response(204)
            self._cors_headers()
            self.end_headers()

        def do_GET(self) -> None:
            if self.path.split("?")[0] != "/pull":
                self.send_response(404)
                self._cors_headers()
                self.end_headers()
                return

            self.send_response(200)
            if not self._cors_headers():
                self.end_headers()
                return
            self.send_header("Content-Type", mime_type)
            self.send_header("Content-Length", str(file_size))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Media-Title", quote(meta["title"]))
            self.send_header("X-Media-Uploader", quote(meta["uploader"]))
            self.send_header("X-Media-Duration", quote(meta["duration"]))
            self.send_header("X-Media-Ext", quote(meta["ext"]))
            self.send_header("X-Media-Mode", quote(meta["mode"]))
            self.send_header("X-Media-Filename", quote(meta["filename"]))
            self.send_header("X-Media-Mime", quote(mime_type))
            self.send_header("X-Media-Direct-Url", quote(meta["direct_url"]))
            self.send_header("X-Media-Source-Url", quote(meta["source_url"]))
            self.end_headers()

            with open(file_path, "rb") as fh:
                shutil.copyfileobj(fh, self.wfile, length=65536)

            served_event.set()
            threading.Thread(target=self.server.shutdown, daemon=True).start()

    server = OneShotServer((HOST, PORT), HandoffHandler)

    def auto_timeout() -> None:
        if not served_event.is_set():
            server.shutdown()

    timer = threading.Timer(HANDOFF_TIMEOUT_SECONDS, auto_timeout)
    timer.daemon = True
    timer.start()

    if return_url:
        print("Download finished! Moving file into Clipkeep Vault...", flush=True)
        try:
            webbrowser.open(return_url)
        except Exception:
            pass
    else:
        print("Download finished! Switch back to Clipkeep to finish moving into Vault.", flush=True)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        timer.cancel()
        server.server_close()
        shutil.rmtree(job_dir, ignore_errors=True)
        if served_event.is_set():
            print("Moved into Clipkeep Vault (no copy left in a-Shell). Done.", flush=True)
        else:
            print(
                f"Timed out after {int(HANDOFF_TIMEOUT_SECONDS)}s waiting for Clipkeep. "
                "Temporary file cleaned up (no copy left in a-Shell).",
                flush=True,
            )


def decode_url_arg(raw: str) -> str:
    value = raw.strip()
    if value.lower().startswith(("http%3a", "https%3a")):
        return unquote(value)
    return value


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit(
            "Usage: python3 clipkeep_grab.py <url> [video|audio] [best|1080|720|480] [return_url]"
        )

    if sys.argv[1].strip() == "--verify":
        print("Verifying Clipkeep Shortcut & yt-dlp...", flush=True)
        yt_dlp = ensure_yt_dlp()
        version = getattr(getattr(yt_dlp, "version", None), "__version__", "ready")
        print(f"yt-dlp {version} is ready!", flush=True)
        base_url = decode_url_arg(sys.argv[2]) if len(sys.argv) > 2 else ""
        if base_url:
            sep = "&" if "?" in base_url else "?"
            try:
                webbrowser.open(f"{base_url}{sep}setupVerified=1&ytdlp={quote(str(version))}")
            except Exception:
                pass
        return

    raw_url = decode_url_arg(sys.argv[1])
    parsed = urlparse(raw_url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise SystemExit("Please provide a valid http:// or https:// URL.")

    mode = "audio" if len(sys.argv) > 2 and sys.argv[2] == "audio" else "video"
    quality = sys.argv[3] if len(sys.argv) > 3 else "best"
    return_url = (
        decode_url_arg(sys.argv[4])
        if len(sys.argv) > 4 and sys.argv[4].strip()
        else None
    )

    print("Clipkeep starting...", flush=True)
    yt_dlp = ensure_yt_dlp()
    job_dir = tempfile.mkdtemp(prefix="clipkeep_dl_")
    fmt = get_format_selector(mode, quality)
    print(f"Downloading ({mode}) via yt-dlp...", flush=True)

    ydl_opts = {
        "quiet": False,
        "no_warnings": True,
        "noplaylist": True,
        "format": fmt,
        "outtmpl": os.path.join(job_dir, "%(title).80s [%(id)s].%(ext)s"),
        "restrictfilenames": False,
        # Prefer native mobile YouTube clients to avoid JS webview/browser redirects on iOS
        "extractor_args": {
            "youtube": {
                "player_client": ["ios", "android", "web"],
            }
        },
    }

    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(raw_url, download=True)
            if not info:
                raise SystemExit("yt-dlp could not extract media from this URL.")

            file_path = None
            requested = info.get("requested_downloads") or []
            if requested and isinstance(requested[0], dict):
                file_path = requested[0].get("filepath") or requested[0].get("_filename")
            if not file_path:
                file_path = ydl.prepare_filename(info)

            if not file_path or not os.path.isfile(file_path):
                raise SystemExit("Downloaded file could not be located.")

            ext = (
                os.path.splitext(file_path)[1].lstrip(".").lower()
                or info.get("ext")
                or ("m4a" if mode == "audio" else "mp4")
            )
            title = str(info.get("title") or os.path.splitext(os.path.basename(file_path))[0])[:120]
            uploader = str(info.get("uploader") or info.get("channel") or parsed.hostname)[:60]
            duration = str(info.get("duration_string") or "")
            direct_url = str(info.get("url") or "")
            filename = sanitize_filename(title, ext)
    except Exception:
        shutil.rmtree(job_dir, ignore_errors=True)
        raise

    serve_once_and_cleanup(
        job_dir,
        file_path,
        {
            "title": title,
            "uploader": uploader,
            "duration": duration,
            "ext": ext,
            "mode": mode,
            "filename": filename,
            "direct_url": direct_url,
            "source_url": raw_url,
        },
        return_url,
    )


if __name__ == "__main__":
    main()
