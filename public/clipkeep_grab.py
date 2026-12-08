#!/usr/bin/env python3
from typing import Tuple
from urllib.parse import quote, unquote, urlparse
import importlib
import os
import re
import runpy
import shutil
import site
import sys
import tempfile
import webbrowser

INBOX_DIR = os.path.join(os.path.expanduser("~/Documents"), "Clipkeep_Inbox")


def ensure_yt_dlp(force_upgrade: bool = False):
    if not force_upgrade:
        try:
            import yt_dlp  # type: ignore
            return yt_dlp
        except ImportError:
            pass
    print("Updating yt-dlp in a-Shell mini...", flush=True)
    orig = sys.argv[:]
    for args in (["pip", "install", "--no-deps", "-U", "yt-dlp"], ["pip", "install", "-U", "yt-dlp"]):
        try:
            sys.argv = args
            runpy.run_module("pip", run_name="__main__")
            break
        except SystemExit as exc:
            if exc.code in (0, None):
                break
        except Exception:
            pass
        finally:
            sys.argv = orig
    us = site.getusersitepackages()
    if us and os.path.isdir(us) and us not in sys.path:
        site.addsitedir(us)
    importlib.invalidate_caches()
    import yt_dlp  # type: ignore
    return yt_dlp


def build_format_opts(mode: str, quality: str, allow_merge: bool) -> dict:
    if mode == "audio":
        return {"format": "ba[ext=m4a]/ba/b"}
    h = f"[height<={quality}]" if quality in ("1080", "720", "480") else ""
    sort_pref = ["vcodec:h264", "acodec:m4a", "ext:mp4:m4a"]
    if quality in ("1080", "720", "480"):
        sort_pref = [f"res:{quality}"] + sort_pref
    if allow_merge:
        return {
            "format": f"bv*{h}+ba/b{h}/bv*+ba/b",
            "format_sort": sort_pref,
            "merge_output_format": "mp4",
        }
    return {
        "format": f"b{h}[ext=mp4]/b{h}/b",
        "format_sort": sort_pref,
    }


def sanitize_filename(name: str, ext: str) -> str:
    clean = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', " ", name or "clipkeep-media")
    clean = re.sub(r"\s+", " ", clean).strip()[:75] or "clipkeep-media"
    clean_ext = re.sub(r"[^a-zA-Z0-9]", "", ext or "mp4").lower() or "mp4"
    return f"{clean}.{clean_ext}"


def decode_url_arg(raw: str) -> str:
    v = raw.strip()
    return unquote(v) if v.lower().startswith(("http%3a", "https%3a")) else v


def unique_inbox_path(filename: str) -> Tuple[str, str]:
    os.makedirs(INBOX_DIR, exist_ok=True)
    stem, ext = os.path.splitext(filename)
    cand, full, n = filename, os.path.join(INBOX_DIR, filename), 2
    while os.path.exists(full):
        cand = f"{stem} ({n}){ext}"
        full = os.path.join(INBOX_DIR, cand)
        n += 1
    return cand, full


def extract_resolution_label(info: dict) -> str:
    h = info.get("height")
    if not h:
        req = info.get("requested_downloads") or []
        if req and isinstance(req[0], dict):
            h = req[0].get("height")
    return f"{h}p" if isinstance(h, int) and h > 0 else ""


def run_download(yt_dlp, raw_url: str, mode: str, quality: str, allow_merge: bool, job_dir: str):
    opts = {
        "quiet": False,
        "no_warnings": True,
        "noplaylist": True,
        "socket_timeout": 30,
        # Disable external JS/WebView runtimes so a-Shell mini never pops open a YouTube error window
        "js_runtimes": {},
        "outtmpl": os.path.join(job_dir, "%(title).80s [%(id)s].%(ext)s"),
        "restrictfilenames": False,
    }
    opts.update(build_format_opts(mode, quality, allow_merge))

    # Block any accidental webbrowser.open calls during extraction so focus stays on a-Shell mini
    orig_open = webbrowser.open
    orig_open_new = webbrowser.open_new
    orig_open_tab = webbrowser.open_new_tab
    webbrowser.open = lambda *a, **k: False  # type: ignore
    webbrowser.open_new = lambda *a, **k: False  # type: ignore
    webbrowser.open_new_tab = lambda *a, **k: False  # type: ignore

    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(raw_url, download=True)
            if not info:
                raise RuntimeError("yt-dlp could not extract media from this URL.")
            fp = None
            req = info.get("requested_downloads") or []
            if req and isinstance(req[0], dict):
                fp = req[0].get("filepath") or req[0].get("_filename")
            if not fp:
                fp = ydl.prepare_filename(info)
            if (not fp or not os.path.isfile(fp)) and mode == "video" and allow_merge:
                alt = os.path.splitext(fp or "")[0] + ".mp4"
                if os.path.isfile(alt):
                    fp = alt
            if not fp or not os.path.isfile(fp):
                files = [
                    os.path.join(job_dir, f)
                    for f in os.listdir(job_dir)
                    if not f.endswith(".part") and os.path.isfile(os.path.join(job_dir, f))
                ]
                if files:
                    fp = max(files, key=os.path.getsize)
            if not fp or not os.path.isfile(fp):
                raise RuntimeError("Downloaded file could not be located.")
            return info, fp
    finally:
        webbrowser.open = orig_open
        webbrowser.open_new = orig_open_new
        webbrowser.open_new_tab = orig_open_tab


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("Usage: clipkeep_grab.py <url> [video|audio] [best|1080|720|480]")
    if sys.argv[1].strip() == "--verify":
        print("Updating & verifying yt-dlp...", flush=True)
        yt_dlp = ensure_yt_dlp(force_upgrade=True)
        ver = getattr(getattr(yt_dlp, "version", None), "__version__", "ready")
        print(f"yt-dlp {ver} is ready!", flush=True)
        base = decode_url_arg(sys.argv[2]) if len(sys.argv) > 2 else ""
        if base:
            sep = "&" if "?" in base else "?"
            try:
                webbrowser.open(f"{base}{sep}setupVerified=1&ytdlp={quote(str(ver))}")
            except Exception:
                pass
        return

    raw_url = decode_url_arg(sys.argv[1])
    parsed = urlparse(raw_url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise SystemExit("Please provide a valid http:// or https:// URL.")
    mode = "audio" if len(sys.argv) > 2 and sys.argv[2] == "audio" else "video"
    quality = sys.argv[3] if len(sys.argv) > 3 else "best"

    print("Clipkeep starting...", flush=True)
    yt_dlp = ensure_yt_dlp()
    job_dir = tempfile.mkdtemp(prefix="clipkeep_dl_")
    allow_merge = mode == "video"
    print(f"Downloading {mode} ({quality}) via yt-dlp...", flush=True)

    try:
        try:
            info, fp = run_download(yt_dlp, raw_url, mode, quality, allow_merge, job_dir)
        except Exception as exc:
            if allow_merge:
                print(f"HD merge unavailable ({exc}); retrying single-file stream...", flush=True)
                shutil.rmtree(job_dir, ignore_errors=True)
                job_dir = tempfile.mkdtemp(prefix="clipkeep_dl_")
                info, fp = run_download(yt_dlp, raw_url, mode, quality, False, job_dir)
            else:
                raise
        ext = os.path.splitext(fp)[1].lstrip(".").lower() or info.get("ext") or ("m4a" if mode == "audio" else "mp4")
        title = str(info.get("title") or os.path.splitext(os.path.basename(fp))[0])[:100]
        res = extract_resolution_label(info) if mode == "video" else ""
        final_name, final_path = unique_inbox_path(sanitize_filename(title, ext))
        shutil.move(fp, final_path)
    finally:
        shutil.rmtree(job_dir, ignore_errors=True)

    print(f"Done{f' ({res})' if res else ''}! Saved to Clipkeep_Inbox/{final_name}", flush=True)
    print("Switch back to Clipkeep and tap 'Move into Vault'.", flush=True)


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as exc:
        print(f"\nDownload failed: {exc}", flush=True)
        print("Tip: Open Setup -> Install yt-dlp & Verify Shortcut to update yt-dlp.", flush=True)
        sys.exit(1)
