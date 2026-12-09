#!/usr/bin/env python3
"""
scripts/export_listening_manifest_v13.py
Clean-slate exporter for ALL 540 curated JLPT listening visual questions
(N5 01-20 + N4 01-10) directly from live Supabase PostgreSQL into a
secret-free manifest (data/jlpt_kaggle_manifest_v13.json).
"""

import argparse
from dataclasses import asdict, dataclass
import hashlib
import html
import json
import os
from pathlib import Path
import re
import sys
from typing import Any, Dict, List, Literal, Optional, Set

from dotenv import load_dotenv
from supabase import Client, create_client

load_dotenv(".env.local")
load_dotenv()

SUPABASE_URL = os.environ.get("NEXT_PUBLIC_SUPABASE_URL", "").strip()
SUPABASE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
DEFAULT_OUT = Path("data/jlpt_kaggle_manifest_v13.json")

LayoutKind = Literal["four_panel", "single_speaker_arrow", "none"]


@dataclass(frozen=True)
class ListeningVisualTask:
    question_id: str
    exam_code: str
    level: str
    test_number: int
    seq_idx: int
    mondai_number: int
    layout: LayoutKind
    content_hash: str
    storage_folder: str
    storage_path: str
    prompt_text: str
    options: List[str]
    transcript_ja: str


def strip_html(raw: str) -> str:
    no_rt = re.sub(r"<rt>.*?</rt>", "", raw or "", flags=re.S)
    no_tags = re.sub(r"<[^>]+>", "", no_rt)
    return re.sub(r"\s+", " ", html.unescape(no_tags)).strip()


def extract_option_texts(options: Any) -> List[str]:
    if not isinstance(options, list):
        return []
    out: List[str] = []
    for item in options:
        if isinstance(item, dict):
            out.append(strip_html(str(item.get("text") or item.get("label") or "")))
        else:
            out.append(strip_html(str(item)))
    return out


def compute_content_hash(prompt_html: str, options: Any, transcript_ja: str) -> str:
    payload = json.dumps(
        {
            "p": strip_html(prompt_html),
            "o": extract_option_texts(options),
            "t": (transcript_ja or "").strip(),
        },
        ensure_ascii=False,
        sort_keys=True,
    )
    return hashlib.sha1(payload.encode("utf-8")).hexdigest()[:8]


def classify_layout(
    mondai_number: int, question_type: str, instruction_ja: str, opt_count: int
) -> LayoutKind:
    qt = (question_type or "").lower()
    ins = instruction_ja or ""
    if (
        any(k in qt for k in ("quick", "response", "summary", "integrated"))
        or any(k in ins for k in ("即時", "応答", "概要", "統合"))
        or mondai_number >= 4
    ):
        return "none"
    if (
        any(k in qt for k in ("verbal", "expression", "utterance"))
        or any(k in ins for k in ("発話", "なんといいますか", "何と言いますか"))
        or mondai_number == 3
    ):
        return "single_speaker_arrow"
    if opt_count == 4:
        return "four_panel"
    return "single_speaker_arrow" if opt_count == 3 else "none"


def parse_int_filter(raw: Optional[str]) -> Optional[Set[int]]:
    if not raw or raw.strip().lower() == "all":
        return None
    nums: Set[int] = set()
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            nums.update(range(int(a), int(b) + 1))
        else:
            nums.add(int(part))
    return nums


def fetch_exam_listening_rows(sb: Client, exam_id: str) -> tuple[List[Dict[str, Any]], bool]:
    secs = (
        sb.table("exam_sections")
        .select("id")
        .eq("exam_id", exam_id)
        .eq("section_code", "LISTENING")
        .limit(5)
        .execute()
        .data
        or []
    )
    if not secs:
        return [], False

    mgs = (
        sb.table("mondai_groups")
        .select("id, mondai_number, question_type, instruction_ja")
        .eq("section_id", secs[0]["id"])
        .order("mondai_number")
        .limit(20)
        .execute()
        .data
        or []
    )
    rows: List[Dict[str, Any]] = []
    has_curated_audio = False
    for mg in mgs:
        qs = (
            sb.table("questions")
            .select("id, question_number, prompt_html, options, image_url, audio_url, transcript_ja")
            .eq("mondai_group_id", mg["id"])
            .order("question_number")
            .limit(100)
            .execute()
            .data
            or []
        )
        for row in qs:
            a_url = row.get("audio_url") or ""
            if any(tag in a_url for tag in ("_v7.mp3", "_v8.mp3", "_studio")):
                has_curated_audio = True
            row["_mg"] = mg
            rows.append(row)
    return rows, has_curated_audio


def build_manifest(
    sb: Client, level_filter: str, set_filter: Optional[Set[int]]
) -> Dict[str, Any]:
    q = sb.table("exams").select("id, exam_code, level, test_number").order("level").order("test_number")
    if level_filter.upper() != "ALL":
        q = q.eq("level", level_filter.upper())
    exams = q.limit(200).execute().data or []

    tasks: List[Dict[str, Any]] = []
    audio_only_clear_ids: List[str] = []
    expected_per_folder: Dict[str, int] = {}
    curated_exams = 0

    for ex in exams:
        tnum = int(ex["test_number"])
        if set_filter is not None and tnum not in set_filter:
            continue
        rows, has_curated_audio = fetch_exam_listening_rows(sb, str(ex["id"]))
        if not rows or (not has_curated_audio and len(rows) < 24 and set_filter is None):
            continue

        curated_exams += 1
        folder = f"jlpt/{ex['level'].lower()}/mock{tnum:02d}"
        folder_visual_count = 0

        for seq_idx, row in enumerate(rows, start=1):
            mg = row["_mg"]
            opts = extract_option_texts(row.get("options"))
            layout = classify_layout(
                int(mg["mondai_number"]),
                str(mg.get("question_type") or ""),
                str(mg.get("instruction_ja") or ""),
                len(opts),
            )
            if layout == "none":
                audio_only_clear_ids.append(str(row["id"]))
                continue

            h8 = compute_content_hash(
                str(row.get("prompt_html") or ""),
                row.get("options"),
                str(row.get("transcript_ja") or ""),
            )
            storage_path = f"{folder}/listening_q{seq_idx}_v13_{h8}.png"
            folder_visual_count += 1
            tasks.append(
                asdict(
                    ListeningVisualTask(
                        question_id=str(row["id"]),
                        exam_code=str(ex["exam_code"]),
                        level=str(ex["level"]),
                        test_number=tnum,
                        seq_idx=seq_idx,
                        mondai_number=int(mg["mondai_number"]),
                        layout=layout,
                        content_hash=h8,
                        storage_folder=folder,
                        storage_path=storage_path,
                        prompt_text=strip_html(str(row.get("prompt_html") or "")),
                        options=opts,
                        transcript_ja=str(row.get("transcript_ja") or "").strip(),
                    )
                )
            )
        expected_per_folder[folder] = folder_visual_count

    return {
        "schema_version": "v13-jlpt-minimalist-clean-slate",
        "curated_exams": curated_exams,
        "task_count": len(tasks),
        "expected_per_folder": expected_per_folder,
        "audio_only_clear_ids": audio_only_clear_ids,
        "tasks": tasks,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Export ALL curated JLPT listening visual tasks (v13 clean slate).")
    parser.add_argument("--level", default="ALL", help="N5, N4, or ALL")
    parser.add_argument("--sets", default=None, help="Optional set numbers, e.g. '1' or '1-20'")
    parser.add_argument("--out", default=str(DEFAULT_OUT), help="Output manifest path")
    args = parser.parse_args()

    if not SUPABASE_URL or not SUPABASE_KEY:
        sys.exit("ERROR: Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local")

    sb = create_client(SUPABASE_URL, SUPABASE_KEY)
    manifest = build_manifest(sb, args.level, parse_int_filter(args.sets))

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_suffix(".json.tmp")
    tmp_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp_path, out_path)

    print(
        f"EXPORTED CLEAN SLATE (v13): {manifest['task_count']} visual sheets across "
        f"{manifest['curated_exams']} curated exams (+ {len(manifest['audio_only_clear_ids'])} audio-only clears) "
        f"-> {out_path} ({out_path.stat().st_size / 1024:.1f} KB)"
    )


if __name__ == "__main__":
    main()
