#!/usr/bin/env python3
import json
import os
from pathlib import Path
from dotenv import load_dotenv
from supabase import create_client

load_dotenv(Path(".env.local"))

# 1. Patch Mondai 2 classifier in scripts/plan_and_sync_nano_banana_visuals.py
planner = Path("scripts/plan_and_sync_nano_banana_visuals.py")
src = planner.read_text(encoding="utf-8")
old_block = """        # Mondai 2 (Point comprehension): only illustrate when options are visually distinct
        visual_hits = sum(1 for t in opt_texts if VISUAL_HINT_RE.search(t))
        abstract_hits = sum(1 for t in opt_texts if ABSTRACT_ONLY_RE.search(t))
        if visual_hits >= 2 and abstract_hits < 3:
            return "four_block"
        if VISUAL_HINT_RE.search(joined) and len(max(opt_texts, key=len)) <= 18:
            return "four_block"
        return "audio_only\""""

new_block = """        # Mondai 2 (Point comprehension): exclude reason (...から/ので) items; check prompt+options for visual items
        visual_hits = sum(1 for t in opt_texts if VISUAL_HINT_RE.search(t))
        abstract_hits = sum(1 for t in opt_texts if ABSTRACT_ONLY_RE.search(t))
        if abstract_hits >= 3:
            return "audio_only"
        if visual_hits >= 2:
            return "four_block"
        if VISUAL_HINT_RE.search(f"{prompt} {joined}") and len(max(opt_texts, key=len)) <= 18:
            return "four_block"
        return "audio_only\""""

if old_block in src:
    planner.write_text(src.replace(old_block, new_block, 1), encoding="utf-8")
    print("[PATCHED] Updated Mondai 2 classifier in scripts/plan_and_sync_nano_banana_visuals.py")
else:
    print("[INFO] Mondai 2 classifier already patched.")

# 2. Repair JLPT-N5-MOCK-01 Q07..Q11 shift directly from archived PNGs
sb = create_client(os.environ["NEXT_PUBLIC_SUPABASE_URL"], os.environ["SUPABASE_SERVICE_ROLE_KEY"])
ex = sb.table("exams").select("id").eq("exam_code", "JLPT-N5-MOCK-01").single().execute().data
sec = sb.table("exam_sections").select("id").eq("exam_id", ex["id"]).eq("section_code", "LISTENING").single().execute().data
mgs = sb.table("mondai_groups").select("id").eq("section_id", sec["id"]).execute().data or []
qs = sb.table("questions").select("id, question_number").in_("mondai_group_id", [m["id"] for m in mgs]).execute().data or []
qid_by_num = {int(q["question_number"]): q["id"] for q in qs}

base_dir = Path("data/nano_banana_sheets/n5/mock01")
if (base_dir / "q07.png").exists():
    for old_q, new_q in ((10, 11), (9, 10), (8, 9), (7, 8)):
        src_p = base_dir / f"q{old_q:02d}.png"
        dst_p = base_dir / f"q{new_q:02d}.png"
        png_bytes = src_p.read_bytes()
        dst_p.write_bytes(png_bytes)
        storage_path = f"jlpt/n5/mock01/listening_q{new_q:02d}_nb_v12.png"
        sb.storage.from_("jlpt-media").upload(
            path=storage_path,
            file=png_bytes,
            file_options={"content-type": "image/png", "upsert": "true"},
        )
        sb.table("questions").update({"image_url": storage_path}).eq("id", qid_by_num[new_q]).execute()
        print(f"  [FIXED] Q{old_q:02d} archive -> Q{new_q:02d} ({storage_path})")
    (base_dir / "q07.png").unlink(missing_ok=True)
    sb.table("questions").update({"image_url": None}).eq("id", qid_by_num[7]).execute()
    print("  [FIXED] Q07 set to image_url = NULL (audio-only reason question)")
else:
    print("[INFO] Mock 01 Q07 archive already cleared.")
