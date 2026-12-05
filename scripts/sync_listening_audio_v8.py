#!/usr/bin/env python3
"""
NihonSync JLPT/NAT Authentic Listening Audio Pipeline (_v8.mp3)
---------------------------------------------------------------
Generates exam-authentic Japanese listening tracks using edge-tts + ffmpeg:
  - Mondai 1 & 2:
      Question # (X番) -> Narrator reads prompt -> 2.0s pause ->
      Soft 2-note "pin-pon" chime -> Multi-speaker dialogue ->
      1.0s pause -> Narrator repeats prompt
  - Mondai 3 (Verbal Expressions / 発話表現):
      Question # (X番) -> Narrator reads situation + なんと言いますか ->
      1.5s pause -> Pin-pon chime -> Options 1・2・3
  - Mondai 4 (Quick Response / 即時応答):
      Question # (X番) -> Pin-pon chime -> Speaker utterance ->
      0.9s pause -> Options 1・2・3 (opposite-gender reply voice)

Uploads versioned *_v8.mp3 tracks to Supabase Storage ('jlpt-media') and
updates public.questions.audio_url in batches with checkpoint resume.
"""

import argparse
import asyncio
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import time
import wave
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

import edge_tts
from dotenv import load_dotenv
from supabase import Client, create_client

load_dotenv(".env.local")
load_dotenv(".env")

BUCKET = "jlpt-media"
VERSION_TAG = "v8"
CACHE_ROOT = Path(f"data/generated_listening_audio_{VERSION_TAG}")
ASSETS_DIR = CACHE_ROOT / "_assets"
CHECKPOINT_FILE = CACHE_ROOT / "_checkpoint.json"

OPTION_READINGS_JA = {
    1: "いち。",
    2: "に。",
    3: "さん。",
    4: "よん。",
}

SPEAKER_LINE_RE = re.compile(r"^\s*([^：:\n]{1,16})[：:]\s*(.+?)\s*$")


def get_supabase() -> Client:
    url = os.getenv("NEXT_PUBLIC_SUPABASE_URL") or os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        print("ERROR: Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.", file=sys.stderr)
        sys.exit(1)
    return create_client(url, key)


def chunked(items: Sequence[Any], size: int) -> List[Sequence[Any]]:
    return [items[i : i + size] for i in range(0, len(items), size)]


def fetch_paginated(
    sb: Client,
    table: str,
    filter_col: str,
    filter_vals: List[Any],
    select_cols: str = "*",
) -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    for batch in chunked(filter_vals, 50):
        offset = 0
        while True:
            res = (
                sb.table(table)
                .select(select_cols)
                .in_(filter_col, list(batch))
                .range(offset, offset + 999)
                .execute()
            )
            data = res.data or []
            rows.extend(data)
            if len(data) < 1000:
                break
            offset += 1000
    return rows


def clean_japanese_text(raw: Any) -> str:
    text = str(raw or "")
    # Remove furigana <rt> / <rp> so Japanese TTS does not read kanji twice
    text = re.sub(r"<rt>.*?</rt>", "", text, flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r"<rp>.*?</rp>", "", text, flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r"<[^>]+>", "", text)
    text = text.replace("\u3000", " ")
    text = re.sub(r"\s+", " ", text).strip()
    return text


def is_placeholder_prompt(prompt: str) -> bool:
    if not prompt:
        return True
    if prompt.startswith("（") and prompt.endswith("）"):
        return True
    if prompt.startswith("(") and prompt.endswith(")"):
        return True
    for marker in ("音声を", "おんせいを", "Audio Only", "いい へんじを えらんで"):
        if marker in prompt:
            return True
    return False


def load_checkpoint() -> Set[str]:
    if not CHECKPOINT_FILE.exists():
        return set()
    try:
        data = json.loads(CHECKPOINT_FILE.read_text(encoding="utf-8"))
        return set(data.get("synced", []))
    except Exception:
        return set()


def save_checkpoint(synced: Set[str]) -> None:
    CACHE_ROOT.mkdir(parents=True, exist_ok=True)
    CHECKPOINT_FILE.write_text(
        json.dumps({"version": VERSION_TAG, "synced": sorted(synced)}, indent=2),
        encoding="utf-8",
    )


def parse_set_range(spec: str) -> Set[int]:
    result: Set[int] = set()
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            lo, hi = part.split("-", 1)
            result.update(range(int(lo), int(hi) + 1))
        else:
            result.add(int(part))
    return result


def ensure_audio_assets() -> Dict[str, Path]:
    """Generate reusable soft 2-note 'pin-pon' chime + exact silence MP3 assets."""
    if not shutil.which("ffmpeg"):
        print("ERROR: ffmpeg is required. Install it via: apk add --no-cache ffmpeg", file=sys.stderr)
        sys.exit(1)

    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    assets: Dict[str, Path] = {}

    # 1. Soft Japanese Exam 2-Note "Pin-Pon" Chime (G5 783.99Hz -> E5 659.25Hz)
    chime_wav = ASSETS_DIR / "pinpon.wav"
    chime_mp3 = ASSETS_DIR / "pinpon.mp3"
    if not chime_mp3.exists():
        sample_rate = 24000
        duration = 0.92
        num_samples = int(sample_rate * duration)
        frames = bytearray()

        for i in range(num_samples):
            t = i / sample_rate
            sig = 0.0
            # Note 1 ("Pin"): G5 (783.99 Hz) with gentle 2nd harmonic
            if 0.0 <= t < 0.42:
                env1 = min(1.0, t / 0.010) * math.exp(-t * 6.2)
                sig += (
                    0.88 * math.sin(2.0 * math.pi * 783.99 * t)
                    + 0.12 * math.sin(2.0 * math.pi * 1567.98 * t)
                ) * 0.28 * env1
            # Note 2 ("Pon"): E5 (659.25 Hz) warm lingering decay
            if t >= 0.25:
                t2 = t - 0.25
                env2 = min(1.0, t2 / 0.010) * math.exp(-t2 * 4.4)
                sig += (
                    0.88 * math.sin(2.0 * math.pi * 659.25 * t2)
                    + 0.12 * math.sin(2.0 * math.pi * 1318.51 * t2)
                ) * 0.30 * env2

            sample_val = max(-1.0, min(1.0, sig))
            frames.extend(struct.pack("<h", int(sample_val * 32767)))

        with wave.open(str(chime_wav), "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sample_rate)
            wf.writeframes(bytes(frames))

        subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error",
                "-i", str(chime_wav),
                "-ar", "24000", "-ac", "1", "-c:a", "libmp3lame", "-b:a", "48k",
                str(chime_mp3),
            ],
            check=True,
        )
        chime_wav.unlink(missing_ok=True)
    assets["CHIME"] = chime_mp3

    # 2. Exact Silence Clips (in seconds)
    for key, sec in (
        ("SIL_025", "0.25"),
        ("SIL_045", "0.45"),
        ("SIL_055", "0.55"),
        ("SIL_075", "0.75"),
        ("SIL_090", "0.90"),
        ("SIL_100", "1.00"),
        ("SIL_150", "1.50"),
        ("SIL_200", "2.00"),
    ):
        sil_mp3 = ASSETS_DIR / f"{key.lower()}.mp3"
        if not sil_mp3.exists():
            subprocess.run(
                [
                    "ffmpeg", "-y", "-v", "error",
                    "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono",
                    "-t", sec,
                    "-ar", "24000", "-ac", "1", "-c:a", "libmp3lame", "-b:a", "48k",
                    str(sil_mp3),
                ],
                check=True,
            )
        assets[key] = sil_mp3

    return assets


async def build_role_voice_map() -> Dict[str, Tuple[str, str, str]]:
    """Assign distinct Japanese neural voices per role (voice, rate, pitch)."""
    available: Set[str] = set()
    try:
        voices = await edge_tts.list_voices()
        available = {
            v["ShortName"]
            for v in voices
            if str(v.get("Locale", "")).lower().startswith("ja-jp")
        }
    except Exception:
        available = set()

    def pick(candidates: List[str], fallback: str) -> str:
        for c in candidates:
            if c in available:
                return c
        return fallback

    female_main = pick(["ja-JP-NanamiNeural"], "ja-JP-NanamiNeural")
    female_alt = pick(["ja-JP-MayuNeural", "ja-JP-AoiNeural", "ja-JP-ShioriNeural"], female_main)
    male_main = pick(["ja-JP-KeitaNeural"], "ja-JP-KeitaNeural")
    male_alt = pick(["ja-JP-DaichiNeural", "ja-JP-NaokiNeural"], male_main)

    return {
        "NARRATOR": (female_main, "-6%", "-2Hz"),
        "FEMALE": (female_alt, "-2%", "+3Hz" if female_alt == female_main else "+0Hz"),
        "MALE": (male_main, "-2%", "+0Hz"),
        "TEACHER": (male_alt, "-6%", "-5Hz" if male_alt == male_main else "-2Hz"),
        "STUDENT": (female_alt, "+0%", "+6Hz" if female_alt == female_main else "+2Hz"),
    }


def classify_role(speaker_label: str) -> str:
    s = speaker_label.strip()
    if any(k in s for k in ("ナレーター", "アナウンサー", "放送", "司会", "Narrator")):
        return "NARRATOR"
    if any(k in s for k in ("先生", "教師", "教授", "部長", "課長", "店長", "医者", "店員", "駅員", "係員")):
        return "TEACHER"
    if any(k in s for k in ("学生", "生徒", "子供", "子ども", "客")):
        return "STUDENT"
    if any(k in s for k in ("女", "母", "姉", "妹", "妻", "娘", "女性")):
        return "FEMALE"
    if any(k in s for k in ("男", "父", "兄", "弟", "夫", "息子", "男性")):
        return "MALE"
    return "FEMALE"


def parse_script_lines(transcript_ja: str) -> List[Tuple[str, str]]:
    turns: List[Tuple[str, str]] = []
    for raw_line in (transcript_ja or "").splitlines():
        line = clean_japanese_text(raw_line)
        if not line:
            continue
        m = SPEAKER_LINE_RE.match(line)
        if m:
            role = classify_role(m.group(1))
            spoken = m.group(2).strip()
            if spoken:
                turns.append((role, spoken))
        else:
            turns.append(("NARRATOR", line))
    return turns


def build_timeline_segments(
    q: Dict[str, Any],
    mondai_number: int,
    q_type: str,
    spoken_num: int,
) -> List[Tuple[str, str]]:
    """
    Returns ordered timeline items:
      ("SPEECH:<ROLE>", "<japanese text>")
      ("ASSET", "<CHIME|SIL_xxx>")
    """
    segs: List[Tuple[str, str]] = []
    prompt = clean_japanese_text(q.get("prompt_html"))
    has_prompt = not is_placeholder_prompt(prompt)
    script_turns = parse_script_lines(str(q.get("transcript_ja") or ""))
    options = sorted(
        (q.get("options") or []),
        key=lambda o: int(o.get("index", 0)),
    )

    is_m3 = q_type == "verbal_expressions" or mondai_number == 3
    is_m4 = q_type == "quick_response" or mondai_number == 4

    # Opening question number (e.g., 1番。)
    segs.append(("SPEECH:NARRATOR", f"{spoken_num}番。"))
    segs.append(("ASSET", "SIL_045"))

    if is_m3:
        # Mondai 3: Narrator reads situation + なんと言いますか -> 1.5s -> Pin-Pon Chime -> Options 1・2・3
        situation = ""
        for role, text in script_turns:
            if role == "NARRATOR" and text:
                situation = text
                break
        if not situation and has_prompt:
            situation = prompt
        elif not situation and script_turns:
            situation = " ".join(t for _, t in script_turns)

        if situation:
            segs.append(("SPEECH:NARRATOR", situation))
            segs.append(("ASSET", "SIL_150"))

        segs.append(("ASSET", "CHIME"))
        segs.append(("ASSET", "SIL_055"))

        # Alternate speaker voice by question parity for natural variety
        opt_role = "MALE" if spoken_num % 2 == 1 else "FEMALE"
        for i, opt in enumerate(options):
            idx = int(opt.get("index", i + 1))
            opt_text = clean_japanese_text(opt.get("text"))
            if not opt_text:
                continue
            segs.append(("SPEECH:NARRATOR", OPTION_READINGS_JA.get(idx, f"{idx}。")))
            segs.append(("ASSET", "SIL_025"))
            segs.append((f"SPEECH:{opt_role}", opt_text))
            segs.append(("ASSET", "SIL_075"))

    elif is_m4:
        # Mondai 4: Pin-Pon Chime -> Speaker utterance -> 0.9s -> Options 1・2・3
        segs.append(("ASSET", "CHIME"))
        segs.append(("ASSET", "SIL_045"))

        primary_role = "MALE"
        if script_turns:
            primary_role = script_turns[0][0]
            for idx_t, (role, text) in enumerate(script_turns):
                segs.append((f"SPEECH:{role}", text))
                if idx_t < len(script_turns) - 1:
                    segs.append(("ASSET", "SIL_045"))
        elif has_prompt:
            segs.append(("SPEECH:MALE", prompt))

        segs.append(("ASSET", "SIL_090"))

        # Opposite-gender reply voice for authentic JLPT quick-response cadence
        reply_role = "FEMALE" if primary_role in ("MALE", "TEACHER") else "MALE"
        for i, opt in enumerate(options):
            idx = int(opt.get("index", i + 1))
            opt_text = clean_japanese_text(opt.get("text"))
            if not opt_text:
                continue
            segs.append(("SPEECH:NARRATOR", OPTION_READINGS_JA.get(idx, f"{idx}。")))
            segs.append(("ASSET", "SIL_025"))
            segs.append((f"SPEECH:{reply_role}", opt_text))
            segs.append(("ASSET", "SIL_075"))

    else:
        # Mondai 1 & 2:
        # Question # + Narrator reads prompt -> 2.0s pause -> Pin-Pon Chime ->
        # Multi-speaker dialogue -> 1.0s pause -> Narrator repeats prompt
        if has_prompt:
            segs.append(("SPEECH:NARRATOR", prompt))
            segs.append(("ASSET", "SIL_200"))

        segs.append(("ASSET", "CHIME"))
        segs.append(("ASSET", "SIL_055"))

        # Filter out any leading narrator turn that duplicates the prompt
        dialogue_turns = list(script_turns)
        if dialogue_turns and has_prompt and dialogue_turns[0][0] == "NARRATOR":
            if dialogue_turns[0][1].replace(" ", "") == prompt.replace(" ", ""):
                dialogue_turns = dialogue_turns[1:]

        for idx_t, (role, text) in enumerate(dialogue_turns):
            segs.append((f"SPEECH:{role}", text))
            if idx_t < len(dialogue_turns) - 1:
                segs.append(("ASSET", "SIL_055"))

        if has_prompt:
            segs.append(("ASSET", "SIL_100"))
            segs.append(("SPEECH:NARRATOR", prompt))

        segs.append(("ASSET", "SIL_045"))

    return segs


async def tts_to_mp3_with_retry(
    text: str,
    voice: str,
    rate: str,
    pitch: str,
    out_path: Path,
    max_attempts: int = 4,
) -> None:
    last_err: Optional[Exception] = None
    for attempt in range(1, max_attempts + 1):
        try:
            comm = edge_tts.Communicate(text=text, voice=voice, rate=rate, pitch=pitch)
            await comm.save(str(out_path))
            if out_path.exists() and out_path.stat().st_size > 200:
                return
            raise RuntimeError("Empty TTS MP3 output")
        except Exception as exc:
            last_err = exc
            if attempt < max_attempts:
                await asyncio.sleep(1.5 * attempt)
    raise RuntimeError(f"TTS failed after {max_attempts} attempts for '{text[:28]}': {last_err}")


async def render_question_mp3(
    timeline: List[Tuple[str, str]],
    role_voices: Dict[str, Tuple[str, str, str]],
    assets: Dict[str, Path],
    out_mp3: Path,
) -> None:
    out_mp3.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="ns_v8_") as tmp_dir:
        tmp = Path(tmp_dir)
        concat_entries: List[Path] = []
        speech_idx = 0

        for kind, payload in timeline:
            if kind == "ASSET":
                concat_entries.append(assets[payload].resolve())
            elif kind.startswith("SPEECH:"):
                role = kind.split(":", 1)[1]
                voice, rate, pitch = role_voices.get(role, role_voices["NARRATOR"])
                clip_path = tmp / f"clip_{speech_idx:03d}.mp3"
                speech_idx += 1
                await tts_to_mp3_with_retry(payload, voice, rate, pitch, clip_path)
                concat_entries.append(clip_path.resolve())

        concat_txt = tmp / "concat.txt"
        lines = [f"file '{p.as_posix()}'" for p in concat_entries]
        concat_txt.write_text("\n".join(lines) + "\n", encoding="utf-8")

        subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error",
                "-f", "concat", "-safe", "0", "-i", str(concat_txt),
                "-ar", "24000", "-ac", "1", "-c:a", "libmp3lame", "-b:a", "48k",
                str(out_mp3),
            ],
            check=True,
        )


def upload_mp3_with_retry(sb: Client, local_mp3: Path, storage_path: str) -> None:
    data = local_mp3.read_bytes()
    last_err: Optional[Exception] = None
    for attempt in range(1, 5):
        try:
            sb.storage.from_(BUCKET).upload(
                path=storage_path,
                file=data,
                file_options={"content-type": "audio/mpeg", "upsert": "true"},
            )
            return
        except Exception as exc:
            last_err = exc
            time.sleep(1.5 * attempt)
    raise RuntimeError(f"Storage upload failed for {storage_path}: {last_err}")


def batch_upsert_questions(sb: Client, rows: List[Dict[str, Any]]) -> None:
    for batch in chunked(rows, 50):
        last_err: Optional[Exception] = None
        for attempt in range(1, 5):
            try:
                sb.table("questions").upsert(list(batch), on_conflict="id").execute()
                last_err = None
                break
            except Exception as exc:
                last_err = exc
                time.sleep(1.5 * attempt)
        if last_err:
            raise RuntimeError(f"DB upsert failed: {last_err}")


async def process_exam(
    sb: Client,
    exam: Dict[str, Any],
    questions: List[Dict[str, Any]],
    mg_meta_by_id: Dict[str, Tuple[int, str]],
    role_voices: Dict[str, Tuple[str, str, str]],
    assets: Dict[str, Path],
    synced: Set[str],
    concurrency: int,
    numbering: str,
    force: bool,
) -> Tuple[int, int]:
    level_lower = str(exam["level"]).lower()
    test_num = int(exam["test_number"])
    exam_code = str(exam["exam_code"])

    # Sort deterministically by (mondai_number, question_number)
    ordered_qs = sorted(
        questions,
        key=lambda q: (
            mg_meta_by_id.get(q["mondai_group_id"], (99, ""))[0],
            int(q["question_number"]),
        ),
    )

    # Track per-mondai local question number if --numbering mondai is selected
    mondai_counters: Dict[int, int] = {}
    tasks_spec: List[Tuple[Dict[str, Any], int, str, int, str, Path]] = []
    for q in ordered_qs:
        m_num, q_type = mg_meta_by_id.get(q["mondai_group_id"], (1, ""))
        mondai_counters[m_num] = mondai_counters.get(m_num, 0) + 1
        spoken_num = (
            mondai_counters[m_num] if numbering == "mondai" else int(q["question_number"])
        )
        storage_path = (
            f"jlpt/{level_lower}/mock{test_num:02d}/"
            f"listening_q{int(q['question_number'])}_{VERSION_TAG}.mp3"
        )
        local_mp3 = CACHE_ROOT / storage_path
        tasks_spec.append((q, m_num, q_type, spoken_num, storage_path, local_mp3))

    sem = asyncio.Semaphore(concurrency)

    async def synth_one(
        spec: Tuple[Dict[str, Any], int, str, int, str, Path]
    ) -> Tuple[Dict[str, Any], str, Path, bool]:
        q, m_num, q_type, spoken_num, storage_path, local_mp3 = spec
        already_synced = (
            not force
            and storage_path in synced
            and q.get("audio_url") == storage_path
            and local_mp3.exists()
            and local_mp3.stat().st_size > 1000
        )
        if already_synced:
            return q, storage_path, local_mp3, True

        async with sem:
            if force or not (local_mp3.exists() and local_mp3.stat().st_size > 1000):
                timeline = build_timeline_segments(q, m_num, q_type, spoken_num)
                await render_question_mp3(timeline, role_voices, assets, local_mp3)
        return q, storage_path, local_mp3, False

    print(f"\n=== {exam_code} ({len(tasks_spec)} listening tracks -> _{VERSION_TAG}.mp3) ===")
    results = await asyncio.gather(*(synth_one(s) for s in tasks_spec))

    to_update: List[Dict[str, Any]] = []
    newly_done = 0
    skipped = 0

    for q, storage_path, local_mp3, was_skipped in results:
        if was_skipped:
            skipped += 1
            continue
        upload_mp3_with_retry(sb, local_mp3, storage_path)
        updated_row = dict(q)
        updated_row["audio_url"] = storage_path
        to_update.append(updated_row)
        synced.add(storage_path)
        newly_done += 1
        kb = local_mp3.stat().st_size / 1024.0
        print(f"  [SYNCED] {exam_code} Q{q['question_number']:<2d} -> {storage_path} ({kb:.1f} KB)")

    if to_update:
        batch_upsert_questions(sb, to_update)
        save_checkpoint(synced)
        print(f"  [DB] Updated {len(to_update)} questions.audio_url rows for {exam_code}.")

    return newly_done, skipped


def print_live_coverage(sb: Client, target_levels: List[str], target_sets: Set[int]) -> None:
    exams = (
        sb.table("exams")
        .select("id,exam_code,level,test_number")
        .in_("level", target_levels)
        .order("level")
        .order("test_number")
        .execute()
        .data
        or []
    )
    exams = [e for e in exams if int(e["test_number"]) in target_sets]
    if not exams:
        return

    secs = fetch_paginated(sb, "exam_sections", "exam_id", [e["id"] for e in exams], "id,exam_id,section_code")
    list_secs = [s for s in secs if s.get("section_code") == "LISTENING"]
    mgs = fetch_paginated(sb, "mondai_groups", "section_id", [s["id"] for s in list_secs], "id,section_id")
    qs = fetch_paginated(sb, "questions", "mondai_group_id", [m["id"] for m in mgs], "id,mondai_group_id,audio_url")

    sec_to_exam = {s["id"]: s["exam_id"] for s in list_secs}
    mg_to_exam = {m["id"]: sec_to_exam[m["section_id"]] for m in mgs}
    exam_by_id = {e["id"]: e for e in exams}

    totals: Dict[str, List[int]] = {}
    for q in qs:
        code = exam_by_id[mg_to_exam[q["mondai_group_id"]]]["exam_code"]
        totals.setdefault(code, [0, 0])
        totals[code][1] += 1
        if f"_{VERSION_TAG}.mp3" in str(q.get("audio_url") or ""):
            totals[code][0] += 1

    print(f"\n=== LIVE _{VERSION_TAG}.mp3 COVERAGE IN SUPABASE ===")
    grand_ok = 0
    grand_all = 0
    for code in sorted(totals):
        ok, all_n = totals[code]
        grand_ok += ok
        grand_all += all_n
        print(f"  {code:<18}: {ok:2d}/{all_n:2d} have _{VERSION_TAG}.mp3")
    print(f"  TOTAL             : {grand_ok}/{grand_all} tracks live")


async def run(args: argparse.Namespace) -> None:
    sb = get_supabase()
    levels = [lvl.strip().upper() for lvl in args.levels.split(",") if lvl.strip()]
    target_sets = parse_set_range(args.sets)

    assets = ensure_audio_assets()
    role_voices = await build_role_voice_map()
    synced = set() if args.force else load_checkpoint()

    print("Voice Role Map:")
    for role, cfg in role_voices.items():
        print(f"  {role:<10} -> voice={cfg[0]} rate={cfg[1]} pitch={cfg[2]}")

    exams = (
        sb.table("exams")
        .select("id,exam_code,level,test_number")
        .in_("level", levels)
        .order("level")
        .order("test_number")
        .execute()
        .data
        or []
    )
    target_exams = [e for e in exams if int(e["test_number"]) in target_sets]
    if not target_exams:
        print("No matching exams found in Supabase.")
        return

    secs = fetch_paginated(
        sb, "exam_sections", "exam_id", [e["id"] for e in target_exams], "id,exam_id,section_code"
    )
    list_secs = [s for s in secs if s.get("section_code") == "LISTENING"]
    mgs = fetch_paginated(
        sb, "mondai_groups", "section_id", [s["id"] for s in list_secs], "id,section_id,mondai_number,question_type"
    )
    qs = fetch_paginated(sb, "questions", "mondai_group_id", [m["id"] for m in mgs], "*")

    sec_to_exam = {s["id"]: s["exam_id"] for s in list_secs}
    mg_to_exam = {m["id"]: sec_to_exam[m["section_id"]] for m in mgs}
    mg_meta_by_id = {
        m["id"]: (int(m["mondai_number"]), str(m.get("question_type") or ""))
        for m in mgs
    }

    qs_by_exam: Dict[str, List[Dict[str, Any]]] = {e["id"]: [] for e in target_exams}
    for q in qs:
        eid = mg_to_exam.get(q["mondai_group_id"])
        if eid in qs_by_exam:
            qs_by_exam[eid].append(q)

    total_new = 0
    total_skip = 0
    for exam in target_exams:
        exam_qs = qs_by_exam.get(exam["id"], [])
        if not exam_qs:
            continue
        done, skipped = await process_exam(
            sb=sb,
            exam=exam,
            questions=exam_qs,
            mg_meta_by_id=mg_meta_by_id,
            role_voices=role_voices,
            assets=assets,
            synced=synced,
            concurrency=args.concurrency,
            numbering=args.numbering,
            force=args.force,
        )
        total_new += done
        total_skip += skipped

    print(f"\nRUN COMPLETE: {total_new} newly synced | {total_skip} skipped.")
    print_live_coverage(sb, levels, target_sets)


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate & sync authentic JLPT/NAT _v8.mp3 listening audio.")
    parser.add_argument("--levels", default="N5,N4", help="Comma-separated levels (default: N5,N4)")
    parser.add_argument("--sets", default="1-2", help="Set range e.g. '1-2' or '1-20' (default: 1-2)")
    parser.add_argument("--concurrency", type=int, default=3, help="Parallel TTS workers (default: 3)")
    parser.add_argument("--numbering", choices=["section", "mondai"], default="section", help="Spoken question number style")
    parser.add_argument("--force", action="store_true", help="Force regenerate cached _v8.mp3 files")
    args = parser.parse_args()
    asyncio.run(run(args))


if __name__ == "__main__":
    main()
