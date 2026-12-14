#!/usr/bin/env python3
"""
Zero-Renaming Nano Banana Inbox -> Supabase Auto-Ingest (UUID-Safe).
- Reads all downloaded images in data/nb_inbox/ sorted oldest-to-newest.
- Verifies exact count match against data/nano_banana_manifest.json for --exam.
- Converts every image cleanly to PNG (zero extension mismatch).
- Uploads to jlpt-media and updates public.questions.image_url strictly by UUID.
- Archives processed files to their canonical local_file path and clears data/nb_inbox/.
"""

import argparse
import io
import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, List

from dotenv import load_dotenv
from PIL import Image
from supabase import create_client

load_dotenv(".env.local")
load_dotenv()

BUCKET = "jlpt-media"
MANIFEST_PATH = Path("data/nano_banana_manifest.json")
INBOX_DIR = Path("data/nb_inbox")
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}


def main() -> None:
    parser = argparse.ArgumentParser(description="Auto-ingest downloaded Nano Banana sheets from data/nb_inbox/ to Supabase.")
    parser.add_argument("--exam", required=True, help="Target exam_code (e.g., JLPT-N5-MOCK-01)")
    parser.add_argument("--clear-audio-only", action="store_true", help="Also enforce image_url = NULL on audio-only rows for this exam")
    parser.add_argument("--allow-partial", action="store_true", help="Allow fewer files than total visual items in the exam")
    args = parser.parse_args()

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

    INBOX_DIR.mkdir(parents=True, exist_ok=True)
    inbox_files = sorted(
        [p for p in INBOX_DIR.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXTS],
        key=lambda p: (p.stat().st_mtime, p.name),
    )

    if not inbox_files:
        sys.exit(f"ERROR: No image files found in {INBOX_DIR}/.")

    if len(inbox_files) != len(visual_targets):
        if not (args.allow_partial and len(inbox_files) < len(visual_targets)):
            sys.exit(
                f"COUNT MISMATCH for {args.exam}: found {len(inbox_files)} file(s) in {INBOX_DIR}/, "
                f"expected {len(visual_targets)} visual sheet(s). "
                "Check your downloads (or pass --allow-partial) so no question shifts."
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
        src_file.unlink()
        print(f"  [SYNCED] {args.exam} Q{int(item['question_number']):02d} ({src_file.name}) -> {storage_path} ({len(png_bytes)/1024:.1f} KB)")

    print(f"\nDONE: {len(inbox_files)} Nano Banana sheet(s) synced for {args.exam}. {INBOX_DIR}/ is now empty.")


if __name__ == "__main__":
    main()
