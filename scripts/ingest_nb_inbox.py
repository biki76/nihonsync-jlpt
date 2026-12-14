#!/usr/bin/env python3
"""
Zero-Renaming Nano Banana Inbox -> Supabase Auto-Ingest (UUID-Safe).
- --from-pictures: pulls the newest N top-level images from /sdcard/Pictures
  (ignores subfolders like Screenshots/WhatsApp) ordered oldest-to-newest.
- Default mode: reads data/nb_inbox/ or Android/media/.../nb_inbox/.
- --scan: lists readable top-level images in Pictures and inbox folders.
"""

import argparse
import io
import json
import os
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Set, Tuple

from dotenv import load_dotenv
from PIL import Image
from supabase import create_client

load_dotenv(".env.local")
load_dotenv()

BUCKET = "jlpt-media"
MANIFEST_PATH = Path("data/nano_banana_manifest.json")
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}

INBOX_DIRS = [
    Path("data/nb_inbox"),
    Path("/sdcard/Android/media/com.foxdebug.acodefree/nihonsync-jlpt/nb_inbox"),
    Path("/storage/emulated/0/Android/media/com.foxdebug.acodefree/nihonsync-jlpt/nb_inbox"),
]

PICTURES_DIRS = [
    Path("/sdcard/Pictures"),
    Path("/storage/emulated/0/Pictures"),
]


def list_images_dedup(dirs: List[Path]) -> List[Path]:
    seen: Set[Tuple[int, int]] = set()
    found: List[Path] = []
    for d in dirs:
        try:
            if not d.is_dir():
                continue
            for p in d.iterdir():
                if not p.is_file() or p.suffix.lower() not in IMAGE_EXTS:
                    continue
                st = p.stat()
                key = (st.st_dev, st.st_ino)
                if key not in seen:
                    seen.add(key)
                    found.append(p)
        except OSError:
            continue
    return found


def run_scan() -> None:
    print("=== READABLE IMAGE SCAN ===")
    for label, dirs in (("PICTURES (TOP-LEVEL)", PICTURES_DIRS), ("INBOX FOLDERS", INBOX_DIRS)):
        imgs = sorted(list_images_dedup(dirs), key=lambda p: p.stat().st_mtime, reverse=True)
        print(f"\n{label}: {len(imgs)} image(s) visible")
        for p in imgs[:18]:
            ts = datetime.fromtimestamp(p.stat().st_mtime).strftime("%Y-%m-%d %H:%M:%S")
            print(f"  [{ts}] {p.name}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Auto-ingest downloaded Nano Banana sheets to Supabase.")
    parser.add_argument("--exam", default="", help="Target exam_code (e.g., JLPT-N5-MOCK-01)")
    parser.add_argument("--clear-audio-only", action="store_true", help="Set image_url = NULL on audio-only rows for this exam")
    parser.add_argument("--from-pictures", action="store_true", help="Auto-pick the newest N top-level images from /sdcard/Pictures")
    parser.add_argument("--allow-partial", action="store_true", help="Allow fewer files than total visual items in the exam")
    parser.add_argument("--scan", action="store_true", help="List readable images in Pictures and inbox folders")
    args = parser.parse_args()

    if args.scan:
        run_scan()
        return

    if not args.exam:
        sys.exit("ERROR: Provide --exam (e.g., --exam JLPT-N5-MOCK-01) or use --scan.")

    url = os.getenv("NEXT_PUBLIC_SUPABASE_URL") or os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        sys.exit("ERROR: Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local")
    if not MANIFEST_PATH.exists():
        sys.exit(f"ERROR: {MANIFEST_PATH} not found.")

    manifest: List[Dict[str, Any]] = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    exam_rows = [it for it in manifest if it["exam_code"] == args.exam]
    if not exam_rows:
        sys.exit(f"ERROR: No manifest entries found for exam_code '{args.exam}'.")

    visual_targets = sorted(
        [it for it in exam_rows if it["layout"] != "audio_only"],
        key=lambda x: int(x["question_number"]),
    )
    audio_only_ids = [it["question_id"] for it in exam_rows if it["layout"] == "audio_only"]

    if args.from_pictures:
        all_imgs = list_images_dedup(PICTURES_DIRS)
        if len(all_imgs) < len(visual_targets):
            sys.exit(
                f"SCOPED STORAGE / COUNT BLOCK: Found {len(all_imgs)} readable image(s) in /sdcard/Pictures, "
                f"need {len(visual_targets)} for {args.exam}.\n"
                "Move/copy the 15 selected files into: Internal storage > Android > media > "
                "com.foxdebug.acodefree > nihonsync-jlpt > nb_inbox, then run without --from-pictures."
            )
        # Pick the newest N files, sorted oldest-to-newest (Q01 -> last Q)
        inbox_files = sorted(all_imgs, key=lambda p: (p.stat().st_mtime, p.name))[-len(visual_targets):]
        delete_source = False
    else:
        inbox_files = sorted(list_images_dedup(INBOX_DIRS), key=lambda p: (p.stat().st_mtime, p.name))
        delete_source = True
        if not inbox_files:
            sys.exit(
                "ERROR: No image files found in data/nb_inbox/ or "
                "Android/media/com.foxdebug.acodefree/nihonsync-jlpt/nb_inbox/."
            )
        if len(inbox_files) != len(visual_targets):
            if not (args.allow_partial and len(inbox_files) < len(visual_targets)):
                sys.exit(
                    f"COUNT MISMATCH for {args.exam}: found {len(inbox_files)} file(s), "
                    f"expected {len(visual_targets)} visual sheet(s)."
                )

    sb = create_client(url, key)

    if args.clear_audio_only and audio_only_ids:
        sb.table("questions").update({"image_url": None}).in_("id", audio_only_ids).execute()
        print(f"[CLEANUP] Set image_url = NULL on {len(audio_only_ids)} audio-only rows for {args.exam}.")

    for src_file, item in zip(inbox_files, visual_targets):
        with Image.open(src_file) as im:
            buf = io.BytesIO()
            im.convert("RGB").save(buf, format="PNG", optimize=True)
            png_bytes = buf.getvalue()

        storage_path = item["storage_path"]
        sb.storage.from_(BUCKET).upload(
            path=storage_path,
            file=png_bytes,
            file_options={"content-type": "image/png", "upsert": "true"},
        )
        sb.table("questions").update({"image_url": storage_path}).eq("id", item["question_id"]).execute()

        dest = Path(item["local_file"])
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(png_bytes)
        if delete_source:
            src_file.unlink()
        print(f"  [SYNCED] {args.exam} Q{int(item['question_number']):02d} ({src_file.name}) -> {storage_path} ({len(png_bytes)/1024:.1f} KB)")

    print(f"\nDONE: {len(inbox_files)} Nano Banana sheet(s) synced for {args.exam}.")


if __name__ == "__main__":
    main()
