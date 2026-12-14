#!/usr/bin/env python3
"""Exports per-exam copy-pasteable Nano Banana Pro prompt packs from data/nano_banana_manifest.json."""

import json
from collections import defaultdict
from pathlib import Path

manifest = json.loads(Path("data/nano_banana_manifest.json").read_text(encoding="utf-8"))
by_exam = defaultdict(list)

for item in manifest:
    if item["layout"] != "audio_only":
        by_exam[item["exam_code"]].append(item)

out_dir = Path("data/nano_banana_prompts")
out_dir.mkdir(parents=True, exist_ok=True)

for exam_code, items in sorted(by_exam.items()):
    lines = [f"# {exam_code} — {len(items)} Visual Questions (Audio-only items omitted)\n"]
    for it in items:
        lines.append("=" * 72)
        lines.append(f"SAVE AS : {it['local_file']}")
        lines.append(f"LAYOUT  : {it['layout']} (Mondai {it['mondai_number']} | Q{it['question_number']:02d})")
        lines.append("-" * 72)
        lines.append(it["nano_banana_prompt"])
        lines.append("")
    (out_dir / f"{exam_code}.txt").write_text("\n".join(lines), encoding="utf-8")

print(f"Exported {len(by_exam)} exam prompt packs -> {out_dir}/")
print("Preview of JLPT-N5-MOCK-01:")
print((out_dir / "JLPT-N5-MOCK-01.txt").read_text(encoding="utf-8")[:1800])
