#!/usr/bin/env python3
"""
Read-only audit of NihonSync LISTENING questions across N5 and N4 mock exams:
- Verifies each question lives under section_code == 'LISTENING'
- Checks transcript_ja, options, and audio_url path alignment (jlpt/<lvl>/mockXX/listening_q<N>_*.mp3)
- Flags duplicate question_number rows inside the same listening section/mondai
- Optionally checks presence in Supabase Storage ('jlpt-media')
"""

import argparse
import os
import re
import sys
from collections import Counter, defaultdict
from typing import Any, Dict, List, Set

from dotenv import load_dotenv
from supabase import Client, create_client

BUCKET = "jlpt-media"
AUDIO_RE = re.compile(r"^jlpt/(n[45])/mock(\d{2})/listening_q(\d+)_([^/]+)\.mp3$")


def get_client() -> Client:
    load_dotenv(".env.local")
    load_dotenv(".env")
    url = os.getenv("NEXT_PUBLIC_SUPABASE_URL") or os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        print("ERROR: Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY", file=sys.stderr)
        sys.exit(1)
    return create_client(url, key)


def fetch_all(sb: Client, table: str, cols: str = "*") -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    offset = 0
    while True:
        res = sb.table(table).select(cols).range(offset, offset + 999).execute()
        data = res.data or []
        rows.extend(data)
        if len(data) < 1000:
            break
        offset += 1000
    return rows


def list_storage_prefix(sb: Client, prefix: str) -> Set[str]:
    found: Set[str] = set()
    try:
        items = sb.storage.from_(BUCKET).list(prefix) or []
        for it in items:
            name = it.get("name")
            if not name:
                continue
            full = f"{prefix}/{name}".strip("/")
            if it.get("id") is None:
                found.update(list_storage_prefix(sb, full))
            else:
                found.add(full)
    except Exception:
        pass
    return found


def main() -> None:
    parser = argparse.ArgumentParser(description="Audit listening question placement and audio_url paths.")
    parser.add_argument("--check-storage", action="store_true", help="Also verify audio_url files exist in jlpt-media bucket.")
    args = parser.parse_args()

    sb = get_client()
    exams = fetch_all(sb, "exams", "id,exam_code,level,test_number,is_published")
    sections = fetch_all(sb, "exam_sections", "id,exam_id,section_number,section_code,scoring_category")
    mondais = fetch_all(sb, "mondai_groups", "id,section_id,mondai_number,question_type")
    questions = fetch_all(sb, "questions", "id,mondai_group_id,question_number,audio_url,transcript_ja,options")

    exam_by_id = {e["id"]: e for e in exams}
    sec_by_id = {s["id"]: s for s in sections}
    mg_by_id = {m["id"]: m for m in mondais}

    mgs_by_sec: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for m in mondais:
        mgs_by_sec[m["section_id"]].append(m)

    qs_by_mg: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for q in questions:
        qs_by_mg[q["mondai_group_id"]].append(q)

    storage_files: Set[str] = set()
    if args.check_storage:
        storage_files = list_storage_prefix(sb, "jlpt")
        print(f"Loaded {len(storage_files)} files from Supabase Storage '{BUCKET}/jlpt'.")

    issues: List[str] = []
    exam_summaries: List[str] = []

    for ex in sorted(exams, key=lambda x: (str(x["level"]), int(x["test_number"]))):
        lvl = str(ex["level"])
        if lvl not in ("N4", "N5"):
            continue
        t_num = int(ex["test_number"])
        code = str(ex["exam_code"])

        ex_secs = [s for s in sections if s["exam_id"] == ex["id"]]
        list_secs = [s for s in ex_secs if s.get("section_code") == "LISTENING"]
        if len(list_secs) != 1:
            issues.append(f"{code}: expected 1 LISTENING section, found {len(list_secs)}")

        l_qs: List[Dict[str, Any]] = []
        for s in list_secs:
            if s.get("scoring_category") not in (None, "listening"):
                issues.append(f"{code}: LISTENING section has scoring_category={s.get('scoring_category')}")
            for mg in sorted(mgs_by_sec[s["id"]], key=lambda x: int(x["mondai_number"])):
                for q in sorted(qs_by_mg[mg["id"]], key=lambda x: int(x["question_number"])):
                    q_copy = dict(q)
                    q_copy["_mondai_num"] = int(mg["mondai_number"])
                    q_copy["_mondai_type"] = str(mg.get("question_type") or "")
                    l_qs.append(q_copy)

        num_counts = Counter(int(q["question_number"]) for q in l_qs)
        dupes = sorted(k for k, v in num_counts.items() if v > 1)
        if dupes:
            issues.append(f"{code}: duplicate listening question_number(s): {dupes}")

        exp_lvl = lvl.lower()
        exp_mock = f"{t_num:02d}"
        with_audio = 0
        version_counts: Counter = Counter()

        for q in l_qs:
            q_no = int(q["question_number"])
            url = str(q.get("audio_url") or "").strip()
            script = str(q.get("transcript_ja") or "").strip()
            opts = q.get("options") or []

            if not script:
                issues.append(f"{code} Q{q_no}: empty transcript_ja")
            if not isinstance(opts, list) or len(opts) not in (3, 4):
                issues.append(f"{code} Q{q_no}: unexpected option count ({len(opts) if isinstance(opts, list) else 'non-list'})")

            if not url:
                continue
            with_audio += 1
            m = AUDIO_RE.match(url)
            if not m:
                issues.append(f"{code} Q{q_no}: non-standard audio_url '{url}'")
            else:
                u_lvl, u_mock, u_q, u_ver = m.group(1), m.group(2), int(m.group(3)), m.group(4)
                version_counts[u_ver] += 1
                if u_lvl != exp_lvl or u_mock != exp_mock:
                    issues.append(f"{code} Q{q_no}: audio_url exam/level mismatch '{url}' (expected jlpt/{exp_lvl}/mock{exp_mock}/...)")
                if u_q != q_no:
                    issues.append(f"{code} Q{q_no}: audio_url Q{u_q} != question_number Q{q_no} ('{url}')")
                if args.check_storage and url not in storage_files:
                    issues.append(f"{code} Q{q_no}: audio_url missing in Storage '{url}'")

        ver_str = ", ".join(f"{k}:{v}" for k, v in sorted(version_counts.items())) or "none"
        exam_summaries.append(
            f"  {code:<18} | pub={str(ex.get('is_published')):<5} | listening_qs={len(l_qs):2d} | with_audio={with_audio:2d} | {ver_str}"
        )

    print("=== LISTENING PLACEMENT & AUDIO SUMMARY (N5 & N4) ===")
    for line in exam_summaries:
        print(line)

    print(f"\n=== AUDIT RESULT: {len(issues)} ISSUE(S) FOUND ===")
    for err in issues[:50]:
        print(f"  [!] {err}")
    if len(issues) > 50:
        print(f"  ... and {len(issues) - 50} more.")


if __name__ == "__main__":
    main()
