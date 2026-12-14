#!/usr/bin/env python3
import json
import sys
from pathlib import Path

manifest = json.loads(Path("data/nano_banana_manifest.json").read_text(encoding="utf-8"))
exams = sys.argv[1:] or ["JLPT-N5-MOCK-02"]

for code in exams:
    items = [it for it in manifest if it["exam_code"] == code and it["layout"] != "audio_only"]
    print(f"\n=== {code} VISUAL TARGETS ({len(items)} sheets) ===")
    for it in items:
        qnum = int(it["question_number"])
        layout = it["layout"]
        prompt = it["prompt_ja"]
        print(f"Q{qnum:02d} | {layout} | {prompt}")
        for line in (it["nano_banana_prompt"] or "").splitlines():
            if line.startswith(("  Panel ", "CONTEXT:")):
                print("  ", line)
