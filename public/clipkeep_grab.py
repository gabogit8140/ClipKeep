#!/usr/bin/env python3
from typing import List, Optional, Tuple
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


def decode_arg(raw: str) -> str:
    return unquote(raw.strip())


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
    clean_folder = (folder or "").strip()

    # Layer 1: a-Shell expanded ~Bookmark into the real iCloud Drive path on the command line
    if tilde_arg and not tilde_arg.startswith("~") and is_external_sync_dir(tilde_arg):
        return os.path.realpath(tilde_arg)

    # Layer 2: Already inside the matching external iCloud Drive folder
    cwd = os.getcwd()
    if is_external_sync_dir(cwd) and clean_folder:
        if os.path.basename(os.path.realpath(cwd)).lower() == clean_folder.lower():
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
    if name.startswith(".") and name.endswith(".icloud") and len(name) > 8:
        return name[1:-7]
    return name


def list_media_files(directory: str) -> List[str]:
    seen = {}
    try:
        entries = os.listdir(directory)
    except Exception:
        return []
    for entry in entries:
        logical = normalize_cloud_entry(entry)
        if not logical or logical.startswith("."):
            continue
        ext = os.path.splitext(logical)[1].lower()
        if ext not in MEDIA_EXTS:
            continue
        key = logical.lower()
        if key not in seen:
            seen[key] = logical
    return sorted(seen.values(), key=lambda s: s.lower())


def unique_target_path(target_dir: str, filename: str) -> Tuple[str, str]:
    os.makedirs(target_dir, exist_ok=True)
    stem, ext = os.path.splitext(filename)
    cand, full, n = filename, os.path.join(target_dir, filename), 2
    while os.path.exists(full) or os.path.exists(os.path.join(target_dir, f".{cand}.icloud")):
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


def encode_sync_payload(
    folder: str,
    files: List[str],
    verified: bool = False,
    folder_path: str = "",
) -> str:
    obj = {
        "v": 1,
        "folder": folder,
        "ts": int(time.time() * 1000),
        "files": files,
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

    files = list_media_files(sync_dir)
    payload = encode_sync_payload(folder, files, verified=verified, folder_path=sync_dir)
    copied = copy_to_clipboard(f"CLIPKEEP_SYNC:{payload}")

    action = "Verified" if verified else "Scanned"
    print(f'{action} iCloud folder "{folder}" — found {len(files)} media file(s).', flush=True)

    if not standalone and base_url:
        sep = "&" if "?" in base_url else "?"
        param = "icloudVerified=1" if verified else "icloudSync=1"
        try:
            webbrowser.open(f"{base_url}{sep}{param}&folder={quote(folder)}&payload={payload}")
            return
        except Exception:
            pass

    if copied:
        print("Sync data copied. Switch back to Clipkeep and tap 'Apply iCloud Sync'.", flush=True)
    else:
        print("Switch back to Clipkeep to continue.", flush=True)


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

    removed_locations: List[str] = []
    sync_dir = resolve_sync_dir(folder, tilde_arg) if folder else (
        os.path.realpath(os.getcwd()) if is_external_sync_dir(os.getcwd()) else None
    )
    candidates: List[Tuple[str, str]] = []
    if sync_dir:
        candidates.append((os.path.join(sync_dir, basename), "iCloud Sync folder"))
        candidates.append((os.path.join(sync_dir, f".{basename}.icloud"), "iCloud Sync folder"))
    candidates.append((os.path.join(INBOX_DIR, basename), "Clipkeep_Inbox"))
    candidates.append((os.path.join(os.path.expanduser("~/Documents"), basename), "a-Shell Documents"))

    for path, label in candidates:
        try:
            if os.path.exists(path) or os.path.islink(path):
                os.unlink(path)
                if label not in removed_locations:
                    removed_locations.append(label)
        except Exception as exc:
            print(f"Could not delete {path}: {exc}", flush=True)

    if removed_locations:
        print(f'Deleted "{basename}" from {", ".join(removed_locations)}.', flush=True)
    else:
        print(f'"{basename}" was already removed from disk.', flush=True)

    if not standalone and base_url:
        sep = "&" if "?" in base_url else "?"
        query = "deleted=1" if mode == "both" else "cleaned=1"
        try:
            webbrowser.open(f"{base_url}{sep}{query}")
        except Exception:
            pass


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
        raise SystemExit("Usage: clipkeep_grab.py <url> [video|audio] [best|1080|720|480] [--sync <folder> <~folder>]")

    cmd = sys.argv[1].strip()
    if cmd == "--verify":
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
    if "--sync" in sys.argv[4:]:
        want_sync = True
        idx = sys.argv.index("--sync", 4)
        if idx + 1 < len(sys.argv):
            sync_folder = decode_arg(sys.argv[idx + 1])
        if idx + 2 < len(sys.argv):
            sync_tilde = sys.argv[idx + 2].strip()

    sync_dir = resolve_sync_dir(sync_folder, sync_tilde) if want_sync else None
    use_icloud_dir = bool(want_sync and sync_dir)
    target_dir = sync_dir if sync_dir else INBOX_DIR

    print("Clipkeep starting...", flush=True)
    if want_sync and not use_icloud_dir:
        print("Note: iCloud folder bookmark not active — falling back to Clipkeep_Inbox.", flush=True)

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
        final_name, final_path = unique_target_path(target_dir, sanitize_filename(title, ext))
        safe_move_file(fp, final_path)
    finally:
        shutil.rmtree(job_dir, ignore_errors=True)

    if use_icloud_dir:
        folder_label = os.path.basename(os.path.realpath(target_dir)) or sync_folder or "iCloud"
        print(f"Done{f' ({res})' if res else ''}! Synced to iCloud Drive/{folder_label}/{final_name}", flush=True)
        print("Switch back to Clipkeep to add it to your Vault (it will sync to your other devices via iCloud).", flush=True)
    else:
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
