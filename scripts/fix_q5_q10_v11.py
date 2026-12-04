#!/usr/bin/env python3
"""
Regenerates Mock Test 01 Q5 and Q10 using wall-free outdoor scenes (preventing
FLUX from drawing background wall clocks), stamps crisp analog clock and day
calendar badges, uploads as cache-busted _sheet_v11.png, and patches v10 for Sets 02-06.
"""

import json
import os
from pathlib import Path
import httpx
from dotenv import load_dotenv
from PIL import Image, ImageDraw, ImageFont
from supabase import create_client

from generate_jlpt_v10_exact_refs import (
    EXACT_N5_SCENES,
    compose_four_block_sheet,
    generate_panels_for_question,
    get_ordered_listening_db_ids,
    update_question_by_id,
    upload_storage_with_retry,
)

load_dotenv(dotenv_path=".env.local")
load_dotenv()

sb = create_client(
    os.environ["NEXT_PUBLIC_SUPABASE_URL"],
    os.environ["SUPABASE_SERVICE_ROLE_KEY"],
)

OUTDOOR_Q5_PANELS = [
    "four young Japanese friends standing side by side outdoors on a sidewalk, full bodies visible, plain white sky",
    "four young Japanese friends standing side by side outdoors on a sidewalk, full bodies visible, plain white sky",
    "four young Japanese friends standing side by side outdoors on a sidewalk, full bodies visible, plain white sky",
    "five young Japanese friends standing side by side outdoors on a sidewalk, full bodies visible, plain white sky",
]

OUTDOOR_Q10_PANELS = [
    "one Japanese man and one Japanese woman standing outdoors in a park talking politely, plain white sky",
    "one Japanese man and one Japanese woman standing outdoors in a park talking politely, plain white sky",
    "one Japanese man and one Japanese woman standing outdoors in a park talking politely, plain white sky",
    "one Japanese man and one Japanese woman standing outdoors in a park talking politely, plain white sky",
]


def patch_v10_for_future_sets() -> None:
    v10_path = Path("scripts/generate_jlpt_v10_exact_refs.py")
    if not v10_path.exists():
        return
    src = v10_path.read_text(encoding="utf-8")
    src = src.replace("_sheet_v10.png", "_sheet_v11.png").replace(
        "data/generated_listening_sheets_v10", "data/generated_listening_sheets_v11"
    )
    src = src.replace(
        '            "NEVER describe clocks, watches, or calendar kanji inside the scene text (clocks and "\n'
        '            "day calendars are overlaid separately); describe a plain clean background wall instead.\\n"',
        '            "NEVER describe clocks, watches, walls, or calendars inside the scene text; set timed "\n'
        '            "scenes outdoors against a plain white sky so no wall clocks appear behind heads.\\n"',
    )
    v10_path.write_text(src, encoding="utf-8")
    print("Patched generate_jlpt_v10_exact_refs.py to use _sheet_v11.png and wall-free timed scenes.")


def main() -> None:
    patch_v10_for_future_sets()
    compiled_path = Path("data/compiled_n5_6sets.json")
    exams = json.loads(compiled_path.read_text(encoding="utf-8"))
    mock1 = next(e for e in exams if e["exam_metadata"]["exam_code"] == "JLPT-N5-MOCK-01")
    listening_sec = next(s for s in mock1["sections"] if s["section_code"] == "LISTENING")
    db_ids = get_ordered_listening_db_ids("JLPT-N5-MOCK-01")

    cache_root = Path("data/generated_listening_sheets_v11")
    state = {"cf_flux_exhausted": False, "cf_sdxl_exhausted": False}
    targets = {5: OUTDOOR_Q5_PANELS, 10: OUTDOOR_Q10_PANELS}

    with httpx.Client(http2=False) as http_client:
        local_idx = 0
        for mg in listening_sec["mondai_groups"]:
            for q in mg["questions"]:
                local_idx += 1
                if local_idx not in targets:
                    continue

                storage_path = f"jlpt/n5/mock01/listening_q{local_idx}_sheet_v11.png"
                local_png = cache_root / storage_path
                panels = generate_panels_for_question(
                    http_client,
                    targets[local_idx],
                    f"JLPT-N5-MOCK-01 Q{local_idx}",
                    state,
                )
                compose_four_block_sheet(panels, q["options"], local_png)
                upload_storage_with_retry(local_png, storage_path)

                q["image_url"] = storage_path
                if local_idx <= len(db_ids):
                    update_question_by_id(db_ids[local_idx - 1], {"image_url": storage_path})
                print(f"LIVE UPDATED Q{local_idx} -> {storage_path}")

    compiled_path.write_text(json.dumps(exams, ensure_ascii=False, indent=2), encoding="utf-8")
    print("DONE: Q5 and Q10 updated with cache-busted _sheet_v11.png!")


if __name__ == "__main__":
    main()
