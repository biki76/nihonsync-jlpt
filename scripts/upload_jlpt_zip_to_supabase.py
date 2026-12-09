#!/usr/bin/env python3
"""
scripts/upload_jlpt_zip_to_supabase.py
Safely extracts jlpt_listening_v13_bundle.zip (Zip-Slip protected), validates PNG
headers, uploads every fresh v13 sheet to Supabase Storage ('jlpt-media'), links
public.questions.image_url strictly by question UUID, clears audio-only rows, and
purges all old/wrong non-v13 listening .png files inside each completed exam folder.
"""

import argparse
from collections import defaultdict
import json
import os
from pathlib import Path
import sys
import time
from typing import Any, Dict, List, Set
import zipfile

from dotenv import load_dotenv
from supabase import Client, create_client

load_dotenv(".env.local")
load_dotenv()

SUPABASE_URL = os.environ.get("NEXT_PUBLIC_SUPABASE_URL", "").strip()
SUPABASE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
BUCKET_NAME = "jlpt-media"
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def safe_extract_zip(zip_path: Path, dest_dir: Path) -> Path:
    dest_dir.mkdir(parents=True, exist_ok=True)
    resolved_root = dest_dir.resolve()
    with zipfile.ZipFile(zip_path, "r") as zf:
        for member in zf.infolist():
            if member.is_dir():
                continue
            target = (resolved_root / member.filename).resolve()
            if not target.is_relative_to(resolved_root):
                raise ValueError(f"Blocked unsafe zip entry path: {member.filename}")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(zf.read(member.filename))
    return resolved_root


def upload_png_with_retry(sb: Client, storage_path: str, data: bytes) -> None:
    clean_path = storage_path.lstrip("/")
    for attempt in range(5):
        try:
            sb.storage.from_(BUCKET_NAME).upload(
                path=clean_path,
                file=data,
                file_options={"content-type": "image/png", "upsert": "true"},
            )
            return
        except Exception as exc:
            if attempt == 4:
                raise RuntimeError(f"Upload failed for {clean_path}: {exc}") from exc
            time.sleep(2.0 * (attempt + 1))


def update_question_url_with_retry(sb: Client, question_id: str, image_url: Any) -> None:
    for attempt in range(5):
        try:
            sb.table("questions").update({"image_url": image_url}).eq("id", question_id).execute()
            return
        except Exception as exc:
            if attempt == 4:
                raise RuntimeError(f"DB update failed for question {question_id}: {exc}") from exc
            time.sleep(1.5 * (attempt + 1))


def purge_stale_pngs_in_folder(sb: Client, folder: str, keep_paths: Set[str]) -> int:
    """Deletes only superseded listening_q*.png files in a fully-synced folder (never touches .mp3)."""
    try:
        items = sb.storage.from_(BUCKET_NAME).list(path=folder, options={"limit": 200}) or []
    except Exception as exc:
        print(f"  [WARN] Could not list storage folder {folder} for cleanup: {exc}")
        return 0

    stale_paths: List[str] = []
    for obj in items:
        name = str(obj.get("name") or "")
        if not (name.startswith("listening_q") and name.lower().endswith(".png")):
            continue
        full_path = f"{folder.rstrip('/')}/{name}"
        if full_path not in keep_paths:
            stale_paths.append(full_path)

    if not stale_paths:
        return 0

    for i in range(0, len(stale_paths), 50):
        batch = stale_paths[i : i + 50]
        sb.storage.from_(BUCKET_NAME).remove(batch)
    return len(stale_paths)


def print_live_v13_audit(sb: Client) -> None:
    exams = sb.table("exams").select("id, exam_code, level, test_number").order("level").order("test_number").limit(200).execute().data or []
    print("\n=== LIVE SUPABASE LISTENING IMAGE AUDIT (v13) ===")
    for ex in exams:
        secs = sb.table("exam_sections").select("id").eq("exam_id", ex["id"]).eq("section_code", "LISTENING").limit(5).execute().data or []
        if not secs:
            continue
        mgs = sb.table("mondai_groups").select("id, mondai_number").eq("section_id", secs[0]["id"]).limit(20).execute().data or []
        total, v13, stale, null_cnt = 0, 0, 0, 0
        for mg in mgs:
            qs = sb.table("questions").select("image_url").eq("mondai_group_id", mg["id"]).limit(100).execute().data or []
            for row in qs:
                total += 1
                url = row.get("image_url") or ""
                if not url:
                    null_cnt += 1
                elif "_v13_" in url:
                    v13 += 1
                else:
                    stale += 1
        if total >= 24:
            print(f"  {ex['exam_code']:<16} | Total:{total:2d} | v13:{v13:2d} | Old/Wrong:{stale:2d} | Audio-only(NULL):{null_cnt:2d}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Unzip, sync v13 JLPT listening sheets, and purge old wrong PNGs.")
    parser.add_argument("--zip", dest="zip_file", default="jlpt_listening_v13_bundle.zip", help="Downloaded Kaggle bundle zip")
    parser.add_argument("--extract-dir", default="data/kaggle_bundle_v13_unpack", help="Local extraction folder")
    parser.add_argument("--keep-old-storage", action="store_true", help="Skip purging old listening_q*.png files in jlpt-media")
    parser.add_argument("--dry-run", action="store_true", help="Verify ZIP and PNG headers without writing to Supabase")
    args = parser.parse_args()

    zip_path = Path(args.zip_file)
    if not zip_path.is_file():
        sys.exit(f"ERROR: Bundle ZIP not found at {zip_path}. Copy jlpt_listening_v13_bundle.zip into /public/nihonsync-jlpt/ first.")

    extract_root = safe_extract_zip(zip_path, Path(args.extract_dir))
    manifest_file = extract_root / "upload_manifest.json"
    if not manifest_file.is_file():
        sys.exit("ERROR: upload_manifest.json missing inside zip archive.")

    meta: Dict[str, Any] = json.loads(manifest_file.read_text(encoding="utf-8"))
    entries: List[Dict[str, Any]] = meta.get("entries") or []
    expected_per_folder: Dict[str, int] = meta.get("expected_per_folder") or {}
    clear_ids: List[str] = meta.get("audio_only_clear_ids") or []
    print(f"UNPACKED: {len(entries)} v13 visual sheets + {len(clear_ids)} audio-only clears from {zip_path.name}")

    if args.dry_run:
        valid_cnt = sum(
            1
            for e in entries
            if (extract_root / e["storage_path"]).is_file()
            and (extract_root / e["storage_path"]).read_bytes()[:8] == PNG_SIGNATURE
        )
        print(f"DRY-RUN OK: {valid_cnt}/{len(entries)} valid PNG files verified.")
        return

    if not SUPABASE_URL or not SUPABASE_KEY:
        sys.exit("ERROR: Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local")
    sb = create_client(SUPABASE_URL, SUPABASE_KEY)

    uploaded = 0
    uploaded_by_folder: Dict[str, Set[str]] = defaultdict(set)
    for entry in entries:
        png_file = extract_root / entry["storage_path"]
        if not png_file.is_file():
            print(f"  [SKIP-MISSING] {entry['storage_path']}")
            continue
        raw = png_file.read_bytes()
        if raw[:8] != PNG_SIGNATURE:
            print(f"  [SKIP-INVALID-PNG] {entry['storage_path']}")
            continue
        upload_png_with_retry(sb, entry["storage_path"], raw)
        update_question_url_with_retry(sb, entry["question_id"], entry["storage_path"])
        folder = str(entry.get("storage_folder") or str(Path(entry["storage_path"]).parent))
        uploaded_by_folder[folder].add(entry["storage_path"].lstrip("/"))
        uploaded += 1
        if uploaded % 15 == 0 or uploaded == len(entries):
            print(f"  [SYNCED] {uploaded}/{len(entries)} -> {entry['exam_code']} Q{entry['seq_idx']:02d}")

    for q_id in clear_ids:
        update_question_url_with_retry(sb, q_id, None)

    purged_total = 0
    if not args.keep_old_storage:
        for folder, keep_set in sorted(uploaded_by_folder.items()):
            expected = int(expected_per_folder.get(folder, 0))
            if expected > 0 and len(keep_set) >= expected:
                purged = purge_stale_pngs_in_folder(sb, folder, keep_set)
                purged_total += purged
                if purged:
                    print(f"  [PURGED-OLD] Removed {purged} stale .png file(s) from {folder}/")

    print(f"\nDONE: Uploaded {uploaded} v13 sheets | Cleared {len(clear_ids)} audio-only rows | Purged {purged_total} old wrong PNGs.")
    print_live_v13_audit(sb)


if __name__ == "__main__":
    main()
