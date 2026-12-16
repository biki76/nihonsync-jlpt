#!/usr/bin/env python3
"""
Resumable 7-language explanation translator for NihonSync JLPT questions.
Translates `explanation.en` -> bn, hi, id, th, vi, zh, ko while preserving
Japanese terms, particles, and <ruby> tags.
Uses Cloudflare Workers AI first, falling back to Google Translate if needed.
"""
import argparse
import json
import os
import re
import sys
import time
from pathlib import Path
from typing import Any

import httpx
from dotenv import load_dotenv
from supabase import create_client

TARGET_LANGS = ("bn", "hi", "id", "th", "vi", "zh", "ko")
LANG_NAMES = {
    "bn": "Bengali",
    "hi": "Hindi",
    "id": "Indonesian",
    "th": "Thai",
    "vi": "Vietnamese",
    "zh": "Simplified Chinese",
    "ko": "Korean",
}
GOOGLE_LANG_MAP = {
    "bn": "bn",
    "hi": "hi",
    "id": "id",
    "th": "th",
    "vi": "vi",
    "zh": "zh-CN",
    "ko": "ko",
}

JP_OR_TAG_RE = re.compile(
    r"(<[^>]+>|[「『][^」』]{1,80}[」』]|[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff々〆ヶー]+)"
)


def parse_set_range(spec: str) -> set[int]:
    out: set[int] = set()
    for part in spec.split(","):
        part = part.strip()
        if "-" in part:
            a, b = part.split("-", 1)
            out.update(range(int(a), int(b) + 1))
        elif part:
            out.add(int(part))
    return out


def extract_json_obj(text: Any) -> dict[str, str] | None:
    if isinstance(text, dict):
        return {
            k: str(v).strip()
            for k, v in text.items()
            if k in TARGET_LANGS and isinstance(v, str) and v.strip()
        }
    if not isinstance(text, str):
        return None
    text = text.strip()
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end == -1 or end <= start:
        return None
    try:
        obj = json.loads(text[start : end + 1])
        if isinstance(obj, dict):
            return {
                k: str(v).strip()
                for k, v in obj.items()
                if k in TARGET_LANGS and isinstance(v, str) and v.strip()
            }
    except json.JSONDecodeError:
        return None
    return None


def translate_via_cloudflare(
    client: httpx.Client,
    account_id: str,
    api_token: str,
    en_text: str,
    missing_langs: list[str],
) -> tuple[dict[str, str], bool]:
    """Returns (translations_dict, quota_exhausted)."""
    lang_list = ", ".join(f'"{k}" ({LANG_NAMES[k]})' for k in missing_langs)
    prompt = (
        "Translate the following JLPT Japanese exam explanation from English into "
        f"these languages: {lang_list}.\n"
        "Rules:\n"
        "1. Keep ALL Japanese words, kanji, kana, romaji, and HTML/ruby tags verbatim.\n"
        "2. Return ONLY a valid JSON object mapping each requested language code to its translation.\n\n"
        f"English explanation:\n{en_text}"
    )
    url = (
        f"https://api.cloudflare.com/client/v4/accounts/{account_id}"
        "/ai/run/@cf/meta/llama-3.1-8b-instruct"
    )
    resp = None
    for attempt in range(3):
        try:
            resp = client.post(
                url,
                headers={"Authorization": f"Bearer {api_token}"},
                json={
                    "messages": [
                        {
                            "role": "system",
                            "content": "You are a precise multilingual JLPT tutor. Output valid JSON only.",
                        },
                        {"role": "user", "content": prompt},
                    ],
                    "max_tokens": 1400,
                    "temperature": 0.2,
                },
                timeout=45.0,
            )
            break
        except httpx.HTTPError:
            time.sleep(1.5 * (attempt + 1))
    if resp is None:
        return {}, False
    if resp.status_code in (429, 402):
        return {}, True
    if resp.status_code != 200:
        body = resp.text.lower()
        if "quota" in body or "limit" in body or "neuron" in body:
            return {}, True
        return {}, False

    data = resp.json()
    raw = data.get("result", {}).get("response", "")
    parsed = extract_json_obj(raw) or {}
    return parsed, False


def translate_via_google_free(
    client: httpx.Client, en_text: str, target_lang: str
) -> str | None:
    tokens: list[str] = []

    def _repl(m: re.Match[str]) -> str:
        idx = len(tokens)
        tokens.append(m.group(0))
        return f"[[JP{idx}]]"

    masked = JP_OR_TAG_RE.sub(_repl, en_text)
    resp = None
    for attempt in range(3):
        try:
            resp = client.get(
                "https://translate.googleapis.com/translate_a/single",
                params={
                    "client": "gtx",
                    "sl": "en",
                    "tl": GOOGLE_LANG_MAP[target_lang],
                    "dt": "t",
                    "q": masked,
                },
                timeout=20.0,
            )
            break
        except httpx.HTTPError:
            time.sleep(1.2 * (attempt + 1))
    if resp is None:
        return None
    if resp.status_code != 200:
        return None
    data = resp.json()
    translated = "".join(seg[0] for seg in (data[0] or []) if seg and seg[0])
    for idx, orig in enumerate(tokens):
        translated = translated.replace(f"[[JP{idx}]]", orig)
        translated = translated.replace(f"[[jp{idx}]]", orig)
    return translated.strip() or None


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--level", choices=["N5", "N4", "N3", "N2", "N1", "ALL"], default="ALL")
    parser.add_argument("--sets", default="1-20", help="e.g. 1-2 or 1,3,5")
    parser.add_argument("--limit", type=int, default=0, help="Max questions to process (0 = unlimited)")
    args = parser.parse_args()

    load_dotenv(".env.local")
    sb = create_client(
        os.environ["NEXT_PUBLIC_SUPABASE_URL"],
        os.environ["SUPABASE_SERVICE_ROLE_KEY"],
    )
    cf_account = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "").strip()
    cf_token = os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()
    use_cf = bool(cf_account and cf_token)

    target_sets = parse_set_range(args.sets)

    exams_q = sb.table("exams").select("id, exam_code, level, test_number")
    if args.level != "ALL":
        exams_q = exams_q.eq("level", args.level)
    exams = [
        e for e in exams_q.order("level").order("test_number").execute().data
        if e["test_number"] in target_sets
    ]

    if not exams:
        print("No matching exams found.")
        return

    exam_ids = [e["id"] for e in exams]
    sections = (
        sb.table("exam_sections")
        .select("id, exam_id")
        .in_("exam_id", exam_ids)
        .execute()
        .data
    )
    sec_ids = [s["id"] for s in sections]
    mgs: list[dict[str, Any]] = []
    for i in range(0, len(sec_ids), 100):
        mgs.extend(
            sb.table("mondai_groups")
            .select("id, section_id")
            .in_("section_id", sec_ids[i : i + 100])
            .execute()
            .data
        )
    mg_ids = [m["id"] for m in mgs]

    questions: list[dict[str, Any]] = []
    for i in range(0, len(mg_ids), 100):
        questions.extend(
            sb.table("questions")
            .select("id, explanation")
            .in_("mondai_group_id", mg_ids[i : i + 100])
            .execute()
            .data
        )

    pending: list[tuple[str, dict[str, Any], list[str]]] = []
    for q in questions:
        exp = q.get("explanation") or {}
        if not isinstance(exp, dict) or not str(exp.get("en", "")).strip():
            continue
        missing = [k for k in TARGET_LANGS if not str(exp.get(k, "")).strip()]
        if missing:
            pending.append((q["id"], dict(exp), missing))

    if args.limit > 0:
        pending = pending[: args.limit]

    print(f"Found {len(pending)} questions needing translation across {len(exams)} exams.")
    if not pending:
        return

    updated = 0
    cf_quota_hit = not use_cf
    with httpx.Client() as client:
        for idx, (qid, exp, missing) in enumerate(pending, start=1):
            en_text = str(exp["en"]).strip()
            new_vals: dict[str, str] = {}

            if not cf_quota_hit:
                cf_res, hit = translate_via_cloudflare(
                    client, cf_account, cf_token, en_text, missing
                )
                new_vals.update(cf_res)
                if hit:
                    cf_quota_hit = True
                    print("[INFO] Cloudflare quota reached -> switching to Google Translate fallback.")

            still_missing = [k for k in missing if k not in new_vals]
            for lang in still_missing:
                g_val = translate_via_google_free(client, en_text, lang)
                if g_val:
                    new_vals[lang] = g_val
                time.sleep(0.08)

            if new_vals:
                exp.update(new_vals)
                sb.table("questions").update({"explanation": exp}).eq("id", qid).execute()
                updated += 1

            if idx % 10 == 0 or idx == len(pending):
                print(f"  Progress: {idx}/{len(pending)} (DB updated: {updated})")

    print(f"DONE: Translated and updated {updated} questions.")


if __name__ == "__main__":
    main()
