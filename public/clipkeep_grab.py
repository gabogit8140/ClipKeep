#!/usr/bin/env python3
from typing import Dict, List, Optional, Tuple
from urllib.parse import quote, unquote, urlparse
import base64
import importlib
import json
import os
import re
import runpy
import shutil
import site
import subprocess
import sys
import tempfile
import time
import unicodedata
import urllib.request
import webbrowser

INBOX_DIR = os.path.join(os.path.expanduser("~/Documents"), "Clipkeep_Inbox")
MEDIA_EXTS = {
    ".mp4",
    ".m4v",
    ".mov",
    ".webm",
    ".mkv",
    ".m4a",
    ".mp3",
    ".aac",
    ".wav",
    ".ogg",
    ".opus",
    ".flac",
}


def normalize_name(name: str) -> str:
    return unicodedata.normalize("NFC", name or "").strip()


def normalize_name_key(name: str) -> str:
    return normalize_name(name).lower()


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


def has_ffmpeg_command() -> Tuple[Optional[str], bool]:
    found = shutil.which("ffmpeg")
    if found:
        return found, True
    try:
        rc = os.system("ffmpeg -version >/dev/null 2>&1")
        if rc == 0:
            return None, True
    except Exception:
        pass
    return None, False


def is_youtube_url(raw_url: str) -> bool:
    host = (urlparse(raw_url).hostname or "").lower()
    return (
        host == "youtu.be"
        or host.endswith(".youtu.be")
        or host == "youtube.com"
        or host.endswith(".youtube.com")
        or host == "youtube-nocookie.com"
        or host.endswith(".youtube-nocookie.com")
    )


def resolve_youtube_post_url(raw_url: str) -> str:
    if not is_youtube_url(raw_url):
        return raw_url
    parsed = urlparse(raw_url)
    path_lower = (parsed.path or "").lower()
    if not (path_lower.startswith("/post/") or ("/community" in path_lower and "lb=" in (parsed.query or "").lower())):
        return raw_url

    print("YouTube Community Post detected — checking for an attached video...", flush=True)
    req = urllib.request.Request(
        raw_url,
        headers={
            "User-Agent": (
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
            ),
            "Accept-Language": "en-US,en;q=0.9",
            "Cookie": "SOCS=CAI",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            html = resp.read().decode("utf-8", errors="ignore")
    except Exception as exc:
        raise SystemExit(
            f"Could not inspect this YouTube Community Post ({exc}). "
            "Open the video itself in YouTube and copy its watch or Shorts link instead."
        )

    # First check inside backstageAttachment (attached video or Short inside the post)
    attach_idx = html.find('"backstageAttachment"')
    if attach_idx != -1:
        snippet = html[attach_idx : attach_idx + 12000]
        for pat in (
            r'"videoRenderer"\s*:\s*\{[^}]{0,400}?"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"',
            r'"reelWatchEndpoint"\s*:\s*\{[^}]{0,200}?"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"',
            r'"watchEndpoint"\s*:\s*\{[^}]{0,200}?"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"',
        ):
            m = re.search(pat, snippet)
            if m:
                resolved = f"https://www.youtube.com/watch?v={m.group(1)}"
                print(f"Found attached video -> {resolved}", flush=True)
                return resolved

    # Fallback: check for a YouTube video link mentioned inside the post text itself
    post_idx = html.find('"backstagePostRenderer"')
    if post_idx != -1:
        snippet = html[post_idx : post_idx + 20000]
        for pat in (
            r'"watchEndpoint"\s*:\s*\{[^}]{0,200}?"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"',
            r'"reelWatchEndpoint"\s*:\s*\{[^}]{0,200}?"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"',
        ):
            m = re.search(pat, snippet)
            if m:
                resolved = f"https://www.youtube.com/watch?v={m.group(1)}"
                print(f"Found linked video in post -> {resolved}", flush=True)
                return resolved

    raise SystemExit(
        "This YouTube Community Post does not have a video attached (it looks like text, an image, or a poll). "
        "Open the actual video in YouTube and copy its Share link."
    )


def is_fatal_extract_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    fatal_markers = (
        "does not have a ",
        "unsupported url",
        "video unavailable",
        "private video",
        "this video is private",
        "sign in to confirm",
        "removed by the uploader",
        "http error 404",
        "this live event will begin",
        "premieres in",
    )
    return any(marker in msg for marker in fatal_markers)


def build_format_opts(mode: str, quality: str, allow_merge: bool) -> dict:
    if mode == "audio":
        return {"format": "ba[ext=m4a]/ba[acodec^=mp4a]/ba/b"}

    h = f"[height<={quality}]" if quality in ("1080", "720", "480") else ""
    # Within each iOS-compatible codec tier, pick highest resolution & fps first
    res_pref = f"res:{quality}" if quality in ("1080", "720", "480") else "res"
    sort_pref = [res_pref, "fps", "vcodec:h264", "acodec:m4a", "ext:mp4:m4a"]

    if allow_merge:
        # Strictly prefer Apple-native video codecs (H.264 avc1, then HEVC hvc1) + AAC/M4A audio.
        # Avoids muxing VP9 (vp09) or AV1 (av01) into .mp4, which renders as black/no video on iPadOS Safari.
        h264 = f"bv*{h}[vcodec^=avc1]"
        hevc = f"bv*{h}[vcodec^=hvc1]"
        return {
            "format": (
                f"{h264}+ba[ext=m4a]/"
                f"{h264}+ba[acodec^=mp4a]/"
                f"{hevc}+ba[ext=m4a]/"
                f"{hevc}+ba[acodec^=mp4a]/"
                f"{h264}+ba/"
                f"{hevc}+ba/"
                f"b{h}[ext=mp4][vcodec^=avc1]/"
                f"b{h}[ext=mp4]/"
                f"bv*{h}[vcodec!^=vp9][vcodec!^=vp09][vcodec!^=av01]+ba/"
                f"b{h}/bv*{h}+ba/b"
            ),
            "format_sort": sort_pref,
            "merge_output_format": "mp4",
            # Move MP4 moov atom to the front so long/large videos start & scrub reliably on iPadOS
            "postprocessor_args": {
                "merger": ["-movflags", "+faststart"],
            },
        }
    return {
        "format": f"b{h}[ext=mp4][vcodec^=avc1]/b{h}[ext=mp4]/b{h}/b",
        "format_sort": sort_pref,
    }


def extract_video_codec_label(info: dict) -> str:
    candidates = [info.get("vcodec")]
    for item in info.get("requested_downloads") or []:
        if isinstance(item, dict):
            candidates.append(item.get("vcodec"))
            for fmt in item.get("requested_formats") or []:
                if isinstance(fmt, dict):
                    candidates.append(fmt.get("vcodec"))
    for fmt in info.get("requested_formats") or []:
        if isinstance(fmt, dict):
            candidates.append(fmt.get("vcodec"))
    for c in candidates:
        if not isinstance(c, str) or not c or c == "none":
            continue
        cl = c.lower()
        if cl.startswith(("avc", "h264")):
            return "H.264"
        if cl.startswith(("hvc", "hev", "h265")):
            return "HEVC"
        if cl.startswith(("vp9", "vp09")):
            return "VP9"
        if cl.startswith("av01"):
            return "AV1"
        return c
    return ""


def sanitize_filename(name: str, ext: str) -> str:
    clean = normalize_name(name or "clipkeep-media")
    clean = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', " ", clean)
    clean = re.sub(r"\s+", " ", clean).strip()[:75] or "clipkeep-media"
    clean_ext = re.sub(r"[^a-zA-Z0-9]", "", ext or "mp4").lower() or "mp4"
    return f"{clean}.{clean_ext}"


def decode_arg(raw: str) -> str:
    return normalize_name(unquote(raw.strip()))


def decode_url_arg(raw: str) -> str:
    v = raw.strip()
    return unquote(v) if v.lower().startswith(("http%3a", "https%3a")) else v


def is_external_sync_dir(directory: str) -> bool:
    if not directory or not os.path.isdir(directory):
        return False
    cwd_real = os.path.realpath(directory)
    home_real = os.path.realpath(os.path.expanduser("~"))
    if cwd_real == home_real or cwd_real.startswith(home_real + os.sep):
        return False
    return True


def resolve_sync_dir(folder: str, tilde_arg: str = "") -> Optional[str]:
    clean_folder = normalize_name(folder)

    # Layer 1: a-Shell expanded ~Bookmark into the real iCloud Drive path on the command line
    if tilde_arg and not tilde_arg.startswith("~") and is_external_sync_dir(tilde_arg):
        return os.path.realpath(tilde_arg)

    # Layer 2: Already inside the matching external iCloud Drive folder
    cwd = os.getcwd()
    if is_external_sync_dir(cwd) and clean_folder:
        if normalize_name_key(os.path.basename(os.path.realpath(cwd))) == normalize_name_key(clean_folder):
            return os.path.realpath(cwd)

    # Layer 3: In-process jump via a-Shell's ios_system (activates security-scoped bookmark)
    if clean_folder:
        safe_mark = re.sub(r'["\'`;$&|\\\r\n]+', "", clean_folder).strip()
        if safe_mark:
            target = safe_mark if re.match(r"^[A-Za-z0-9._-]+$", safe_mark) else f'"{safe_mark}"'
            try:
                os.system(f"jump {target}")
            except Exception:
                pass
            new_cwd = os.getcwd()
            if is_external_sync_dir(new_cwd):
                return os.path.realpath(new_cwd)

    # Layer 4: Already in any external bookmarked folder (e.g. bookmark renamed)
    if is_external_sync_dir(cwd):
        return os.path.realpath(cwd)

    return None


def normalize_cloud_entry(name: str) -> str:
    nfc = normalize_name(name)
    if nfc.startswith(".") and nfc.endswith(".icloud") and len(nfc) > 8:
        return normalize_name(nfc[1:-7])
    return nfc


def list_media_files(directory: str) -> List[str]:
    seen: Dict[str, str] = {}
    entries = os.listdir(directory)
    for entry in entries:
        logical = normalize_cloud_entry(entry)
        if not logical or logical.startswith("."):
            continue
        ext = os.path.splitext(logical)[1].lower()
        if ext not in MEDIA_EXTS:
            continue
        key = normalize_name_key(logical)
        if key not in seen:
            seen[key] = logical
    return sorted(seen.values(), key=lambda s: s.lower())


def unique_target_path(target_dir: str, filename: str) -> Tuple[str, str]:
    os.makedirs(target_dir, exist_ok=True)
    stem, ext = os.path.splitext(filename)
    existing_keys = set()
    try:
        for entry in os.listdir(target_dir):
            existing_keys.add(normalize_name_key(normalize_cloud_entry(entry)))
    except Exception:
        pass
    cand, full, n = filename, os.path.join(target_dir, filename), 2
    while (
        normalize_name_key(cand) in existing_keys
        or os.path.exists(full)
        or os.path.exists(os.path.join(target_dir, f".{cand}.icloud"))
    ):
        cand = f"{stem} ({n}){ext}"
        full = os.path.join(target_dir, cand)
        n += 1
    return cand, full


def safe_move_file(src: str, dst: str) -> None:
    try:
        os.replace(src, dst)
        return
    except OSError:
        pass
    # Avoid shutil.copy2/copystat PermissionError on iOS iCloud Drive File Provider
    shutil.copyfile(src, dst)
    try:
        os.unlink(src)
    except OSError:
        pass


def copy_to_clipboard(text: str) -> bool:
    tmp_path = None
    try:
        fd, tmp_path = tempfile.mkstemp(prefix="clipkeep_sync_", suffix=".txt")
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
        rc = os.system(f'pbcopy < "{tmp_path}"')
        if rc == 0:
            return True
    except Exception:
        pass
    finally:
        if tmp_path:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
    try:
        proc = subprocess.run(["pbcopy"], input=text, text=True, timeout=5)
        return proc.returncode == 0
    except Exception:
        return False


def open_return_url(url: str) -> bool:
    if not url:
        return False
    safe_url = url.replace('"', "%22").replace("'", "%27")
    try:
        if os.system(f'openurl "{safe_url}"') == 0:
            return True
    except Exception:
        pass
    try:
        return bool(webbrowser.open(url))
    except Exception:
        return False


def encode_sync_payload(
    folder: str,
    files: List[str],
    verified: bool = False,
    folder_path: str = "",
) -> str:
    obj = {
        "v": 1,
        "folder": normalize_name(folder),
        "ts": int(time.time() * 1000),
        "files": [normalize_name(f) for f in files],
    }
    if folder_path:
        obj["path"] = folder_path
    if verified:
        obj["verified"] = True
    raw = json.dumps(obj, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def emit_sync_result(
    folder: str,
    base_url: str,
    standalone: bool,
    verified: bool,
    tilde_arg: str = "",
) -> None:
    sync_dir = resolve_sync_dir(folder, tilde_arg)
    if not sync_dir:
        print(f'Could not open iCloud folder bookmark "{folder}".', flush=True)
        print("Tap 'Link iCloud Folder' in Clipkeep Setup, select your iCloud Drive folder, and confirm the exact folder name.", flush=True)
        sys.exit(1)

    try:
        files = list_media_files(sync_dir)
    except Exception as exc:
        print(f'Could not read iCloud folder "{folder}": {exc}', flush=True)
        sys.exit(1)

    payload = encode_sync_payload(folder, files, verified=verified, folder_path=sync_dir)
    copied = copy_to_clipboard(f"CLIPKEEP_SYNC:{payload}")

    action = "Verified" if verified else "Scanned"
    print(f'{action} iCloud folder "{folder}" — found {len(files)} media file(s).', flush=True)

    if not standalone and base_url:
        sep = "&" if "?" in base_url else "?"
        param = "icloudVerified=1" if verified else "icloudSync=1"
        if open_return_url(f"{base_url}{sep}{param}&folder={quote(folder)}&payload={payload}"):
            return

    if copied:
        print("Sync data copied. Switch back to Clipkeep and tap 'Apply Sync Result'.", flush=True)
    else:
        print("Switch back to Clipkeep to continue.", flush=True)


def remove_matching_in_dir(directory: str, target_key: str) -> bool:
    removed = False
    if not directory or not os.path.isdir(directory):
        return False
    try:
        entries = os.listdir(directory)
    except Exception:
        return False
    for entry in entries:
        logical = normalize_cloud_entry(entry)
        if normalize_name_key(logical) == target_key:
            full = os.path.join(directory, entry)
            try:
                if os.path.exists(full) or os.path.islink(full):
                    os.unlink(full)
                    removed = True
            except Exception as exc:
                print(f"Could not delete {full}: {exc}", flush=True)
    return removed


def run_delete(
    raw_filename: str,
    base_url: str,
    standalone: bool,
    mode: str,
    folder: str = "",
    tilde_arg: str = "",
) -> None:
    basename = os.path.basename(decode_arg(raw_filename))
    if not basename or basename in (".", ".."):
        raise SystemExit("Invalid filename.")

    target_key = normalize_name_key(basename)
    removed_locations: List[str] = []
    sync_dir = resolve_sync_dir(folder, tilde_arg) if folder else (
        os.path.realpath(os.getcwd()) if is_external_sync_dir(os.getcwd()) else None
    )

    search_dirs: List[Tuple[str, str]] = []
    if sync_dir:
        search_dirs.append((sync_dir, "iCloud Sync folder"))
    search_dirs.append((INBOX_DIR, "Clipkeep_Inbox"))
    search_dirs.append((os.path.expanduser("~/Documents"), "a-Shell Documents"))

    for directory, label in search_dirs:
        if remove_matching_in_dir(directory, target_key):
            if label not in removed_locations:
                removed_locations.append(label)

    if removed_locations:
        print(f'Deleted "{basename}" from {", ".join(removed_locations)}.', flush=True)
    else:
        print(f'"{basename}" was already removed from disk.', flush=True)

    if not standalone and base_url:
        sep = "&" if "?" in base_url else "?"
        query = "deleted=1" if mode == "both" else "cleaned=1"
        open_return_url(f"{base_url}{sep}{query}")


def extract_video_height(info: dict) -> int:
    candidates = [info.get("height")]
    req = info.get("requested_downloads") or []
    for item in req:
        if isinstance(item, dict):
            candidates.append(item.get("height"))
            for fmt in item.get("requested_formats") or []:
                if isinstance(fmt, dict):
                    candidates.append(fmt.get("height"))
    for fmt in info.get("requested_formats") or []:
        if isinstance(fmt, dict):
            candidates.append(fmt.get("height"))
    heights = [h for h in candidates if isinstance(h, int) and h > 0]
    return max(heights) if heights else 0


def locate_downloaded_file(ydl, info: dict, job_dir: str, prefer_mp4: bool) -> str:
    fp = None
    req = info.get("requested_downloads") or []
    if req and isinstance(req[0], dict):
        fp = req[0].get("filepath") or req[0].get("_filename")
    if not fp:
        fp = ydl.prepare_filename(info)
    if (not fp or not os.path.isfile(fp)) and prefer_mp4:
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
    return fp


def run_ydl_once(yt_dlp, raw_url: str, opts: dict, job_dir: str, prefer_mp4: bool):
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
            fp = locate_downloaded_file(ydl, info, job_dir, prefer_mp4)
            return info, fp
    finally:
        webbrowser.open = orig_open
        webbrowser.open_new = orig_open_new
        webbrowser.open_new_tab = orig_open_tab


def build_base_ydl_opts(
    raw_url: str,
    outtmpl: str,
    ffmpeg_path: Optional[str],
    use_yt_clients: bool,
) -> dict:
    opts: dict = {
        "quiet": False,
        "no_warnings": True,
        "noplaylist": True,
        "socket_timeout": 30,
        # Disable external JS/WebView runtimes so a-Shell mini never pops open a YouTube error window
        "js_runtimes": {},
        "outtmpl": outtmpl,
        "restrictfilenames": True,
    }
    if ffmpeg_path:
        opts["ffmpeg_location"] = ffmpeg_path
    if use_yt_clients and is_youtube_url(raw_url):
        # Query mobile/Safari YouTube clients first for full HD (1080p/1440p/4K) streams without a JS runtime
        opts["extractor_args"] = {
            "youtube": {
                "player_client": ["android_vr", "web_safari", "ios", "tv", "web"],
            }
        }
    return opts


def run_manual_ffmpeg_merge(
    yt_dlp,
    raw_url: str,
    quality: str,
    job_dir: str,
    ffmpeg_path: Optional[str],
    use_yt_clients: bool,
):
    h = f"[height<={quality}]" if quality in ("1080", "720", "480") else ""
    res_pref = f"res:{quality}" if quality in ("1080", "720", "480") else "res"
    sort_pref = [res_pref, "fps", "vcodec:h264", "ext:mp4"]

    v_dir = os.path.join(job_dir, "v")
    a_dir = os.path.join(job_dir, "a")
    os.makedirs(v_dir, exist_ok=True)
    os.makedirs(a_dir, exist_ok=True)

    v_opts = build_base_ydl_opts(raw_url, os.path.join(v_dir, "video.%(ext)s"), ffmpeg_path, use_yt_clients)
    # Strictly pick iPadOS-native H.264 (avc1) or HEVC (hvc1) so MP4 always renders video cleanly
    v_opts["format"] = (
        f"bv*{h}[vcodec^=avc1]/"
        f"bv*{h}[vcodec^=hvc1]/"
        f"b{h}[ext=mp4][vcodec^=avc1]/"
        f"b{h}[ext=mp4]/"
        f"bv*{h}[vcodec!^=vp9][vcodec!^=vp09][vcodec!^=av01]/"
        f"bv*{h}/bv*"
    )
    v_opts["format_sort"] = sort_pref
    v_info, v_path = run_ydl_once(yt_dlp, raw_url, v_opts, v_dir, prefer_mp4=False)

    # If the selected stream already includes audio, remux with +faststart for long-video reliability
    if v_info.get("acodec") not in (None, "none"):
        fast_path = os.path.join(job_dir, "clipkeep_fast.mp4")
        if v_path.lower().endswith(".mp4"):
            rc = os.system(f'ffmpeg -y -i "{v_path}" -c copy -movflags +faststart "{fast_path}" >/dev/null 2>&1')
            if rc == 0 and os.path.isfile(fast_path) and os.path.getsize(fast_path) >= 1024:
                return v_info, fast_path
        return v_info, v_path

    a_opts = build_base_ydl_opts(raw_url, os.path.join(a_dir, "audio.%(ext)s"), ffmpeg_path, use_yt_clients)
    a_opts["format"] = "ba[ext=m4a]/ba[acodec^=mp4a]/ba"
    _, a_path = run_ydl_once(yt_dlp, raw_url, a_opts, a_dir, prefer_mp4=False)

    merged_path = os.path.join(job_dir, "clipkeep_merged.mp4")
    vcodec = str(v_info.get("vcodec") or "").lower()
    vtag_flag = " -tag:v hvc1" if vcodec.startswith(("hev", "hvc", "h265")) else ""
    # Try lossless stream copy first (instant on iPad), fallback to AAC audio transcode if audio is Opus/WebM
    rc = os.system(f'ffmpeg -y -i "{v_path}" -i "{a_path}" -c copy{vtag_flag} -movflags +faststart "{merged_path}" >/dev/null 2>&1')
    if rc != 0 or not os.path.isfile(merged_path) or os.path.getsize(merged_path) < 1024:
        rc = os.system(f'ffmpeg -y -i "{v_path}" -i "{a_path}" -c:v copy{vtag_flag} -c:a aac -b:a 192k -movflags +faststart "{merged_path}" >/dev/null 2>&1')
    if rc != 0 or not os.path.isfile(merged_path) or os.path.getsize(merged_path) < 1024:
        raise RuntimeError("In-app ffmpeg merge failed.")
    return v_info, merged_path


def run_best_download(
    yt_dlp,
    raw_url: str,
    mode: str,
    quality: str,
    job_dir: str,
):
    ffmpeg_path, ffmpeg_ok = has_ffmpeg_command()
    allow_merge = mode == "video" and ffmpeg_ok

    def attempt(sub_name: str, use_yt_clients: bool):
        sub_dir = os.path.join(job_dir, sub_name)
        os.makedirs(sub_dir, exist_ok=True)
        outtmpl = os.path.join(sub_dir, "clipkeep_media.%(ext)s")

        if allow_merge:
            opts = build_base_ydl_opts(raw_url, outtmpl, ffmpeg_path, use_yt_clients)
            opts.update(build_format_opts(mode, quality, True))
            try:
                return run_ydl_once(yt_dlp, raw_url, opts, sub_dir, prefer_mp4=True)
            except Exception as exc:
                if is_fatal_extract_error(exc):
                    raise
                print(f"Direct merge failed ({exc}); merging HD video + audio via a-Shell ffmpeg...", flush=True)
                shutil.rmtree(sub_dir, ignore_errors=True)
                os.makedirs(sub_dir, exist_ok=True)
                try:
                    return run_manual_ffmpeg_merge(yt_dlp, raw_url, quality, sub_dir, ffmpeg_path, use_yt_clients)
                except Exception as merge_exc:
                    if is_fatal_extract_error(merge_exc):
                        raise
                    print(f"HD merge unavailable ({merge_exc}); retrying single-file stream...", flush=True)
                    shutil.rmtree(sub_dir, ignore_errors=True)
                    os.makedirs(sub_dir, exist_ok=True)

        opts = build_base_ydl_opts(raw_url, outtmpl, ffmpeg_path, use_yt_clients)
        opts.update(build_format_opts(mode, quality, False))
        return run_ydl_once(yt_dlp, raw_url, opts, sub_dir, prefer_mp4=False)

    # First pass: use YouTube HD mobile/Safari clients on YouTube URLs
    first_result = None
    try:
        first_result = attempt("pass1", use_yt_clients=True)
    except Exception as exc:
        if not is_youtube_url(raw_url) or is_fatal_extract_error(exc):
            raise

    # If YouTube returned <= 480p when user wanted HD (best/1080/720), try default yt-dlp clients and keep the sharper file
    if is_youtube_url(raw_url) and mode == "video" and quality != "480":
        first_h = extract_video_height(first_result[0]) if first_result else 0
        if first_result is None or (0 < first_h <= 480):
            if first_result is not None:
                print(f"Got {first_h}p — checking alternate YouTube streams for higher quality...", flush=True)
            try:
                second_result = attempt("pass2", use_yt_clients=False)
                second_h = extract_video_height(second_result[0])
                if first_result is None or second_h > first_h:
                    return second_result
            except Exception:
                if first_result is None:
                    raise

    if first_result is None:
        raise RuntimeError("Could not download media from this URL.")
    return first_result


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("Usage: clipkeep_grab.py <url> [video|audio] [best|1080|720|480] [--sync <folder> <~folder>] [--return <baseUrl> <standalone>]")

    cmd = sys.argv[1].strip()
    if cmd == "--verify":
        print("Updating & verifying yt-dlp...", flush=True)
        yt_dlp = ensure_yt_dlp(force_upgrade=True)
        ver = getattr(getattr(yt_dlp, "version", None), "__version__", "ready")
        print(f"yt-dlp {ver} is ready!", flush=True)
        base = decode_url_arg(sys.argv[2]) if len(sys.argv) > 2 else ""
        if base:
            sep = "&" if "?" in base else "?"
            open_return_url(f"{base}{sep}setupVerified=1&ytdlp={quote(str(ver))}")
        return

    if cmd in ("--check-sync", "--scan-sync"):
        folder = decode_arg(sys.argv[2]) if len(sys.argv) > 2 else "Clipkeep"
        base = decode_url_arg(sys.argv[3]) if len(sys.argv) > 3 else ""
        standalone = len(sys.argv) > 4 and sys.argv[4].strip() == "1"
        tilde_arg = sys.argv[5].strip() if len(sys.argv) > 5 else ""
        emit_sync_result(folder, base, standalone, verified=(cmd == "--check-sync"), tilde_arg=tilde_arg)
        return

    if cmd == "--delete":
        raw_name = sys.argv[2] if len(sys.argv) > 2 else ""
        base = decode_url_arg(sys.argv[3]) if len(sys.argv) > 3 else ""
        standalone = len(sys.argv) > 4 and sys.argv[4].strip() == "1"
        mode = sys.argv[5].strip() if len(sys.argv) > 5 else "both"
        folder = decode_arg(sys.argv[6]) if len(sys.argv) > 6 else ""
        tilde_arg = sys.argv[7].strip() if len(sys.argv) > 7 else ""
        run_delete(raw_name, base, standalone, mode, folder=folder, tilde_arg=tilde_arg)
        return

    raw_url = decode_url_arg(cmd)
    parsed = urlparse(raw_url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise SystemExit("Please provide a valid http:// or https:// URL.")
    mode = "audio" if len(sys.argv) > 2 and sys.argv[2] == "audio" else "video"
    quality = sys.argv[3] if len(sys.argv) > 3 else "best"

    want_sync = False
    sync_folder = ""
    sync_tilde = ""
    return_base = ""
    standalone = False

    i = 4
    while i < len(sys.argv):
        arg = sys.argv[i].strip()
        if arg == "--sync":
            want_sync = True
            if i + 1 < len(sys.argv) and not sys.argv[i + 1].startswith("--"):
                sync_folder = decode_arg(sys.argv[i + 1])
                i += 1
            if i + 1 < len(sys.argv) and not sys.argv[i + 1].startswith("--"):
                sync_tilde = sys.argv[i + 1].strip()
                i += 1
        elif arg == "--return":
            if i + 1 < len(sys.argv) and not sys.argv[i + 1].startswith("--"):
                return_base = decode_url_arg(sys.argv[i + 1])
                i += 1
            if i + 1 < len(sys.argv) and not sys.argv[i + 1].startswith("--"):
                standalone = sys.argv[i + 1].strip() == "1"
                i += 1
        i += 1

    sync_dir = resolve_sync_dir(sync_folder, sync_tilde) if want_sync else None
    use_icloud_dir = bool(want_sync and sync_dir)
    target_dir = sync_dir if sync_dir else INBOX_DIR

    print("Clipkeep starting...", flush=True)
    if want_sync and not use_icloud_dir:
        print("Note: iCloud folder bookmark not active — falling back to Clipkeep_Inbox.", flush=True)

    raw_url = resolve_youtube_post_url(raw_url)

    yt_dlp = ensure_yt_dlp()
    job_dir = tempfile.mkdtemp(prefix="clipkeep_dl_")
    print(f"Downloading {mode} ({quality}) via yt-dlp...", flush=True)

    try:
        info, fp = run_best_download(yt_dlp, raw_url, mode, quality, job_dir)
        ext = os.path.splitext(fp)[1].lstrip(".").lower() or info.get("ext") or ("m4a" if mode == "audio" else "mp4")
        title = normalize_name(str(info.get("title") or os.path.splitext(os.path.basename(fp))[0]))[:100]
        uploader = normalize_name(str(info.get("uploader") or info.get("channel") or ""))[:80]
        height = extract_video_height(info) if mode == "video" else 0
        codec = extract_video_codec_label(info) if mode == "video" else ""
        res = f"{height}p" if height > 0 else ""
        detail = " · ".join(p for p in (res, codec) if p)
        final_name, final_path = unique_target_path(target_dir, sanitize_filename(title, ext))
        safe_move_file(fp, final_path)
    finally:
        shutil.rmtree(job_dir, ignore_errors=True)

    if use_icloud_dir:
        folder_label = os.path.basename(os.path.realpath(target_dir)) or sync_folder or "iCloud"
        print(f"Done{f' ({detail})' if detail else ''}! Synced to iCloud Drive/{folder_label}/{final_name}", flush=True)
    else:
        print(f"Done{f' ({detail})' if detail else ''}! Saved to Clipkeep_Inbox/{final_name}", flush=True)

    if not standalone and return_base:
        sep = "&" if "?" in return_base else "?"
        qs = (
            f"ready=1&title={quote(title)}&filename={quote(final_name)}"
            f"&mode={quote(mode)}&ext={quote(ext)}&source={quote(raw_url)}"
        )
        if uploader:
            qs += f"&uploader={quote(uploader)}"
        if res:
            qs += f"&res={quote(res)}"
        if open_return_url(f"{return_base}{sep}{qs}"):
            return

    if use_icloud_dir:
        print("Switch back to Clipkeep to add it to your Vault (synced with your other devices via iCloud).", flush=True)
    else:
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
