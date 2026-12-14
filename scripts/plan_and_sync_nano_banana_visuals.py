#!/usr/bin/env python3
"""
Selective JLPT Listening Visual Planner & Supabase Sync (Nano Banana v12).
- Audits live Supabase curated listening questions (N5 01-20, N4 01-10).
- Classifies each question as: four_block, single_scene_arrow, or audio_only (NULL).
- Exports data/nano_banana_manifest.json with locked JLPT textbook style prompts.
- Syncs generated PNG/JPG sheets from data/nano_banana_sheets/ to jlpt-media by question UUID.
"""

import argparse
import html
import json
import os
import re
from pathlib import Path
from typing import Any
from dotenv import load_dotenv
from supabase import create_client

load_dotenv(".env.local")
load_dotenv()

JLPT_STYLE_LOCK = (
    "Official Japanese JLPT listening test booklet illustration. "
    "Strict monochrome black-and-white clean uniform ink line art on pure flat white background, "
    "minimal flat light-gray shading on clothing/furniture only, eye-level 2D textbook perspective, "
    "generic ordinary Japanese characters with natural proportions and simple neutral expressions, "
    "sparse uncluttered everyday background. "
    "ZERO speech bubbles, ZERO Japanese/English text, ZERO captions, ZERO screentones, ZERO color, ZERO watermarks."
)

# Keywords indicating Mondai 1/2 options are visualizable (objects, actions, places, times, counts)
VISUAL_HINT_RE = re.compile(
    r"(時|分|曜|日|人|円|番|階|駅|店|部屋|机|いす|箱|紙|本|ペン|えんぴつ|かばん|傘|"
    r"シャツ|コート|靴|めがね|電車|バス|自転車|車|地図|道|左|右|前|後ろ|上|下|中|外|"
    r"食べ|飲み|買い|持ち|書き|読み|洗い|掃除|運び|閉め|開け|座り|立ち|歩き|並び|"
    r"肉|魚|野菜|パン|コーヒー|お茶|牛乳|卵|ケーキ|りんご|びん|ごみ|新聞|写真|花|犬|猫)"
)

# Abstract/reason markers that are typically text-only in Mondai 2 (unless concrete actions exist)
ABSTRACT_ONLY_RE = re.compile(r"(から$|ので$|ため$|と思う|と言った|気持ち|理由)")


def clean_text(raw: str | None) -> str:
    return re.sub(r"<[^>]+>", "", html.unescape(raw or "")).strip()


def classify_visual_need(mondai_num: int, q_type: str, prompt: str, options: list[dict[str, Any]]) -> str:
    qt = (q_type or "").lower()
    if mondai_num == 4 or "即時応答" in qt or "quick response" in qt:
        return "audio_only"
    if mondai_num == 3 or "発話表現" in qt or "verbal expression" in qt:
        return "single_scene_arrow"
    if mondai_num in (1, 2):
        opt_texts = [clean_text(str(o.get("text", ""))) for o in options]
        joined = " ".join(opt_texts)
        if not opt_texts:
            return "audio_only"
        # Mondai 1 (Task-based) almost always benefits from a 4-panel visual sheet unless purely abstract
        if mondai_num == 1:
            return "four_block"
        # Mondai 2 (Point comprehension): exclude reason (...から/ので) items; check prompt+options for visual items
        visual_hits = sum(1 for t in opt_texts if VISUAL_HINT_RE.search(t))
        abstract_hits = sum(1 for t in opt_texts if ABSTRACT_ONLY_RE.search(t))
        if abstract_hits >= 3:
            return "audio_only"
        if visual_hits >= 2:
            return "four_block"
        if VISUAL_HINT_RE.search(f"{prompt} {joined}") and len(max(opt_texts, key=len)) <= 18:
            return "four_block"
        return "audio_only"
    return "audio_only"


def build_nano_banana_prompt(layout: str, prompt_ja: str, transcript_ja: str, options: list[dict[str, Any]]) -> str:
    opt_lines = "\n".join(
        f"  Panel {o.get('index', i + 1)}: {clean_text(str(o.get('text', '')))}"
        for i, o in enumerate(options)
    )
    if layout == "single_scene_arrow":
        return (
            f"{JLPT_STYLE_LOCK}\n"
            f"LAYOUT: Single wide rectangular framed panel with a bold solid-black directional arrow "
            f"pointing clearly to the person who is about to speak.\n"
            f"SCENARIO (Japanese): {prompt_ja}\n"
            f"CONTEXT: {transcript_ja[:240]}"
        )
    return (
        f"{JLPT_STYLE_LOCK}\n"
        f"LAYOUT: 2x2 rectangular grid with crisp black panel borders and bold black numbers 1, 2, 3, 4 "
        f"in the top-left corner of each panel. Keep the SAME character and room anchor across all 4 panels, "
        f"changing only the tested action/object per panel.\n"
        f"QUESTION (Japanese): {prompt_ja}\n"
        f"PANELS TO DEPICT:\n{opt_lines}"
    )


def fetch_curated_listening_rows(sb, levels: list[str], max_sets: dict[str, int]) -> list[dict[str, Any]]:
    exams = (
        sb.table("exams")
        .select("id, exam_code, level, test_number")
        .in_("level", levels)
        .order("level")
        .order("test_number")
        .execute()
        .data
        or []
    )
    rows: list[dict[str, Any]] = []
    for ex in exams:
        lvl = ex["level"]
        num = int(ex["test_number"])
        if num > max_sets.get(lvl, 0):
            continue
        sec_res = (
            sb.table("exam_sections")
            .select("id")
            .eq("exam_id", ex["id"])
            .eq("section_code", "LISTENING")
            .maybe_single()
            .execute()
        )
        if not sec_res.data:
            continue
        mgs = (
            sb.table("mondai_groups")
            .select("id, mondai_number, question_type")
            .eq("section_id", sec_res.data["id"])
            .order("mondai_number")
            .execute()
            .data
            or []
        )
        for mg in mgs:
            qs = (
                sb.table("questions")
                .select("id, question_number, prompt_html, options, transcript_ja, image_url, audio_url")
                .eq("mondai_group_id", mg["id"])
                .order("question_number")
                .execute()
                .data
                or []
            )
            for q in qs:
                rows.append({
                    "exam_code": ex["exam_code"],
                    "level": lvl,
                    "test_number": num,
                    "mondai_number": int(mg["mondai_number"]),
                    "question_type": mg.get("question_type", ""),
                    "question_id": q["id"],
                    "question_number": int(q["question_number"]),
                    "prompt_ja": clean_text(q.get("prompt_html")),
                    "options": q.get("options") or [],
                    "transcript_ja": clean_text(q.get("transcript_ja")),
                    "current_image_url": q.get("image_url"),
                    "current_audio_url": q.get("audio_url"),
                })
    return rows


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["audit", "sync"], default="audit")
    parser.add_argument("--levels", nargs="+", default=["N5", "N4"])
    parser.add_argument("--clear-audio-only", action="store_true", help="Set image_url=NULL for audio_only rows in sync mode")
    args = parser.parse_args()

    url = os.environ["NEXT_PUBLIC_SUPABASE_URL"]
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    sb = create_client(url, key)

    max_sets = {"N5": 20, "N4": 10}
    rows = fetch_curated_listening_rows(sb, args.levels, max_sets)

    manifest = []
    counts = {"four_block": 0, "single_scene_arrow": 0, "audio_only": 0}

    for r in rows:
        layout = classify_visual_need(r["mondai_number"], r["question_type"], r["prompt_ja"], r["options"])
        counts[layout] += 1
        lvl_low = r["level"].lower()
        mock_pad = f"{r['test_number']:02d}"
        q_pad = f"{r['question_number']:02d}"
        local_rel = f"data/nano_banana_sheets/{lvl_low}/mock{mock_pad}/q{q_pad}.png"
        storage_path = f"jlpt/{lvl_low}/mock{mock_pad}/listening_q{q_pad}_nb_v12.png"

        entry = {
            "question_id": r["question_id"],
            "exam_code": r["exam_code"],
            "level": r["level"],
            "test_number": r["test_number"],
            "mondai_number": r["mondai_number"],
            "question_number": r["question_number"],
            "layout": layout,
            "local_file": local_rel if layout != "audio_only" else None,
            "storage_path": storage_path if layout != "audio_only" else None,
            "prompt_ja": r["prompt_ja"],
            "nano_banana_prompt": (
                build_nano_banana_prompt(layout, r["prompt_ja"], r["transcript_ja"], r["options"])
                if layout != "audio_only"
                else None
            ),
        }
        manifest.append(entry)

    out_path = Path("data/nano_banana_manifest.json")
    out_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    print("=== LIVE CURATED LISTENING VISUAL AUDIT (N5 01-20, N4 01-10) ===")
    print(f"Total curated listening rows : {len(rows)}")
    print(f"  4-Block Sheets (1-4)       : {counts['four_block']}")
    print(f"  Single Scene + Arrow (M3)  : {counts['single_scene_arrow']}")
    print(f"  Audio-Only (image_url=NULL): {counts['audio_only']}")
    print(f"Saved manifest -> {out_path}")

    if args.mode == "sync":
        uploaded = 0
        cleared = 0
        for item in manifest:
            if item["layout"] == "audio_only":
                if args.clear_audio_only:
                    sb.table("questions").update({"image_url": None}).eq("id", item["question_id"]).execute()
                    cleared += 1
                continue
            local_png = Path(item["local_file"])
            local_jpg = local_png.with_suffix(".jpg")
            src_file = local_png if local_png.exists() else (local_jpg if local_jpg.exists() else None)
            if not src_file:
                continue
            ctype = "image/png" if src_file.suffix.lower() == ".png" else "image/jpeg"
            storage_path = item["storage_path"]
            if src_file.suffix.lower() == ".jpg":
                storage_path = storage_path.replace(".png", ".jpg")
            sb.storage.from_("jlpt-media").upload(
                path=storage_path,
                file=src_file.read_bytes(),
                file_options={"content-type": ctype, "upsert": "true"},
            )
            sb.table("questions").update({"image_url": storage_path}).eq("id", item["question_id"]).execute()
            uploaded += 1
            print(f"  [SYNCED] {item['exam_code']} Q{item['question_number']:02d} -> {storage_path}")
        print(f"SYNC COMPLETE: {uploaded} Nano Banana sheets uploaded | {cleared} audio-only rows cleared.")


if __name__ == "__main__":
    main()
