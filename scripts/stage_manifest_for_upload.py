#!/usr/bin/env python3
"""
scripts/stage_manifest_for_upload.py
Ensures data/jlpt_kaggle_manifest_v13.json exists, copies it to any writable
Android Download or Acode shared media folder, and optionally serves it as a
one-tap download over 127.0.0.1 for Brave to save directly into Downloads.
"""

import argparse
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import shutil
import subprocess
import sys
from typing import List

MANIFEST_PATH = Path("data/jlpt_kaggle_manifest_v13.json")
EXPORTER_PATH = Path("scripts/export_listening_manifest_v13.py")

COPY_TARGETS: List[Path] = [
    Path("/sdcard/Download"),
    Path("/storage/emulated/0/Download"),
    Path("/sdcard/Android/media/com.foxdebug.acodefree/nihonsync-jlpt"),
    Path("/sdcard/Android/media/com.foxdebug.acode/nihonsync-jlpt"),
]


def ensure_manifest_exists() -> Path:
    if MANIFEST_PATH.is_file() and MANIFEST_PATH.stat().st_size > 100:
        return MANIFEST_PATH
    if not EXPORTER_PATH.is_file():
        sys.exit(
            "ERROR: Neither data/jlpt_kaggle_manifest_v13.json nor "
            "scripts/export_listening_manifest_v13.py was found. Run Step 1 first."
        )
    print("Manifest not found yet. Running export_listening_manifest_v13.py...")
    subprocess.run([sys.executable, str(EXPORTER_PATH)], check=True)
    if not MANIFEST_PATH.is_file():
        sys.exit("ERROR: Exporter finished but manifest file was not created.")
    return MANIFEST_PATH


def stage_copies(src: Path) -> List[Path]:
    copied: List[Path] = []
    seen_targets = set()
    for folder in COPY_TARGETS:
        try:
            if not folder.exists():
                continue
            dest = folder / src.name
            resolved = str(dest.resolve())
            if resolved in seen_targets:
                continue
            shutil.copy2(src, dest)
            seen_targets.add(resolved)
            copied.append(dest)
            print(f"  [COPIED] {dest}")
        except OSError as exc:
            print(f"  [BLOCKED] {folder} ({exc.__class__.__name__}: {exc.strerror or exc})")
    return copied


def serve_for_browser_download(src: Path, port: int) -> None:
    payload = src.read_bytes()
    filename = src.name

    class DownloadHandler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def log_message(self, fmt: str, *args: object) -> None:
            print(f"  [HTTP] Served {filename} ({len(payload) / 1024:.1f} KB) to browser.")

    server = HTTPServer(("127.0.0.1", port), DownloadHandler)
    print(f"\nDOWNLOAD SERVER READY — Open this URL in Brave:")
    print(f"  http://127.0.0.1:{port}/{filename}")
    print("Brave will save it straight into your phone's Download folder.")
    print("Press Ctrl+C here once the download completes.\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped local download server.")
    finally:
        server.server_close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Stage v13 manifest into Android Downloads or serve for Brave download.")
    parser.add_argument("--serve", action="store_true", help="Start a temporary local HTTP server to download via Brave")
    parser.add_argument("--port", type=int, default=8765, help="Local port for --serve (default: 8765)")
    args = parser.parse_args()

    src = ensure_manifest_exists()
    print(f"SOURCE READY: {src.resolve()} ({src.stat().st_size / 1024:.1f} KB)")
    copied = stage_copies(src)

    if not copied:
        print("  [INFO] Direct copy blocked by Android Scoped Storage. Use --serve to download via Brave.")
    if args.serve:
        serve_for_browser_download(src, args.port)


if __name__ == "__main__":
    main()
