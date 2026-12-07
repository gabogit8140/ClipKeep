#!/usr/bin/env python3
"""
Clipkeep One-Shot Media Downloader for a-Shell mini (iPhone / iPad)

Runs ONLY when triggered by the "Clipkeep a-Shell" Apple Shortcut:
  1. Downloads the requested video/audio via yt-dlp into ~/Documents/Clipkeep_Inbox
     - Uses true 1080p/4K adaptive video+audio merging (H.264/HEVC + AAC MP4)
       automatically when ffmpeg is available in a-Shell mini
     - Falls back cleanly to progressive MP4 if ffmpeg is unavailable
  2. Returns to Clipkeep with the file metadata so you can move it straight
     into Clipkeep's Offline Vault (no local HTTP server, no mixed-content
     blocks, and nothing left running in the background)
  3. Clipkeep then removes the temporary copy from Clipkeep_Inbox so only
     ONE copy remains on your device.
"""

from typing import Optional, Tuple
from urllib.parse import quote, unquote, urlencode, urlparse
import importlib
import os
import re
import runpy
import shutil
import site
import subprocess
import sys
import tempfile
import webbrowser

INBOX_DIR = os.path.join(os.path.expanduser("~/Documents"), "Clipkeep_Inbox")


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


def has_ffmpeg() -> bool:
    if shutil.which("ffmpeg"):
        return True
    try:
        proc = subprocess.run(
            ["ffmpeg", "-version"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=5,
        )
        return proc.returncode == 0
    except Exception:
        return False


def get_format_selector(mode: str, quality: str, allow_merge: bool) -> str:
    if mode == "audio":
        return "bestaudio[ext=m4a]/bestaudio/best"

    if allow_merge:
        # Prefer iOS/iPadOS hardware-decoded H.264 (avc1) or HEVC (hvc1) + AAC (m4a)
        # merged losslessly into MP4 so 1080p / 1440p / 4K streams play natively in Safari.
        if quality == "1080":
            return (
                "bv*[height<=1080][ext=mp4][vcodec^=avc1]+ba[ext=m4a]/"
                "bv*[height<=1080][ext=mp4][vcodec^=hvc1]+ba[ext=m4a]/"
                "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/"
                "bv*[height<=1080]+ba/"
                "b[height<=1080][ext=mp4]/b[height<=1080]/b"
            )
        if quality == "720":
            return (
                "bv*[height<=720][ext=mp4][vcodec^=avc1]+ba[ext=m4a]/"
                "bv*[height<=720][ext=mp4][vcodec^=hvc1]+ba[ext=m4a]/"
                "bv*[height<=720][ext=mp4]+ba[ext=m4a]/"
                "bv*[height<=720]+ba/"
                "b[height<=720][ext=mp4]/b[height<=720]/b"
            )
        if quality == "480":
            return (
                "bv*[height<=480][ext=mp4][vcodec^=avc1]+ba[ext=m4a]/"
                "bv*[height<=480][ext=mp4]+ba[ext=m4a]/"
                "bv*[height<=480]+ba/"
                "b[height<=480][ext=mp4]/b[height<=480]/b"
            )
        return (
            "bv*[ext=mp4][vcodec^=avc1]+ba[ext=m4a]/"
            "bv*[ext=mp4][vcodec^=hvc1]+ba[ext=m4a]/"
            "bv*[ext=mp4]+ba[ext=m4a]/"
            "bv*+ba/"
            "b[ext=mp4]/b"
        )

    # Fallback when ffmpeg is unavailable: single-file progressive streams only
    if quality == "1080":
        return "best[ext=mp4][height<=1080]/best[height<=1080]/best"
    if quality == "720":
        return "best[ext=mp4][height<=720]/best[height<=720]/best"
    if quality == "480":
        return "best[ext=mp4][height<=480]/best[height<=480]/best"
    return "best[ext=mp4]/best"


def sanitize_filename(name: str, ext: str) -> str:
    clean = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', " ", name or "clipkeep-media")
    clean = re.sub(r"\s+", " ", clean).strip()[:75] or "clipkeep-media"
    clean_ext = re.sub(r"[^a-zA-Z0-9]", "", ext or "mp4").lower() or "mp4"
    return f"{clean}.{clean_ext}"


def decode_url_arg(raw: str) -> str:
    value = raw.strip()
    if value.lower().startswith(("http%3a", "https%3a")):
        return unquote(value)
    return value


def unique_inbox_path(filename: str) -> Tuple[str, str]:
    os.makedirs(INBOX_DIR, exist_ok=True)
    stem, ext = os.path.splitext(filename)
    candidate = filename
    full_path = os.path.join(INBOX_DIR, candidate)
    counter = 2
    while os.path.exists(full_path):
        candidate = f"{stem} ({counter}){ext}"
        full_path = os.path.join(INBOX_DIR, candidate)
        counter += 1
    return candidate, full_path


def extract_resolution_label(info: dict) -> str:
    height = info.get("height")
    if not height:
        requested = info.get("requested_downloads") or []
        if requested and isinstance(requested[0], dict):
            height = requested[0].get("height")
    if isinstance(height, int) and height > 0:
        return f"{height}p"
    return ""


def run_download(yt_dlp, raw_url: str, mode: str, quality: str, allow_merge: bool, job_dir: str):
    fmt = get_format_selector(mode, quality, allow_merge=allow_merge)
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
    if mode == "video" and allow_merge:
        ydl_opts["merge_output_format"] = "mp4"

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

        if (not file_path or not os.path.isfile(file_path)) and mode == "video" and allow_merge:
            # yt-dlp sometimes changes the final extension to .mp4 after merging
            mp4_candidate = os.path.splitext(file_path or "")[0] + ".mp4"
            if os.path.isfile(mp4_candidate):
                file_path = mp4_candidate

        if not file_path or not os.path.isfile(file_path):
            # Last resort: pick the largest non-part file in job_dir
            candidates = [
                os.path.join(job_dir, name)
                for name in os.listdir(job_dir)
                if not name.endswith(".part") and os.path.isfile(os.path.join(job_dir, name))
            ]
            if candidates:
                file_path = max(candidates, key=os.path.getsize)

        if not file_path or not os.path.isfile(file_path):
            raise SystemExit("Downloaded file could not be located.")

        return info, file_path


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit(
            "Usage: python3 clipkeep_grab.py <url> [video|audio] [best|1080|720|480] [return_base_url]"
        )

    if sys.argv[1].strip() == "--verify":
        print("Verifying Clipkeep Shortcut & yt-dlp...", flush=True)
        yt_dlp = ensure_yt_dlp()
        version = getattr(getattr(yt_dlp, "version", None), "__version__", "ready")
        ffmpeg_ok = has_ffmpeg()
        print(
            f"yt-dlp {version} is ready! (HD merge ffmpeg: {'available' if ffmpeg_ok else 'not found'})",
            flush=True,
        )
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
    return_base_url: Optional[str] = (
        decode_url_arg(sys.argv[4])
        if len(sys.argv) > 4 and sys.argv[4].strip()
        else None
    )

    print("Clipkeep starting...", flush=True)
    yt_dlp = ensure_yt_dlp()
    ffmpeg_ok = has_ffmpeg()
    job_dir = tempfile.mkdtemp(prefix="clipkeep_dl_")

    if mode == "video":
        if ffmpeg_ok:
            print(f"Downloading true HD video ({quality}) with ffmpeg merge...", flush=True)
        else:
            print(
                f"Downloading video ({quality}) without ffmpeg (YouTube caps single-file streams at 360p/720p)...",
                flush=True,
            )
    else:
        print("Downloading audio via yt-dlp...", flush=True)

    try:
        try:
            info, file_path = run_download(
                yt_dlp, raw_url, mode, quality, allow_merge=ffmpeg_ok, job_dir=job_dir
            )
        except Exception as exc:
            if mode == "video" and ffmpeg_ok:
                print(f"HD merge fallback ({exc}); retrying progressive MP4...", flush=True)
                shutil.rmtree(job_dir, ignore_errors=True)
                job_dir = tempfile.mkdtemp(prefix="clipkeep_dl_")
                info, file_path = run_download(
                    yt_dlp, raw_url, mode, quality, allow_merge=False, job_dir=job_dir
                )
            else:
                raise

        ext = (
            os.path.splitext(file_path)[1].lstrip(".").lower()
            or info.get("ext")
            or ("m4a" if mode == "audio" else "mp4")
        )
        title = str(info.get("title") or os.path.splitext(os.path.basename(file_path))[0])[:100]
        uploader = str(info.get("uploader") or info.get("channel") or parsed.hostname)[:50]
        raw_duration = str(info.get("duration_string") or "")[:20]
        res_label = extract_resolution_label(info) if mode == "video" else ""
        duration = (
            f"{res_label} · {raw_duration}"
            if res_label and raw_duration
            else (res_label or raw_duration)
        )
        filename = sanitize_filename(title, ext)
        final_filename, final_path = unique_inbox_path(filename)
        shutil.move(file_path, final_path)
    finally:
        shutil.rmtree(job_dir, ignore_errors=True)

    if res_label:
        print(f"Downloaded at {res_label} -> Clipkeep_Inbox/{final_filename}", flush=True)
    else:
        print(f"Ready in Files -> a-Shell mini -> Clipkeep_Inbox -> {final_filename}", flush=True)

    if return_base_url:
        print("Returning to Clipkeep...", flush=True)
        query = urlencode(
            {
                "ready": "1",
                "title": title,
                "uploader": uploader,
                "duration": duration,
                "filename": final_filename,
                "mode": mode,
                "ext": ext,
                "source": raw_url[:240],
            }
        )
        sep = "&" if "?" in return_base_url else "?"
        try:
            webbrowser.open(f"{return_base_url}{sep}{query}")
        except Exception:
            pass
    else:
        print(
            "Switch back to Clipkeep and tap 'Move into Vault' to pick this file from Clipkeep_Inbox.",
            flush=True,
        )


if __name__ == "__main__":
    main()
