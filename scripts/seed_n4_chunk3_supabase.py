#!/usr/bin/env python3
"""Idempotent batch uploader for compiled N4 Chunk 3 (JLPT-N4-MOCK-11..15) into Supabase."""

import argparse
import json
import os
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Sequence, Set, Tuple

from dotenv import load_dotenv
from supabase import Client, create_client

INPUT_PATH = Path("data/compiled_n4_chunk3_11_15.json")
BATCH_SIZE = 100
CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def scrub_text(val: Any) -> Any:
    if isinstance(val, str):
        return CONTROL_RE.sub("", val)
    if isinstance(val, list):
        return [scrub_text(x) for x in val]
    if isinstance(val, dict):
        return {k: scrub_text(v) for k, v in val.items()}
    return val


def get_client() -> Client:
    load_dotenv(".env.local")
    load_dotenv(".env")
    url = os.getenv("NEXT_PUBLIC_SUPABASE_URL") or os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        print("ERROR: Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local", file=sys.stderr)
        sys.exit(1)
    return create_client(url, key)


def chunked(seq: Sequence[Any], size: int = BATCH_SIZE):
    for i in range(0, len(seq), size):
        yield seq[i : i + size]


def batch_upsert(sb: Client, table: str, rows: List[Dict[str, Any]], conflict: str) -> List[Dict[str, Any]]:
    clean_rows = scrub_text(rows)
    out: List[Dict[str, Any]] = []
    for part in chunked(clean_rows):
        res = sb.table(table).upsert(list(part), on_conflict=conflict).execute()
        if res.data:
            out.extend(res.data)
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed compiled N4 Sets 11-15 into Supabase.")
    parser.add_argument("--dry-run", action="store_true", help="Validate payload without writing to Supabase.")
    args = parser.parse_args()

    if not INPUT_PATH.exists():
        print(f"ERROR: Missing {INPUT_PATH}. Run scripts/compile_n4_chunk3.py first.", file=sys.stderr)
        sys.exit(1)

    exams: List[Dict[str, Any]] = scrub_text(json.loads(INPUT_PATH.read_text(encoding="utf-8")))
    q_total = sum(
        len(mg["questions"])
        for ex in exams
        for sec in ex["sections"]
        for mg in sec["mondai_groups"]
    )
    print(f"LOADED: {len(exams)} exams | {q_total} questions from {INPUT_PATH}")

    if args.dry_run:
        print("DRY RUN PASSED: Payload clean and ready for Supabase.")
        return

    sb = get_client()

    existing_exams = (
        sb.table("exams")
        .select("id,exam_code")
        .in_("exam_code", [ex["exam_metadata"]["exam_code"] for ex in exams])
        .execute()
        .data
        or []
    )
    existing_id_by_code = {r["exam_code"]: r["id"] for r in existing_exams}

    exam_rows: List[Dict[str, Any]] = []
    for ex in exams:
        m = ex["exam_metadata"]
        row: Dict[str, Any] = {
            "exam_code": m["exam_code"],
            "level": m["level"],
            "test_number": int(m["test_number"]),
            "title": m["title"],
            "is_premium": bool(m["is_premium"]),
            "total_time_minutes": int(m["total_time_minutes"]),
            "total_score_required": int(m["total_score_required"]),
            "max_total_score": int(m["max_total_score"]),
            "sectional_minimums": m["sectional_minimums"],
            "is_published": bool(m.get("is_published", True)),
        }
        if m["exam_code"] in existing_id_by_code:
            row["id"] = existing_id_by_code[m["exam_code"]]
        exam_rows.append(row)

    upserted_exams = batch_upsert(sb, "exams", exam_rows, "exam_code")
    exam_id_map = {r["exam_code"]: r["id"] for r in upserted_exams}
    print(f"[1/5] Upserted {len(exam_id_map)} exams (UUIDs preserved).")

    sec_rows: List[Dict[str, Any]] = []
    for ex in exams:
        eid = exam_id_map[ex["exam_metadata"]["exam_code"]]
        for sec in ex["sections"]:
            sec_code = str(sec["section_code"])
            default_cat = "listening" if sec_code == "LISTENING" else "language_knowledge_and_reading"
            sec_rows.append(
                {
                    "exam_id": eid,
                    "section_number": int(sec["section_number"]),
                    "section_code": sec_code,
                    "scoring_category": sec.get("scoring_category", default_cat),
                    "section_title_ja": sec["section_title_ja"],
                    "section_title_en": sec["section_title_en"],
                    "time_limit_minutes": int(sec["time_limit_minutes"]),
                }
            )
    upserted_secs = batch_upsert(sb, "exam_sections", sec_rows, "exam_id,section_number")
    sec_id_map: Dict[Tuple[str, int], str] = {
        (r["exam_id"], int(r["section_number"])): r["id"] for r in upserted_secs
    }
    print(f"[2/5] Upserted {len(sec_id_map)} exam_sections.")

    mg_rows: List[Dict[str, Any]] = []
    for ex in exams:
        eid = exam_id_map[ex["exam_metadata"]["exam_code"]]
        for sec in ex["sections"]:
            sid = sec_id_map[(eid, int(sec["section_number"]))]
            for mg in sec["mondai_groups"]:
                mg_rows.append(
                    {
                        "section_id": sid,
                        "mondai_number": int(mg["mondai_number"]),
                        "question_type": mg["question_type"],
                        "instruction_ja": mg["instruction_ja"],
                        "passage_html": mg.get("passage_html"),
                    }
                )
    upserted_mgs = batch_upsert(sb, "mondai_groups", mg_rows, "section_id,mondai_number")
    mg_id_map: Dict[Tuple[str, int], str] = {
        (r["section_id"], int(r["mondai_number"])): r["id"] for r in upserted_mgs
    }
    print(f"[3/5] Upserted {len(mg_id_map)} mondai_groups.")

    q_rows: List[Dict[str, Any]] = []
    active_mg_ids: Set[str] = set()
    active_q_pairs: Set[Tuple[str, int]] = set()
    for ex in exams:
        eid = exam_id_map[ex["exam_metadata"]["exam_code"]]
        for sec in ex["sections"]:
            sid = sec_id_map[(eid, int(sec["section_number"]))]
            for mg in sec["mondai_groups"]:
                mgid = mg_id_map[(sid, int(mg["mondai_number"]))]
                active_mg_ids.add(mgid)
                for q in mg["questions"]:
                    q_num = int(q["question_number"])
                    active_q_pairs.add((mgid, q_num))
                    q_rows.append(
                        {
                            "mondai_group_id": mgid,
                            "question_number": q_num,
                            "prompt_html": q["prompt_html"],
                            "options": q["options"],
                            "correct_option": int(q["correct_option"]),
                            "correct_sequence": q.get("correct_sequence"),
                            "points": int(q.get("points", 1)),
                            "audio_url": q.get("audio_url"),
                            "image_url": q.get("image_url"),
                            "transcript_ja": q.get("transcript_ja"),
                            "explanation": q.get("explanation") or {},
                        }
                    )
    batch_upsert(sb, "questions", q_rows, "mondai_group_id,question_number")
    print(f"[4/5] Upserted {len(q_rows)} questions.")

    pruned_qs = 0
    for mgid in active_mg_ids:
        existing_qs = (
            sb.table("questions")
            .select("id,question_number")
            .eq("mondai_group_id", mgid)
            .execute()
            .data
            or []
        )
        for eq in existing_qs:
            if (mgid, int(eq["question_number"])) not in active_q_pairs:
                sb.table("questions").delete().eq("id", eq["id"]).execute()
                pruned_qs += 1

    print(f"[5/5] Pruned {pruned_qs} stale question row(s). Live verification summary:")
    for code in sorted(exam_id_map):
        eid = exam_id_map[code]
        s_ids = [r["id"] for r in (sb.table("exam_sections").select("id").eq("exam_id", eid).execute().data or [])]
        m_ids = []
        if s_ids:
            m_ids = [r["id"] for r in (sb.table("mondai_groups").select("id").in_("section_id", s_ids).execute().data or [])]
        q_cnt = 0
        if m_ids:
            q_cnt = len(sb.table("questions").select("id").in_("mondai_group_id", m_ids).execute().data or [])
        print(f"  {code}: {len(s_ids)} sections | {len(m_ids)} mondai_groups | {q_cnt} questions")


if __name__ == "__main__":
    main()
