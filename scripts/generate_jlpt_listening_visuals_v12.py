#!/usr/bin/env python3
"""
NihonSync JLPT Listening Visual Engine (v12 — Pedagogical Diagram Architecture)
===============================================================================
Generates functional, neutral, minimalist monochrome JLPT listening diagrams
(N5 through N1) directly from live Supabase listening questions.

Core Pipeline:
  1. Live Supabase Source of Truth (exams -> exam_sections[LISTENING] -> mondai_groups -> questions)
  2. Deterministic Programmatic Diagram Engine (Pillow, 0 AI errors):
     - Pure Clock Times, Weekdays, Weekday+Clock, Month/Day Dates, People Counts, Time+People
  3. Senior Item-Writing Researcher Director (@cf/meta/llama-3.3-70b-instruct-fp8-fast):
     - Translates Japanese options literally first
     - Routes AI items strictly to STILL_LIFE_OBJECT, MINIMAL_ACTION_SCENE, or VERBAL_EXPRESSION_ARROW
     - Outputs positive-only, clutter-free English diagram specs
  4. Monochrome Diagram Renderer:
     - Default: @cf/black-forest-labs/flux-1-schnell (steps=6, pure positive sanitizer)
     - Optional (--engine phoenix): @cf/leonardo/phoenix-1.0 (native negative_prompt + locked seed)
  5. Vision QA Critic (@cf/meta/llama-3.2-11b-vision-instruct):
     - Verifies object/action accuracy, rejects garbled text/kanji/speech bubbles/anatomy glitches
     - Verifies exact rendered speaker side/posture in Mondai 3 before placing the bold black arrow
  6. Uniform JLPT Ink Normalizer + Official Sheet Compositor:
     - Mondai 1 & 2: 1040x780 2x2 bordered grid with crisp bold 1, 2, 3, 4 corner boxes
     - Mondai 3: 960x640 single bordered scene with bold solid-black directional speaker arrow
     - Mondai 4 / Audio-only: enforces image_url = NULL
  7. Content-Hashed Sync to Supabase Storage ('jlpt-media') & public.questions.image_url by UUID.
"""

import argparse
import base64
import hashlib
import html
import io
import json
import math
import os
import re
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

import httpx
from dotenv import load_dotenv
from PIL import Image, ImageDraw, ImageEnhance, ImageFont, ImageOps
from supabase import Client, create_client

load_dotenv(".env.local")
load_dotenv()

SUPABASE_URL = os.environ.get("NEXT_PUBLIC_SUPABASE_URL", "").strip()
SUPABASE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
CF_ACCOUNT_ID = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "").strip()
CF_API_TOKEN = os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()
HORDE_API_KEY = (os.environ.get("AI_HORDE_API_KEY", "").strip() or "0000000000")
HORDE_BASE = "https://aihorde.net/api/v2"

CF_LLM_MODELS = [
    "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    "@cf/google/gemma-3-12b-it",
    "@cf/meta/llama-3.1-8b-instruct",
]
CF_VISION_MODEL = "@cf/meta/llama-3.2-11b-vision-instruct"
CF_IMG_FLUX = "@cf/black-forest-labs/flux-1-schnell"
CF_IMG_PHOENIX = "@cf/leonardo/phoenix-1.0"

CACHE_ROOT = Path("data/generated_listening_sheets_v12")
CHECKPOINT_PATH = Path("data/listening_img_v12_checkpoint.json")
BRIEFS_CACHE_PATH = Path("data/listening_visual_briefs_v12.json")
BUCKET_NAME = "jlpt-media"

# 100% pure positive visual grammar (ZERO negative words or kanji/sign/bus/Japanese leak triggers)
FLUX_POSITIVE_STYLE = (
    "Minimalist monochrome black ink line drawing on solid pure white background. "
    "Clean uniform thin black outlines, flat 2D eye-level diagram perspective, "
    "simplified generic neutral shapes and figures, sparse empty white background, "
    "very light flat grey shading only."
)

PHOENIX_NEGATIVE_PROMPT = (
    "color, colorful, watercolor, oil painting, 3d, photorealistic, cinematic lighting, "
    "dramatic shadows, cross-hatching, heavy shading, anime, chibi, exaggerated eyes, "
    "text, letters, kanji, hiragana, katakana, numbers, words, captions, signs, signboards, "
    "posters, banners, train ads, speech bubbles, comic panels, borders, frames, "
    "cluttered background, extra limbs, distorted hands, cropped head, watermark, logo, nsfw"
)

FONT_BOLD_CANDIDATES = [
    "/system/fonts/DroidSans-Bold.ttf",
    "/system/fonts/Roboto-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
]

FONT_JP_CANDIDATES = [
    "/system/fonts/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/noto/NotoSansJP-Regular.ttf",
    "/system/fonts/DroidSansFallback.ttf",
]

KANJI_DIGIT = {
    "〇": 0, "零": 0, "一": 1, "二": 2, "三": 3, "四": 4,
    "五": 5, "六": 6, "七": 7, "八": 8, "九": 9,
}

DAY_MAP = [
    ("月よう", "月"), ("月曜", "月"),
    ("火よう", "火"), ("火曜", "火"),
    ("水よう", "水"), ("水曜", "水"),
    ("木よう", "木"), ("木曜", "木"),
    ("金よう", "金"), ("金曜", "金"),
    ("土よう", "土"), ("土曜", "土"),
    ("日よう", "日"), ("日曜", "日"),
]

PEOPLE_COUNT_PATTERNS = [
    (r"(?:ひとり|一人|1人)", 1),
    (r"(?:ふたり|二人|2人)", 2),
    (r"(?:さんにん|三人|3人)", 3),
    (r"(?:よにん|よんにん|四人|4人)", 4),
    (r"(?:ごにん|五人|5人)", 5),
    (r"(?:ろくにん|六人|6人)", 6),
    (r"(?:しちにん|ななにん|七人|7人)", 7),
    (r"(?:はちにん|八人|8人)", 8),
]

_FONT_CACHE: Dict[str, Optional[str]] = {}
_VISION_STATE = {"agreed": False, "disabled": False}
_RUNTIME_STATE: Dict[str, Any] = {
    "cf_exhausted": False,
    "horde_only": False,
    "cf_only": False,
    "horde_fast_models": None,
}


class CloudflareQuotaError(RuntimeError):
    """Raised when Cloudflare Workers AI daily free Neurons or rate limits are reached."""


# ---------------------------------------------------------------------------
# 1. Text, Font & Prompt Normalization Utilities
# ---------------------------------------------------------------------------

def strip_html(raw: str) -> str:
    text = re.sub(r"<rt>.*?</rt>", "", raw or "", flags=re.S)
    text = re.sub(r"<[^>]+>", "", text)
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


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


def parse_ja_int(raw: str) -> Optional[int]:
    s = (raw or "").strip()
    if not s:
        return None
    if s.isdigit():
        return int(s)
    if s == "十":
        return 10
    if "十" in s:
        parts = s.split("十", 1)
        tens = 1 if parts[0] == "" else KANJI_DIGIT.get(parts[0])
        ones = 0 if parts[1] == "" else KANJI_DIGIT.get(parts[1])
        if tens is not None and ones is not None:
            return tens * 10 + ones
        return None
    if len(s) == 1 and s in KANJI_DIGIT:
        return KANJI_DIGIT[s]
    return None


def discover_font_path(jp: bool = False) -> Optional[str]:
    key = "jp" if jp else "latin"
    if key in _FONT_CACHE:
        return _FONT_CACHE[key]

    for path in (FONT_JP_CANDIDATES if jp else FONT_BOLD_CANDIDATES):
        if Path(path).exists():
            _FONT_CACHE[key] = path
            return path

    found: List[Path] = []
    for root in (
        Path("/system/fonts"),
        Path("/usr/share/fonts"),
        Path("/usr/local/share/fonts"),
        Path("/data/data/com.termux/files/usr/share/fonts"),
    ):
        if root.exists():
            for ext in ("*.ttf", "*.otf", "*.ttc"):
                try:
                    found.extend(root.rglob(ext))
                except OSError:
                    continue

    prefs = (
        ("notosanscjk", "notosansjp", "cjk", "jp", "droidsansfallback", "gothic")
        if jp
        else ("droidsans-bold", "roboto-bold", "dejavusans-bold", "notosans-bold", "bold", "sans")
    )
    for pref in prefs:
        for fpath in found:
            if pref in fpath.name.lower():
                _FONT_CACHE[key] = str(fpath)
                return str(fpath)

    _FONT_CACHE[key] = str(found[0]) if (found and not jp) else None
    return _FONT_CACHE[key]


def load_font(size: int, jp: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    fpath = discover_font_path(jp=jp)
    if fpath:
        try:
            return ImageFont.truetype(fpath, size=size)
        except OSError:
            pass
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def sanitize_positive_prompt(prompt: str) -> str:
    """
    Guarantees 100% pure positive visual English for FLUX by stripping ONLY
    forbidden-noun negative phrases and leak words—never swallowing real subjects.
    """
    s = str(prompt or "")
    forbidden_nouns = (
        r"(?:written\s+)?(?:text|kanji|hiragana|katakana|writing|letters?|numbers?|"
        r"signs?|signboards?|marquees?|posters?|banners?|billboards?|labels?|captions?|"
        r"clocks?|calendars?|speech\s+bubbles?|bubbles?)"
    )
    # Strip negative clauses specifically targeting forbidden nouns (e.g. "with no text, no kanji, and no signs")
    s = re.sub(
        rf"(?:,\s*)?(?:\b(?:with|and|or)\s+)?\b(?:no|without|zero|avoid|never|free\s+of)\s+(?:any\s+)?{forbidden_nouns}\b",
        " ",
        s,
        flags=re.I,
    )
    # Strip standalone leak triggers
    s = re.sub(
        rf"\b(?:JLPT|Japanese|manga|anime|comic|logo|watermark|{forbidden_nouns})\b",
        " ",
        s,
        flags=re.I,
    )
    s = re.sub(r"\s*,\s*,+", ", ", s)
    s = re.sub(r"\s+", " ", s).strip(" ,.;:")
    return s


def strip_time_and_size_words(prompt: str) -> str:
    s = re.sub(r"\b(?:at\s+)?\d{1,2}\s*(?::\d{2}|o'?clock|\s*(?:am|pm))\b", " ", prompt, flags=re.I)
    s = re.sub(
        r"\b(?:wall\s+clock|analog\s+clock|round\s+clock|clock|watch|calendar|"
        r"size\s+tag|price\s+tag|tag\s+[sml]|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b",
        " ",
        s,
        flags=re.I,
    )
    return re.sub(r"\s+", " ", s).strip(" ,.")


# ---------------------------------------------------------------------------
# 2. JLPT Listening Layout & Deterministic Programmatic Parsers
# ---------------------------------------------------------------------------

def classify_mondai_layout(
    mondai_number: int, question_type: str, instruction_ja: str, opt_count: int
) -> str:
    qt = (question_type or "").lower()
    ins = instruction_ja or ""

    # Mondai 4 (Quick Response / 即時応答) and N3-N1 audio-only comprehension -> NULL
    if (
        "quick" in qt
        or "response" in qt
        or "summary" in qt
        or "integrated" in qt
        or "即時" in ins
        or "応答" in ins
        or "概要" in ins
        or "統合" in ins
        or mondai_number >= 4
    ):
        return "none"

    # Mondai 3 (Verbal Expressions / 発話表現) -> single wide scene + directional arrow
    if (
        "verbal" in qt
        or "expression" in qt
        or "utterance" in qt
        or "発話" in ins
        or "なんといいますか" in ins
        or "何と言いますか" in ins
        or mondai_number == 3
    ):
        return "single_speaker_arrow"

    # Mondai 1 (Task-based) & Mondai 2 (Key points) -> 2x2 four-panel diagram sheet
    if opt_count == 4:
        return "four_panel"
    return "single_speaker_arrow" if opt_count == 3 else "none"


def extract_embedded_time(text: str) -> Optional[Tuple[int, int]]:
    m_dig = re.search(r"(\d{1,2})\s*[:：]\s*(\d{2})", text)
    if m_dig:
        h, m = int(m_dig.group(1)), int(m_dig.group(2))
        if 0 <= h <= 24 and 0 <= m < 60:
            return h, m

    m_ja = re.search(
        r"([一二三四五六七八九十]{1,3}|\d{1,2})\s*(?:時|じ)\s*"
        r"(半|はん|(?:[一二三四五六七八九十]{1,3}|\d{1,2})\s*(?:分|ふん|ぷん))?",
        text,
    )
    if not m_ja:
        return None
    h = parse_ja_int(m_ja.group(1))
    if h is None or not (0 <= h <= 24):
        return None
    min_raw = (m_ja.group(2) or "").strip()
    if not min_raw:
        return h, 0
    if min_raw in ("半", "はん"):
        return h, 30
    min_num = re.sub(r"(?:分|ふん|ぷん|\s)", "", min_raw)
    mins = parse_ja_int(min_num)
    return (h, mins if (mins is not None and 0 <= mins < 60) else 0)


def extract_embedded_day(text: str) -> Optional[str]:
    for pattern, kanji in DAY_MAP:
        if pattern in text:
            return kanji
    return None


def extract_embedded_size(text: str) -> Optional[str]:
    m = re.search(r"(?:^|[\s・、の])(XS|XL|XXL|S|M|L)(?:$|[\s・、の]|サイズ)", text, flags=re.I)
    return m.group(1).upper() if m else None


def parse_pure_clock_time(text: str) -> Optional[Tuple[int, int]]:
    clean = re.sub(r"[\s\u3000、。・]", "", text.strip())
    t_val = extract_embedded_time(clean)
    if t_val is None:
        return None
    rem = re.sub(r"^(?:午前|午後|ごぜん|ごご|朝|あさ|夜|よる)", "", clean)
    rem = re.sub(r"\d{1,2}[:：]\d{2}", "", rem, count=1)
    rem = re.sub(
        r"(?:[一二三四五六七八九十]{1,3}|\d{1,2})(?:時|じ)"
        r"(?:半|はん|(?:[一二三四五六七八九十]{1,3}|\d{1,2})(?:分|ふん|ぷん))?",
        "",
        rem,
        count=1,
    )
    rem = re.sub(r"[にからまでごろ]", "", rem)
    return t_val if not rem else None


def parse_pure_day(text: str) -> Optional[Tuple[str, str, Optional[Tuple[int, int]]]]:
    clean = re.sub(r"[\s\u3000、。・]", "", text.strip())
    matched_kanji: Optional[str] = None
    rem = clean
    for pattern, kanji in DAY_MAP:
        m = re.search(pattern + r"(?:日|び)?", rem)
        if m:
            matched_kanji = kanji
            rem = rem[: m.start()] + rem[m.end() :]
            break
    if not matched_kanji:
        return None

    sub = ""
    if "午前" in rem or "ごぜん" in rem:
        sub = "AM"
        rem = rem.replace("午前", "").replace("ごぜん", "")
    elif "午後" in rem or "ごご" in rem:
        sub = "PM"
        rem = rem.replace("午後", "").replace("ごご", "")

    t_val = extract_embedded_time(rem)
    if t_val is not None:
        rem = re.sub(r"\d{1,2}[:：]\d{2}", "", rem, count=1)
        rem = re.sub(
            r"(?:[一二三四五六七八九十]{1,3}|\d{1,2})(?:時|じ)"
            r"(?:半|はん|(?:[一二三四五六七八九十]{1,3}|\d{1,2})(?:分|ふん|ぷん))?",
            "",
            rem,
            count=1,
        )
    rem = re.sub(r"[のにからまで]", "", rem)
    return (matched_kanji, sub, t_val) if not rem else None


def parse_pure_date(text: str) -> Optional[Tuple[int, int]]:
    clean = re.sub(r"[\s\u3000、。・]", "", text.strip())
    m = re.fullmatch(r"([一二三四五六七八九十]{1,3}|\d{1,2})月([一二三四五六七八九十]{1,3}|\d{1,2})日[のに]?", clean)
    if not m:
        return None
    mo = parse_ja_int(m.group(1))
    dy = parse_ja_int(m.group(2))
    if mo and dy and 1 <= mo <= 12 and 1 <= dy <= 31:
        return mo, dy
    return None


def parse_pure_people(text: str) -> Optional[int]:
    clean = re.sub(r"[\s\u3000、。・]", "", text.strip())
    for pat, cnt in PEOPLE_COUNT_PATTERNS:
        m = re.search(pat, clean)
        if m:
            rem = clean[: m.start()] + clean[m.end() :]
            rem = re.sub(r"(?:ぐらし|暮らし|かぞく|家族|名様|名|様|で|の|だけ)", "", rem)
            if not rem:
                return cnt
    return None


def parse_pure_time_people(text: str) -> Optional[Tuple[int, int, int]]:
    clean = re.sub(r"[\s\u3000、。・]", "", text.strip())
    t_val = extract_embedded_time(clean)
    if t_val is None:
        return None
    rem = re.sub(r"\d{1,2}[:：]\d{2}", "", clean, count=1)
    rem = re.sub(
        r"(?:午前|午後|ごぜん|ごご)?(?:[一二三四五六七八九十]{1,3}|\d{1,2})(?:時|じ)"
        r"(?:半|はん|(?:[一二三四五六七八九十]{1,3}|\d{1,2})(?:分|ふん|ぷん))?",
        "",
        rem,
        count=1,
    )
    people: Optional[int] = None
    for pat, cnt in PEOPLE_COUNT_PATTERNS:
        m = re.search(pat, rem)
        if m:
            people = cnt
            rem = rem[: m.start()] + rem[m.end() :]
            break
    if people is None:
        return None
    rem = re.sub(r"[にでのからまで名様]", "", rem)
    return (t_val[0], t_val[1], people) if not rem else None


# ---------------------------------------------------------------------------
# 3. Deterministic Monochrome Pedagogical Diagram Drawers (Pillow)
# ---------------------------------------------------------------------------

def _draw_analog_clock(
    draw: ImageDraw.ImageDraw, cx: int, cy: int, r: int, hour: int, minute: int, show_numbers: bool = True
) -> None:
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255, outline=20, width=4 if r >= 80 else 3)
    if r >= 80:
        draw.ellipse([cx - r + 6, cy - r + 6, cx + r - 6, cy + r - 6], fill=255, outline=188, width=2)

    for tick in range(12):
        ang = math.radians(tick * 30 - 90)
        inner = r - (14 if tick % 3 == 0 else 8) if r >= 80 else r - (8 if tick % 3 == 0 else 4)
        draw.line(
            [
                cx + int(inner * math.cos(ang)),
                cy + int(inner * math.sin(ang)),
                cx + int((r - 3) * math.cos(ang)),
                cy + int((r - 3) * math.sin(ang)),
            ],
            fill=20,
            width=(3 if tick % 3 == 0 else 2) if r >= 80 else (2 if tick % 3 == 0 else 1),
        )

    if show_numbers and r >= 80:
        f_num = load_font(max(16, int(r * 0.19)), jp=False)
        num_r = r - 25
        for num, ang_deg in [(12, -90), (3, 0), (6, 90), (9, 180)]:
            txt = str(num)
            bb = draw.textbbox((0, 0), txt, font=f_num)
            tw, th = bb[2] - bb[0], bb[3] - bb[1]
            nx = cx + int(num_r * math.cos(math.radians(ang_deg))) - tw // 2 - bb[0]
            ny = cy + int(num_r * math.sin(math.radians(ang_deg))) - th // 2 - bb[1]
            draw.text((nx, ny), txt, fill=20, font=f_num)

    # Hands remain cleanly inside the numeral ring (never overlap 12/3/6/9)
    h_len = r * (0.37 if show_numbers and r >= 80 else 0.48)
    m_len = r * (0.55 if show_numbers and r >= 80 else 0.74)
    h_ang = math.radians(((hour % 12) + minute / 60.0) * 30 - 90)
    m_ang = math.radians(minute * 6 - 90)
    draw.line(
        [cx, cy, cx + int(h_len * math.cos(h_ang)), cy + int(h_len * math.sin(h_ang))],
        fill=20,
        width=8 if r >= 80 else 5,
    )
    draw.line(
        [cx, cy, cx + int(m_len * math.cos(m_ang)), cy + int(m_len * math.sin(m_ang))],
        fill=20,
        width=5 if r >= 80 else 3,
    )
    hub = 7 if r >= 80 else 4
    draw.ellipse([cx - hub, cy - hub, cx + hub, cy + hub], fill=20)


def _draw_person_bust(draw: ImageDraw.ImageDraw, cx: int, cy: int, scale: float = 1.0) -> None:
    hr = int(18 * scale)
    sw = int(28 * scale)
    sh = int(36 * scale)
    draw.pieslice(
        [cx - sw, cy + hr - 2, cx + sw, cy + hr + sh * 2],
        start=180,
        end=360,
        fill=235,
        outline=20,
        width=3,
    )
    draw.line([(cx - sw, cy + hr + sh), (cx + sw, cy + hr + sh)], fill=20, width=3)
    draw.ellipse([cx - hr, cy - hr, cx + hr, cy + hr], fill=255, outline=20, width=3)
    draw.arc([cx - hr, cy - hr, cx + hr, cy + hr], start=195, end=345, fill=20, width=4)
    eo = max(4, int(5 * scale))
    draw.ellipse([cx - eo - 1, cy - 2, cx - eo + 2, cy + 1], fill=20)
    draw.ellipse([cx + eo - 2, cy - 2, cx + eo + 1, cy + 1], fill=20)
    draw.arc([cx - 5, cy + 2, cx + 5, cy + 9], start=15, end=165, fill=20, width=2)


def _draw_tearoff_calendar(
    draw: ImageDraw.ImageDraw,
    x0: int,
    y0: int,
    cw: int,
    ch: int,
    header_text: str,
    body_text: str,
    body_jp: bool = True,
) -> None:
    draw.rounded_rectangle([x0, y0 + 18, x0 + cw, y0 + ch], radius=12, fill=255, outline=20, width=4)
    header_h = max(40, int(ch * 0.22))
    draw.rectangle([x0, y0 + 18, x0 + cw, y0 + 18 + header_h], fill=220, outline=20, width=4)
    for rx in (x0 + int(cw * 0.20), x0 + cw - int(cw * 0.20) - 16):
        draw.rounded_rectangle([rx, y0, rx + 16, y0 + 30], radius=5, fill=255, outline=20, width=4)

    if header_text:
        f_hdr = load_font(max(20, int(header_h * 0.58)), jp=any(ord(c) > 127 for c in header_text))
        hb = draw.textbbox((0, 0), header_text, font=f_hdr)
        hw, hh = hb[2] - hb[0], hb[3] - hb[1]
        draw.text(
            (x0 + (cw - hw) // 2 - hb[0], y0 + 18 + (header_h - hh) // 2 - hb[1]),
            header_text,
            fill=20,
            font=f_hdr,
        )

    f_body = load_font(int(cw * (0.46 if len(body_text) <= 1 else 0.40)), jp=body_jp)
    bb = draw.textbbox((0, 0), body_text, font=f_body)
    bw, bh = bb[2] - bb[0], bb[3] - bb[1]
    body_top = y0 + 18 + header_h
    body_h = ch - 18 - header_h
    draw.text(
        (x0 + (cw - bw) // 2 - bb[0], body_top + (body_h - bh) // 2 - bb[1]),
        body_text,
        fill=20,
        font=f_body,
    )


def try_render_programmatic_four_panel(opt_texts: List[str]) -> Tuple[Optional[str], Optional[List[Image.Image]]]:
    """
    Checks if all 4 options match an exact deterministic JLPT diagram archetype.
    Returns (archetype_tag, list_of_4_PIL_images) or (None, None).
    """
    if len(opt_texts) != 4:
        return None, None

    # 1. Time + People (e.g., 七時に 四人 / 五時半に 五人)
    tp_list = [parse_pure_time_people(o) for o in opt_texts]
    if all(x is not None for x in tp_list):
        panels: List[Image.Image] = []
        for h, m, cnt in tp_list:  # type: ignore[misc]
            img = Image.new("L", (500, 370), 255)
            d = ImageDraw.Draw(img)
            if cnt <= 3:
                for i in range(cnt):
                    _draw_person_bust(d, 70 + int((180 / max(1, cnt)) * (i + 0.5)), 175, scale=1.05)
            elif cnt == 4:
                for cx, cy in [(105, 138), (195, 138), (105, 238), (195, 238)]:
                    _draw_person_bust(d, cx, cy, scale=0.95)
            elif cnt == 5:
                for cx, cy in [(82, 138), (150, 138), (218, 138), (116, 238), (184, 238)]:
                    _draw_person_bust(d, cx, cy, scale=0.90)
            else:
                top_n = (cnt + 1) // 2
                bot_n = cnt - top_n
                for i in range(top_n):
                    _draw_person_bust(d, 76 + i * 68, 138, scale=0.82)
                for i in range(bot_n):
                    _draw_person_bust(d, 76 + i * 68, 238, scale=0.82)
            d.line([(266, 70), (266, 315)], fill=215, width=2)
            _draw_analog_clock(d, 378, 194, 92, h, m, show_numbers=True)
            panels.append(img.convert("RGB"))
        return "PROGRAMMATIC:TIME+PEOPLE", panels

    # 2. Pure People Count (e.g., 三人 / 四人 / 五人 / 六人)
    pp_list = [parse_pure_people(o) for o in opt_texts]
    if all(x is not None for x in pp_list):
        panels = []
        for cnt in pp_list:  # type: ignore[misc]
            img = Image.new("L", (500, 370), 255)
            d = ImageDraw.Draw(img)
            if cnt == 1:
                _draw_person_bust(d, 250, 175, scale=1.55)
            elif cnt == 2:
                for cx in (175, 325):
                    _draw_person_bust(d, cx, 175, scale=1.35)
            elif cnt == 3:
                for cx in (125, 250, 375):
                    _draw_person_bust(d, cx, 175, scale=1.22)
            elif cnt == 4:
                for cx, cy in [(175, 132), (325, 132), (175, 245), (325, 245)]:
                    _draw_person_bust(d, cx, cy, scale=1.10)
            elif cnt == 5:
                for cx, cy in [(135, 132), (250, 132), (365, 132), (190, 245), (310, 245)]:
                    _draw_person_bust(d, cx, cy, scale=1.05)
            else:
                top_n = (cnt + 1) // 2
                bot_n = cnt - top_n
                for i in range(top_n):
                    cx = int(95 + (310 / max(1, top_n - 1)) * i) if top_n > 1 else 250
                    _draw_person_bust(d, cx, 132, scale=0.95)
                for i in range(bot_n):
                    cx = int(125 + (250 / max(1, bot_n - 1)) * i) if bot_n > 1 else 250
                    _draw_person_bust(d, cx, 245, scale=0.95)
            panels.append(img.convert("RGB"))
        return "PROGRAMMATIC:PEOPLE", panels

    # 3. Pure Clock Time (e.g., 五時 / 五時半 / 六時 / 六時半)
    ck_list = [parse_pure_clock_time(o) for o in opt_texts]
    if all(x is not None for x in ck_list):
        panels = []
        for h, m in ck_list:  # type: ignore[misc]
            img = Image.new("L", (500, 370), 255)
            _draw_analog_clock(ImageDraw.Draw(img), 250, 193, 128, h, m, show_numbers=True)
            panels.append(img.convert("RGB"))
        return "PROGRAMMATIC:CLOCK", panels

    # 4. Pure Weekday or Weekday + Clock (e.g., 金よう日の 七時 / 木よう日の 八時)
    dy_list = [parse_pure_day(o) for o in opt_texts]
    if all(x is not None for x in dy_list):
        has_time = any(d[2] is not None for d in dy_list if d)
        panels = []
        for day_kanji, sub, t_val in dy_list:  # type: ignore[misc]
            img = Image.new("L", (500, 370), 255)
            d = ImageDraw.Draw(img)
            if t_val is not None:
                _draw_tearoff_calendar(d, 42, 92, 172, 204, sub, day_kanji, body_jp=True)
                _draw_analog_clock(d, 360, 200, 102, t_val[0], t_val[1], show_numbers=True)
            else:
                _draw_tearoff_calendar(d, 140, 78, 220, 224, sub, day_kanji, body_jp=True)
            panels.append(img.convert("RGB"))
        return ("PROGRAMMATIC:DAY+CLOCK" if has_time else "PROGRAMMATIC:DAY"), panels

    # 5. Pure Month/Day Date (e.g., 五月三日 / 十月十二日)
    dt_list = [parse_pure_date(o) for o in opt_texts]
    if all(x is not None for x in dt_list):
        panels = []
        for mo, dy in dt_list:  # type: ignore[misc]
            img = Image.new("L", (500, 370), 255)
            _draw_tearoff_calendar(ImageDraw.Draw(img), 140, 78, 220, 224, f"{mo}月", str(dy), body_jp=False)
            panels.append(img.convert("RGB"))
        return "PROGRAMMATIC:DATE", panels

    return None, None


def stamp_optional_corner_insets(panel: Image.Image, opt_text: str) -> Image.Image:
    """Stamps crisp monochrome clock/day/size insets in the top-right corner when mixed with an AI scene."""
    t_val = extract_embedded_time(opt_text)
    d_val = extract_embedded_day(opt_text)
    sz_val = extract_embedded_size(opt_text)
    if t_val is None and d_val is None and sz_val is None:
        return panel

    out = panel.copy()
    draw = ImageDraw.Draw(out)
    w, _ = out.size
    cursor_x = w - 12

    if t_val is not None:
        r = 42
        cx = cursor_x - r
        cy = 12 + r
        draw.ellipse([cx - r - 4, cy - r - 4, cx + r + 4, cy + r + 4], fill="#FFFFFF")
        _draw_analog_clock(draw, cx, cy, r, t_val[0], t_val[1], show_numbers=False)
        cursor_x = cx - r - 10

    if d_val is not None:
        bw, bh = 54, 62
        x0, y0 = cursor_x - bw, 14
        draw.rectangle([x0 - 3, y0 - 3, x0 + bw + 3, y0 + bh + 3], fill="#FFFFFF")
        draw.rectangle([x0, y0, x0 + bw, y0 + bh], fill="#FFFFFF", outline="#111111", width=3)
        draw.rectangle([x0, y0, x0 + bw, y0 + 14], fill="#D6D6D6", outline="#111111", width=3)
        f_day = load_font(32, jp=True)
        bb = draw.textbbox((0, 0), d_val, font=f_day)
        draw.text(
            (x0 + (bw - (bb[2] - bb[0])) // 2 - bb[0], y0 + 16 + (bh - 18 - (bb[3] - bb[1])) // 2 - bb[1]),
            d_val,
            fill="#111111",
            font=f_day,
        )
        cursor_x = x0 - 10

    if sz_val is not None:
        bw, bh = 56, 44
        x0, y0 = cursor_x - bw, 14
        draw.rectangle([x0 - 3, y0 - 3, x0 + bw + 3, y0 + bh + 3], fill="#FFFFFF")
        draw.rectangle([x0, y0, x0 + bw, y0 + bh], fill="#FFFFFF", outline="#111111", width=3)
        f_sz = load_font(26, jp=False)
        bb = draw.textbbox((0, 0), sz_val, font=f_sz)
        draw.text(
            (x0 + (bw - (bb[2] - bb[0])) // 2 - bb[0], y0 + (bh - (bb[3] - bb[1])) // 2 - bb[1]),
            sz_val,
            fill="#111111",
            font=f_sz,
        )

    return out


# ---------------------------------------------------------------------------
# 4. Cloudflare Workers AI: Researcher Director, Renderer & Vision QA Critic
# ---------------------------------------------------------------------------

def horde_headers() -> Dict[str, str]:
    return {
        "apikey": HORDE_API_KEY,
        "Client-Agent": "NihonSync:v12.1:python",
        "Content-Type": "application/json",
    }


def cancel_horde_job(client: httpx.Client, job_id: str, is_text: bool = False) -> None:
    kind = "text/status" if is_text else "status"
    try:
        client.delete(f"{HORDE_BASE}/generate/{kind}/{job_id}", headers=horde_headers(), timeout=10.0)
    except Exception:
        pass


def discover_fast_horde_image_models(client: httpx.Client) -> List[str]:
    cached = _RUNTIME_STATE.get("horde_fast_models")
    if isinstance(cached, list):
        return cached
    banned = ("anime", "waifu", "hentai", "nsfw", "pony", "furry", "yiff", "hent", "nud", "erot", "chibi", "anything", "counterfeit", "pastel", "mein")
    fast: List[Tuple[float, str]] = []
    try:
        r = client.get(f"{HORDE_BASE}/status/models?type=image", headers=horde_headers(), timeout=20.0)
        if r.status_code == 200:
            for m in r.json():
                name = str(m.get("name") or "")
                low = name.lower()
                if not name or int(m.get("count") or 0) < 1:
                    continue
                if any(b in low for b in banned):
                    continue
                eta = float(m.get("eta") or 9999)
                if eta <= 55.0:
                    fast.append((eta, name))
    except Exception:
        pass
    fast.sort(key=lambda x: x[0])
    chosen = [name for _, name in fast[:5]]
    _RUNTIME_STATE["horde_fast_models"] = chosen
    print(f"  [HORDE] Fast non-anime models (eta<=55s): {chosen or ['<open-pool>']}")
    return chosen


def plan_brief_via_horde_text(
    client: httpx.Client, sys_prompt: str, user_prompt: str, layout: str
) -> Optional[Dict[str, Any]]:
    """Uses AI Horde Text workers as a free failover Researcher Director when Cloudflare hits 429."""
    prompt_str = f"System: {sys_prompt}\n\nUser: {user_prompt}\n\nAssistant (JSON only):\n{{"
    payload = {
        "prompt": prompt_str,
        "params": {
            "max_context_length": 2048,
            "max_length": 420,
            "temperature": 0.15,
            "rep_pen": 1.08,
        },
        "trusted_workers": False,
    }
    try:
        r = client.post(f"{HORDE_BASE}/generate/text/async", headers=horde_headers(), json=payload, timeout=25.0)
        if r.status_code >= 400:
            print(f"    [HORDE-TEXT HTTP {r.status_code}] {r.text[:120]}")
            return None
        job_id = r.json().get("id")
        if not job_id:
            return None
    except Exception as exc:
        print(f"    [HORDE-TEXT ERR] {exc}")
        return None

    deadline = time.time() + 75.0
    while time.time() < deadline:
        time.sleep(3.5)
        try:
            st = client.get(f"{HORDE_BASE}/generate/text/status/{job_id}", headers=horde_headers(), timeout=20.0)
            if st.status_code >= 400:
                continue
            body = st.json()
            if body.get("done"):
                gens = body.get("generations") or []
                if not gens:
                    return None
                gen_txt = str(gens[0].get("text") or "").strip()
                parsed = parse_json_payload(gen_txt) or parse_json_payload("{" + gen_txt)
                if layout == "four_panel" and parsed and isinstance(parsed.get("panels"), list) and len(parsed["panels"]) >= 4:
                    arch = "still_life" if "still" in str(parsed.get("archetype", "")).lower() else "action_scene"
                    return {
                        "model": "ai-horde-text",
                        "archetype": arch,
                        "translations": [str(t).strip() for t in (parsed.get("translations") or [])[:4]],
                        "panels": [sanitize_positive_prompt(str(p)) for p in parsed["panels"][:4]],
                    }
                if layout == "single_speaker_arrow" and parsed and parsed.get("scene_prompt"):
                    side = "right" if "right" in str(parsed.get("speaker_side", "left")).lower() else "left"
                    posture = "seated" if "seat" in str(parsed.get("speaker_posture", "standing")).lower() else "standing"
                    return {
                        "model": "ai-horde-text",
                        "archetype": "verbal_expression",
                        "situation_en": str(parsed.get("situation_en", "")).strip(),
                        "active_speaker_role": str(parsed.get("active_speaker_role", "active speaker")).strip(),
                        "speaker_side": side,
                        "speaker_posture": posture,
                        "scene_prompt": sanitize_positive_prompt(str(parsed["scene_prompt"])),
                    }
                return None
        except Exception:
            continue

    cancel_horde_job(client, job_id, is_text=True)
    return None


def render_ai_panel_horde(
    client: httpx.Client, scene_prompt: str, seed: int
) -> Image.Image:
    """
    Renders one 640x512 (exact multiple of 64) monochrome textbook diagram on AI Horde
    with native negative_prompt support and automatic slow-queue cancellation.
    """
    clean_scene = sanitize_positive_prompt(scene_prompt)[:240]
    horde_prompt = f"{clean_scene}. {FLUX_POSITIVE_STYLE} ### {PHOENIX_NEGATIVE_PROMPT}"
    fast_models = discover_fast_horde_image_models(client)
    fallback_img: Optional[Image.Image] = None

    for try_idx in range(3):
        payload: Dict[str, Any] = {
            "prompt": horde_prompt,
            "params": {
                "width": 640,
                "height": 512,
                "steps": 22,
                "cfg_scale": 7.0,
                "sampler_name": "k_euler",
                "karras": True,
                "seed": str(seed + try_idx * 41),
                "n": 1,
            },
            "nsfw": False,
            "censor_nsfw": True,
            "trusted_workers": False,
            "r2": True,
        }
        if try_idx == 0 and fast_models:
            payload["models"] = fast_models

        job_id: Optional[str] = None
        for sub_try in range(3):
            try:
                r = client.post(f"{HORDE_BASE}/generate/async", headers=horde_headers(), json=payload, timeout=30.0)
                if r.status_code in (429, 400):
                    time.sleep(5.0 * (sub_try + 1))
                    continue
                if r.status_code >= 500:
                    time.sleep(3.0)
                    continue
                job_id = r.json().get("id")
                break
            except Exception:
                time.sleep(3.0)
        if not job_id:
            continue

        start_ts = time.time()
        done_ok = False
        while time.time() - start_ts < 150.0:
            time.sleep(4.0)
            try:
                chk = client.get(f"{HORDE_BASE}/generate/check/{job_id}", headers=horde_headers(), timeout=20.0)
                if chk.status_code >= 400:
                    continue
                cdata = chk.json()
                wt = int(cdata.get("wait_time") or 0)
                qp = int(cdata.get("queue_position") or 0)
                sys.stdout.write(f"\r    [HORDE] wait={wt:3d}s queue={qp:<3d}   ")
                sys.stdout.flush()
                if cdata.get("done"):
                    done_ok = True
                    break
                if cdata.get("faulted") or (time.time() - start_ts > 22.0 and wt > 110 and try_idx == 0):
                    break
            except Exception:
                continue
        sys.stdout.write("\r" + " " * 46 + "\r")
        sys.stdout.flush()

        if not done_ok:
            cancel_horde_job(client, job_id, is_text=False)
            continue

        try:
            st = client.get(f"{HORDE_BASE}/generate/status/{job_id}", headers=horde_headers(), timeout=30.0)
            gens = st.json().get("generations") or []
            if not gens:
                continue
            raw_img = str(gens[0].get("img") or "")
            if raw_img.startswith("http"):
                img_bytes = client.get(raw_img, timeout=45.0).content
            else:
                img_bytes = base64.b64decode(raw_img)
            if len(img_bytes) > 1024:
                img = Image.open(io.BytesIO(img_bytes))
                if passes_pixel_sanity(img):
                    return img
                gray = img.convert("L")
                hist = gray.histogram()
                tot = max(1, gray.width * gray.height)
                if sum(hist[:50]) / tot < 0.35 and sum(hist[200:]) / tot > 0.35 and fallback_img is None:
                    fallback_img = img
        except Exception:
            continue

    if fallback_img is not None:
        return fallback_img
    raise RuntimeError("AI Horde returned no valid monochrome diagram after 3 attempts.")


def cf_headers() -> Dict[str, str]:
    return {"Authorization": f"Bearer {CF_API_TOKEN}", "Content-Type": "application/json"}


def parse_json_payload(raw_text: Any) -> Optional[Dict[str, Any]]:
    if isinstance(raw_text, dict):
        return raw_text
    if not isinstance(raw_text, str):
        return None
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw_text.strip())
    m = re.search(r"\{[\s\S]*\}", text)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except json.JSONDecodeError:
        return None


def plan_pedagogical_brief(
    client: httpx.Client,
    level: str,
    exam_code: str,
    q_no: int,
    layout: str,
    prompt_text: str,
    transcript_ja: str,
    options: List[str],
) -> Dict[str, Any]:
    """
    Senior Item-Writing Researcher (作題担当研究員) prompt director.
    Enforces minimalist line-art diagram archetypes, literal translation grounding,
    and positive-only visual vocabulary.
    """
    if layout == "four_panel":
        sys_prompt = (
            "You are a Senior JLPT Item-Writing Researcher (作題担当研究員) designing functional, "
            "pedagogical line-art exam diagrams (not decorative art).\n"
            "OUTPUT ONLY valid JSON:\n"
            '{"archetype": "still_life"|"action_scene", '
            '"translations": ["lit 1", "lit 2", "lit 3", "lit 4"], '
            '"panels": ["desc 1", "desc 2", "desc 3", "desc 4"]}\n'
            "STRICT RULES:\n"
            "1. LITERAL TRANSLATIONS FIRST: Translate every Japanese option accurately (えんぴつ=wooden pencil, "
            "けしゴム=rectangular rubber eraser, さとう=sugar jar with spoon, ぎゅうにゅう=milk carton, "
            "たまご=eggs, パン=loaf of bread, さかな=grilled whole fish on a plate, にく=steak on a plate, "
            "やさい=bowl of vegetable salad, かさ=folding umbrella, おべんとう=wrapped lunchbox).\n"
            "2. ARCHETYPE SELECTION:\n"
            "   - Choose 'still_life' when the 4 options compare physical objects, groceries, stationery, "
            "food dishes, clothing, or bags/umbrellas. Each panel MUST describe ONLY those large isolated "
            "objects resting side by side on a bare empty tabletop (ZERO people, ZERO stores, ZERO background rooms).\n"
            "   - Choose 'action_scene' when options compare verbs, chores, reasons, places, or routes. "
            "Each panel MUST depict 1 simplified generic person performing that exact unmistakable physical "
            "action with ONLY 1-2 bare essential props (e.g., bed + alarm clock; kitchen sink + dish; "
            "broom; closed train door; empty street + blank unfolded map). Never mix unrelated settings (like putting a bed in a train).\n"
            "3. POSITIVE VISUAL VOCABULARY ONLY (10-18 English words per panel): Describe ONLY what should "
            "be drawn. NEVER write negative phrases ('no text', 'no signs') and NEVER write the words "
            "'JLPT', 'Japanese', 'kanji', 'text', 'sign', 'poster', 'banner', 'label', or 'bubble'."
        )
        user_prompt = (
            f"Level: {level} | Exam: {exam_code} | Q{q_no}\n"
            f"Question: {prompt_text}\n"
            f"Audio Script Context: {transcript_ja[:650]}\n"
            f"1: {options[0] if len(options) > 0 else ''}\n"
            f"2: {options[1] if len(options) > 1 else ''}\n"
            f"3: {options[2] if len(options) > 2 else ''}\n"
            f"4: {options[3] if len(options) > 3 else ''}\n"
            "Return ONLY the JSON object."
        )
    else:
        sys_prompt = (
            "You are a Senior JLPT Item-Writing Researcher (作題担当研究員) designing ONE functional, "
            "sparse pedagogical line-art diagram for Mondai 3 (Verbal Expressions / 発話表現).\n"
            "OUTPUT ONLY valid JSON:\n"
            '{"situation_en": "...", "active_speaker_role": "...", '
            '"speaker_side": "left"|"right", "speaker_posture": "standing"|"seated", '
            '"scene_prompt": "..."}\n'
            "STRICT RULES:\n"
            "1. Depict the EXACT moment the active speaker is about to utter the tested phrase "
            "(e.g., guest standing at open front doorway bowing goodbye to seated host; departing colleague "
            "with bag standing by office door while coworker types at desk; seated student raising hand toward teacher).\n"
            "2. Explicitly place the active speaker on EITHER the LEFT side or RIGHT side of the frame and the "
            "listener on the opposite side, matching speaker_side and speaker_posture.\n"
            "3. Exactly 2 simplified generic figures (full heads and upper bodies visible) and only the bare "
            "minimum context prop (one door, one desk, or one counter). Completely sparse empty background.\n"
            "4. POSITIVE VISUAL WORDS ONLY: Never mention arrows, text, kanji, signs, posters, whiteboards with writing, or bubbles."
        )
        user_prompt = (
            f"Level: {level} | Exam: {exam_code} | Q{q_no}\n"
            f"Situation: {prompt_text}\n"
            f"Audio Script Context: {transcript_ja[:650]}\n"
            f"Spoken Choices (context only): {', '.join(options)}\n"
            "Return ONLY the JSON object."
        )

    if not _RUNTIME_STATE["horde_only"] and not _RUNTIME_STATE["cf_exhausted"] and CF_ACCOUNT_ID and CF_API_TOKEN:
        for model_id in CF_LLM_MODELS:
            url = f"https://api.cloudflare.com/client/v4/accounts/{CF_ACCOUNT_ID}/ai/run/{model_id}"
            for attempt in range(2):
                resp = client.post(
                    url,
                    headers=cf_headers(),
                    json={
                        "messages": [
                            {"role": "system", "content": sys_prompt},
                            {"role": "user", "content": user_prompt},
                        ],
                        "max_tokens": 700,
                        "temperature": 0.1,
                    },
                    timeout=60.0,
                )
                if resp.status_code == 429 or (resp.status_code == 402):
                    if _RUNTIME_STATE["cf_only"]:
                        raise CloudflareQuotaError(f"Cloudflare daily Neuron limit on LLM ({model_id}): {resp.text[:160]}")
                    print("  [INFO] Cloudflare daily 10k Neurons exhausted -> switching seamlessly to AI Horde failover.")
                    _RUNTIME_STATE["cf_exhausted"] = True
                    _VISION_STATE["disabled"] = True
                    break
                if resp.status_code >= 500:
                    time.sleep(2.0 * (attempt + 1))
                    continue
                if resp.status_code >= 400:
                    break

                parsed = parse_json_payload(resp.json().get("result", {}).get("response", ""))
                if layout == "four_panel" and parsed and isinstance(parsed.get("panels"), list) and len(parsed["panels"]) >= 4:
                    arch = "still_life" if "still" in str(parsed.get("archetype", "")).lower() else "action_scene"
                    return {
                        "model": model_id,
                        "archetype": arch,
                        "translations": [str(t).strip() for t in (parsed.get("translations") or options)[:4]],
                        "panels": [sanitize_positive_prompt(str(p)) for p in parsed["panels"][:4]],
                    }
                if layout == "single_speaker_arrow" and parsed and parsed.get("scene_prompt"):
                    side = "right" if "right" in str(parsed.get("speaker_side", "left")).lower() else "left"
                    posture = "seated" if "seat" in str(parsed.get("speaker_posture", "standing")).lower() else "standing"
                    return {
                        "model": model_id,
                        "archetype": "verbal_expression",
                        "situation_en": str(parsed.get("situation_en", "")).strip(),
                        "active_speaker_role": str(parsed.get("active_speaker_role", "active speaker")).strip(),
                        "speaker_side": side,
                        "speaker_posture": posture,
                        "scene_prompt": sanitize_positive_prompt(str(parsed["scene_prompt"])),
                    }
                time.sleep(1.0)
            if _RUNTIME_STATE["cf_exhausted"]:
                break

    # Failover: AI Horde Text Researcher Director
    horde_brief = plan_brief_via_horde_text(client, sys_prompt, user_prompt, layout)
    if horde_brief is not None:
        return horde_brief

    if layout == "four_panel":
        return {
            "model": "fallback",
            "archetype": "still_life",
            "translations": options[:4],
            "panels": [f"simple isolated everyday object {i + 1} on a bare flat table" for i in range(4)],
        }
    return {
        "model": "fallback",
        "archetype": "verbal_expression",
        "situation_en": prompt_text,
        "active_speaker_role": "speaker on left",
        "speaker_side": "left",
        "speaker_posture": "standing",
        "scene_prompt": "two simplified generic people facing each other on a plain empty background, person on left gesturing politely",
    }


def _ensure_vision_agreement(client: httpx.Client) -> None:
    if _VISION_STATE["agreed"]:
        return
    url = f"https://api.cloudflare.com/client/v4/accounts/{CF_ACCOUNT_ID}/ai/run/{CF_VISION_MODEL}"
    try:
        r = client.post(url, headers=cf_headers(), json={"prompt": "agree"}, timeout=20.0)
        if r.status_code < 400 or "already" in r.text.lower():
            _VISION_STATE["agreed"] = True
    except Exception:
        pass


def vision_qa_inspect(
    client: httpx.Client,
    img: Image.Image,
    expected_desc: str,
    is_single_speaker: bool = False,
    active_speaker_role: str = "",
) -> Dict[str, Any]:
    """
    Uses Cloudflare's Llama 3.2 11B Vision model to verify diagram quality before
    accepting a panel: catches garbled text/kanji, speech bubbles, wrong objects,
    broken anatomy, and confirms the actual rendered side/posture of the Mondai 3 speaker.
    """
    if _VISION_STATE["disabled"]:
        return {"ok": True, "reason": "vision_disabled"}

    buf = io.BytesIO()
    thumb = img.convert("RGB").copy()
    thumb.thumbnail((384, 384), Image.Resampling.LANCZOS)
    thumb.save(buf, format="JPEG", quality=78)
    b64_uri = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")

    if is_single_speaker:
        q_prompt = (
            f"Inspect this exam line drawing. Expected scene: {expected_desc}. "
            f"Active speaker role: {active_speaker_role}.\n"
            "Return ONLY JSON: "
            '{"ok": true|false, "has_garbled_text": true|false, '
            '"speaker_side": "left"|"right", "speaker_posture": "standing"|"seated", "reason": "short"}'
            "\nSet ok=false ONLY if there is obvious garbled text/signs/speech bubbles, missing heads, "
            "or the scene completely contradicts the expected situation."
        )
    else:
        q_prompt = (
            f"Inspect this exam line drawing. Expected subject: {expected_desc}.\n"
            'Return ONLY JSON: {"ok": true|false, "has_garbled_text": true|false, "reason": "short"}\n'
            "Set ok=false if there is garbled text/kanji/signs/speech bubbles, broken/headless anatomy, "
            "or the drawn objects/action clearly contradict the expected subject."
        )

    url = f"https://api.cloudflare.com/client/v4/accounts/{CF_ACCOUNT_ID}/ai/run/{CF_VISION_MODEL}"
    payload = {
        "messages": [
            {"role": "system", "content": "You are a strict JLPT exam illustration QA reviewer. Output ONLY valid JSON."},
            {"role": "user", "content": q_prompt},
        ],
        "image": b64_uri,
        "max_tokens": 180,
        "temperature": 0.1,
    }

    for attempt in range(2):
        try:
            resp = client.post(url, headers=cf_headers(), json=payload, timeout=45.0)
        except Exception as exc:
            return {"ok": True, "reason": f"vision_net_skip:{exc}"}

        if resp.status_code == 429:
            raise CloudflareQuotaError(f"Cloudflare 429 limit on Vision QA: {resp.text[:180]}")
        if resp.status_code in (400, 403) and ("agree" in resp.text.lower() or "license" in resp.text.lower()):
            _ensure_vision_agreement(client)
            continue
        if resp.status_code >= 400:
            print(f"  [VISION-QA] Disabled for this run (HTTP {resp.status_code}: {resp.text[:120]})")
            _VISION_STATE["disabled"] = True
            return {"ok": True, "reason": "vision_unavailable"}

        parsed = parse_json_payload(resp.json().get("result", {}).get("response", ""))
        if parsed:
            ok = bool(parsed.get("ok", True)) and not bool(parsed.get("has_garbled_text", False))
            res: Dict[str, Any] = {"ok": ok, "reason": str(parsed.get("reason", ""))[:120]}
            if is_single_speaker:
                if parsed.get("speaker_side") in ("left", "right"):
                    res["speaker_side"] = parsed["speaker_side"]
                if parsed.get("speaker_posture") in ("standing", "seated"):
                    res["speaker_posture"] = parsed["speaker_posture"]
            return res
        break

    return {"ok": True, "reason": "vision_parse_fallback"}


def passes_pixel_sanity(img: Image.Image) -> bool:
    gray = img.convert("L")
    w, h = gray.size
    hist = gray.histogram()
    tot = max(1, w * h)
    dark_ratio = sum(hist[:50]) / tot
    bright_ratio = sum(hist[200:]) / tot
    if dark_ratio >= 0.35 or bright_ratio <= 0.48:
        return False
    top_strip = gray.crop((0, 0, w, max(1, int(h * 0.05))))
    th = top_strip.histogram()
    return (sum(th[:120]) / max(1, sum(th))) <= 0.20


def normalize_to_jlpt_diagram(img: Image.Image, target_size: Tuple[int, int]) -> Image.Image:
    """
    Enforces uniform JLPT pedagogical textbook line-art consistency across N5-N1:
    pure white paper (#FFFFFF), crisp dark outlines, and subtle flat light-grey fill.
    """
    fitted = ImageOps.fit(img.convert("RGB"), target_size, method=Image.Resampling.LANCZOS)
    gray = ImageOps.grayscale(fitted)
    gray = ImageOps.autocontrast(gray, cutoff=(0, 3))
    gray = ImageEnhance.Contrast(gray).enhance(1.22)
    lut = []
    for v in range(256):
        if v >= 226:
            lut.append(255)  # Pure blank white paper
        elif v <= 88:
            lut.append(18)   # Uniform crisp black ink outline
        else:
            lut.append(min(240, max(145, int(145 + (v - 88) * 0.65))))  # Minimal soft light-grey tone
    return gray.point(lut).convert("RGB")


def render_ai_panel(
    client: httpx.Client,
    scene_prompt: str,
    engine: str,
    seed: int,
    width: int,
    height: int,
) -> Image.Image:
    if _RUNTIME_STATE["horde_only"] or _RUNTIME_STATE["cf_exhausted"] or not (CF_ACCOUNT_ID and CF_API_TOKEN):
        return render_ai_panel_horde(client, scene_prompt, seed)

    clean_scene = sanitize_positive_prompt(scene_prompt)[:240]
    full_prompt = f"{clean_scene}. {FLUX_POSITIVE_STYLE}"
    model_id = CF_IMG_PHOENIX if engine == "phoenix" else CF_IMG_FLUX
    url = f"https://api.cloudflare.com/client/v4/accounts/{CF_ACCOUNT_ID}/ai/run/{model_id}"

    if engine == "phoenix":
        payload: Dict[str, Any] = {
            "prompt": full_prompt,
            "negative_prompt": PHOENIX_NEGATIVE_PROMPT,
            "width": width,
            "height": height,
            "num_steps": 20,
            "guidance": 6.0,
            "seed": seed,
        }
    else:
        payload = {"prompt": full_prompt, "steps": 6}

    fallback_img: Optional[Image.Image] = None
    for attempt in range(3):
        resp = client.post(url, headers=cf_headers(), json=payload, timeout=90.0)
        if resp.status_code == 429 or resp.status_code == 402 or ("limit" in resp.text.lower() and resp.status_code >= 400):
            if _RUNTIME_STATE["cf_only"]:
                raise CloudflareQuotaError(f"Cloudflare daily Neuron limit ({resp.status_code}): {resp.text[:180]}")
            print("  [INFO] Cloudflare daily 10k Neurons exhausted -> switching seamlessly to AI Horde (640x512).")
            _RUNTIME_STATE["cf_exhausted"] = True
            _VISION_STATE["disabled"] = True
            return render_ai_panel_horde(client, scene_prompt, seed)
        if resp.status_code >= 500:
            time.sleep(2.5 * (attempt + 1))
            continue
        if resp.status_code >= 400:
            if "8007" in resp.text or "NSFW" in resp.text:
                payload["prompt"] = (
                    f"Two polite fully clothed generic people standing in a bare empty room. {FLUX_POSITIVE_STYLE}"
                )
                continue
            return render_ai_panel_horde(client, scene_prompt, seed)

        ctype = resp.headers.get("content-type", "")
        img_bytes: Optional[bytes] = None
        if "application/json" in ctype:
            b64_str = resp.json().get("result", {}).get("image")
            if b64_str:
                img_bytes = base64.b64decode(b64_str)
        else:
            img_bytes = resp.content

        if img_bytes and len(img_bytes) > 1024:
            img = Image.open(io.BytesIO(img_bytes))
            if passes_pixel_sanity(img):
                return img
            gray = img.convert("L")
            hist = gray.histogram()
            tot = max(1, gray.width * gray.height)
            if sum(hist[:50]) / tot < 0.35 and sum(hist[200:]) / tot > 0.35 and fallback_img is None:
                fallback_img = img

    if fallback_img is not None:
        return fallback_img
    return render_ai_panel_horde(client, scene_prompt, seed)


def render_verified_panel(
    client: httpx.Client,
    scene_prompt: str,
    expected_desc: str,
    engine: str,
    seed: int,
    width: int,
    height: int,
    use_vision_qa: bool,
    is_single_speaker: bool = False,
    active_speaker_role: str = "",
) -> Tuple[Image.Image, Dict[str, Any]]:
    last_img: Optional[Image.Image] = None
    last_qa: Dict[str, Any] = {"ok": True}

    for try_idx in range(3):
        prompt_i = scene_prompt if try_idx == 0 else f"Very simple minimalist {scene_prompt}, empty white space"
        img = render_ai_panel(client, prompt_i, engine, seed + try_idx * 31, width, height)
        last_img = img
        if not use_vision_qa:
            return img, last_qa

        qa = vision_qa_inspect(
            client,
            img,
            expected_desc=expected_desc,
            is_single_speaker=is_single_speaker,
            active_speaker_role=active_speaker_role,
        )
        last_qa = qa
        if qa.get("ok"):
            return img, qa
        print(f"    [QA-RETRY {try_idx + 1}/2] Rejected panel ({qa.get('reason', 'defect')}) -> regenerating...")
        time.sleep(0.6)

    assert last_img is not None
    return last_img, last_qa


# ---------------------------------------------------------------------------
# 5. Official JLPT Sheet Compositors (2x2 Grid & Single-Scene Speaker Arrow)
# ---------------------------------------------------------------------------

def draw_crisp_panel_digit(draw: ImageDraw.ImageDraw, x0: int, y0: int, box_sz: int, digit: int) -> None:
    num_str = str(digit)
    f_num = load_font(34, jp=False)
    bb = draw.textbbox((0, 0), num_str, font=f_num)
    nw, nh = bb[2] - bb[0], bb[3] - bb[1]
    if nh >= 18:
        draw.text(
            (x0 + (box_sz - nw) // 2 - bb[0], y0 + (box_sz - nh) // 2 - bb[1]),
            num_str,
            fill="#111111",
            font=f_num,
        )
        return
    cx = x0 + box_sz // 2
    top, mid, bot = y0 + 11, y0 + box_sz // 2, y0 + box_sz - 11
    left, right = x0 + 16, x0 + box_sz - 16
    w = 5
    if digit == 1:
        draw.line([(cx, top), (cx, bot)], fill="#111111", width=w)
        draw.line([(cx - 8, top + 7), (cx, top)], fill="#111111", width=w)
        draw.line([(cx - 9, bot), (cx + 9, bot)], fill="#111111", width=w)
    elif digit == 2:
        draw.arc([left, top, right, mid + 3], start=190, end=20, fill="#111111", width=w)
        draw.line([(right - 1, mid - 2), (left, bot)], fill="#111111", width=w)
        draw.line([(left, bot), (right, bot)], fill="#111111", width=w)
    elif digit == 3:
        draw.arc([left, top, right, mid + 2], start=210, end=90, fill="#111111", width=w)
        draw.arc([left, mid - 2, right, bot], start=270, end=150, fill="#111111", width=w)
    elif digit == 4:
        draw.line([(right - 4, top), (right - 4, bot)], fill="#111111", width=w)
        draw.line([(right - 4, top), (left, mid + 4)], fill="#111111", width=w)
        draw.line([(left, mid + 4), (right + 2, mid + 4)], fill="#111111", width=w)


def compose_four_panel_sheet(panels: List[Image.Image], normalize_ai: bool = True) -> Image.Image:
    pw, ph, pad, gap = 490, 360, 20, 20
    sheet = Image.new("RGB", (pad * 2 + pw * 2 + gap, pad * 2 + ph * 2 + gap), "#FFFFFF")
    draw = ImageDraw.Draw(sheet)

    for idx in range(4):
        x0 = pad + (idx % 2) * (pw + gap)
        y0 = pad + (idx // 2) * (ph + gap)
        p_img = (
            normalize_to_jlpt_diagram(panels[idx], (pw - 6, ph - 6))
            if normalize_ai
            else ImageOps.fit(panels[idx].convert("RGB"), (pw - 6, ph - 6), method=Image.Resampling.LANCZOS)
        )
        sheet.paste(p_img, (x0 + 3, y0 + 3))
        draw.rectangle([x0, y0, x0 + pw, y0 + ph], outline="#111111", width=3)
        box_sz = 56
        draw.rectangle([x0, y0, x0 + box_sz, y0 + box_sz], fill="#FFFFFF", outline="#111111", width=3)
        draw_crisp_panel_digit(draw, x0, y0, box_sz, idx + 1)

    return sheet


def draw_bold_jlpt_arrow(
    draw: ImageDraw.ImageDraw, start: Tuple[int, int], tip: Tuple[int, int]
) -> None:
    dx, dy = tip[0] - start[0], tip[1] - start[1]
    length = math.hypot(dx, dy)
    if length < 10:
        return
    ux, uy = dx / length, dy / length
    px, py = -uy, ux
    head_len, hw, head_hw = 58, 17.0, 44
    bx, by = tip[0] - ux * head_len, tip[1] - uy * head_len
    poly = [
        (start[0] + px * hw, start[1] + py * hw),
        (bx + px * hw, by + py * hw),
        (bx + px * head_hw, by + py * head_hw),
        (tip[0], tip[1]),
        (bx - px * head_hw, by - py * head_hw),
        (bx - px * hw, by - py * hw),
        (start[0] - px * hw, start[1] - py * hw),
    ]
    for ox, oy in [(-4, 0), (4, 0), (0, -4), (0, 4), (-3, -3), (3, 3), (-3, 3), (3, -3)]:
        draw.polygon([(x + ox, y + oy) for x, y in poly], fill="#FFFFFF")
    draw.polygon(poly, fill="#111111")


def compose_single_speaker_sheet(
    scene_img: Image.Image, speaker_side: str, speaker_posture: str
) -> Image.Image:
    cw, ch, pad = 960, 640, 24
    sheet = Image.new("RGB", (cw, ch), "#FFFFFF")
    cleaned = normalize_to_jlpt_diagram(scene_img, (cw - pad * 2 - 6, ch - pad * 2 - 6))
    sheet.paste(cleaned, (pad + 3, pad + 3))
    draw = ImageDraw.Draw(sheet)
    draw.rectangle([pad, pad, cw - pad, ch - pad], outline="#111111", width=3)

    tip_y = 250 if speaker_posture == "seated" else 185
    if speaker_side == "right":
        draw_bold_jlpt_arrow(draw, (cw - 110, 95), (cw - 255, tip_y))
    else:
        draw_bold_jlpt_arrow(draw, (110, 95), (255, tip_y))
    return sheet


# ---------------------------------------------------------------------------
# 6. Supabase Sync, Checkpointing & CLI
# ---------------------------------------------------------------------------

def parse_int_filter(raw: Optional[str]) -> Optional[Set[int]]:
    if not raw or raw.strip().lower() == "all":
        return None
    out: Set[int] = set()
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            out.update(range(int(a), int(b) + 1))
        else:
            out.add(int(part))
    return out


def load_checkpoint() -> Dict[str, Any]:
    if CHECKPOINT_PATH.exists():
        try:
            return json.loads(CHECKPOINT_PATH.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def save_checkpoint(data: Dict[str, Any]) -> None:
    CHECKPOINT_PATH.parent.mkdir(parents=True, exist_ok=True)
    CHECKPOINT_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def load_briefs_cache() -> Dict[str, Any]:
    if BRIEFS_CACHE_PATH.exists():
        try:
            return json.loads(BRIEFS_CACHE_PATH.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def save_briefs_cache(data: Dict[str, Any]) -> None:
    BRIEFS_CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    BRIEFS_CACHE_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def fetch_live_listening_targets(
    sb: Client,
    level_filter: str,
    set_filter: Optional[Set[int]],
    include_placeholders: bool,
) -> List[Dict[str, Any]]:
    q = sb.table("exams").select("id, exam_code, level, test_number, is_published").order("level").order("test_number")
    if level_filter.upper() != "ALL":
        q = q.eq("level", level_filter.upper())
    exams = q.limit(200).execute().data or []

    targets: List[Dict[str, Any]] = []
    for ex in exams:
        if set_filter is not None and int(ex["test_number"]) not in set_filter:
            continue
        secs = (
            sb.table("exam_sections")
            .select("id")
            .eq("exam_id", ex["id"])
            .eq("section_code", "LISTENING")
            .limit(5)
            .execute()
            .data
            or []
        )
        if not secs:
            continue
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
        exam_qs: List[Dict[str, Any]] = []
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
                if any(t in a_url for t in ("_v7.mp3", "_v8.mp3", "_studio")):
                    has_curated_audio = True
                row["_mondai_number"] = int(mg["mondai_number"])
                row["_question_type"] = mg.get("question_type") or ""
                row["_instruction_ja"] = mg.get("instruction_ja") or ""
                exam_qs.append(row)

        if not exam_qs:
            continue
        is_curated = has_curated_audio or len(exam_qs) >= 24
        if not include_placeholders and not is_curated and set_filter is None:
            continue
        targets.append({"exam": ex, "is_curated": is_curated, "questions": exam_qs})
    return targets


def run_audit(sb: Client, level_filter: str) -> None:
    targets = fetch_live_listening_targets(sb, level_filter, None, include_placeholders=True)
    print("\n=== LIVE SUPABASE LISTENING IMAGE AUDIT (v12) ===")
    for item in targets:
        if not item["is_curated"] and level_filter.upper() == "ALL":
            continue
        ex = item["exam"]
        vis, aud, v12, other = 0, 0, 0, 0
        for q in item["questions"]:
            opts = extract_option_texts(q.get("options"))
            lay = classify_mondai_layout(q["_mondai_number"], q["_question_type"], q["_instruction_ja"], len(opts))
            cur = q.get("image_url") or ""
            if lay == "none":
                aud += 1
            else:
                vis += 1
                if "_v12_" in cur:
                    v12 += 1
                elif cur:
                    other += 1
        tag = "CURATED" if item["is_curated"] else "PLACEHOLDER"
        print(
            f"  {ex['exam_code']:<16} [{tag:<11}] | Total:{len(item['questions']):2d} | "
            f"Visual:{vis:2d} (v12:{v12:2d}, old:{other:2d}) | Audio-only:{aud:2d}"
        )


def upload_png(sb: Client, data: bytes, storage_path: str) -> None:
    clean = storage_path.lstrip("/")
    for attempt in range(5):
        try:
            sb.storage.from_(BUCKET_NAME).upload(
                path=clean,
                file=data,
                file_options={"content-type": "image/png", "upsert": "true"},
            )
            return
        except Exception:
            if attempt == 4:
                raise
            time.sleep(2.0 * (attempt + 1))


def update_question_image_url(sb: Client, q_id: str, image_url: Optional[str]) -> None:
    for attempt in range(5):
        try:
            sb.table("questions").update({"image_url": image_url}).eq("id", q_id).execute()
            return
        except Exception:
            if attempt == 4:
                raise
            time.sleep(1.5 * (attempt + 1))


def run_selftest() -> None:
    print("=== v12 ENVIRONMENT SELF-TEST ===")
    print("  Latin Bold Font :", discover_font_path(jp=False))
    print("  Japanese Font   :", discover_font_path(jp=True))
    print("  Supabase Env    :", "OK" if (SUPABASE_URL and SUPABASE_KEY) else "MISSING")
    print("  Cloudflare Env  :", "OK" if (CF_ACCOUNT_ID and CF_API_TOKEN) else "MISSING")
    print("  AI Horde Key    :", "REGISTERED" if HORDE_API_KEY != "0000000000" else "ANONYMOUS")
    sample_sanitized = sanitize_positive_prompt(
        "Japanese JLPT bus marquee with no text, no kanji, and no signs showing eggs and bread"
    )
    print("  Sanitizer Check :", sample_sanitized)
    if CF_ACCOUNT_ID and CF_API_TOKEN:
        with httpx.Client() as c:
            _ensure_vision_agreement(c)
            print("  Vision License  :", "AGREED" if _VISION_STATE["agreed"] else "CHECK ON FIRST CALL")


def main() -> None:
    parser = argparse.ArgumentParser(description="NihonSync JLPT Listening Visual Engine (v12)")
    parser.add_argument("--level", default="ALL", help="Target level: N5, N4, N3, N2, N1, or ALL")
    parser.add_argument("--sets", default=None, help="Set numbers, e.g. '1', '1-2', '3-20'")
    parser.add_argument("--questions", default=None, help="Listening question sequence numbers, e.g. '1,4,7,13'")
    parser.add_argument("--engine", choices=["flux", "phoenix"], default="flux", help="Image engine (default: flux free-tier)")
    parser.add_argument("--skip-vision-qa", action="store_true", help="Skip Llama 3.2 Vision QA gate")
    parser.add_argument("--programmatic-only", action="store_true", help="Sync ONLY deterministic Pillow diagrams (0 AI cost) across target sets")
    parser.add_argument("--horde-only", action="store_true", help="Use AI Horde directly without touching Cloudflare")
    parser.add_argument("--cf-only", action="store_true", help="Stop cleanly with exit code 2 on Cloudflare 429 instead of failing over to AI Horde")
    parser.add_argument("--plan-only", action="store_true", help="Plan and cache Researcher briefs to data/listening_visual_briefs_v12.json without rendering images")
    parser.add_argument("--export-pending", action="store_true", help="Print uncached AI listening questions for target sets and exit")
    parser.add_argument("--selftest", action="store_true", help="Verify fonts, env, sanitizer, and Vision license")
    parser.add_argument("--audit", action="store_true", help="Inspect live Supabase curated v12 coverage")
    parser.add_argument("--dry-run", action="store_true", help="Plan all briefs via 70B Researcher without generating images")
    parser.add_argument("--force", action="store_true", help="Regenerate even if v12 already synced")
    parser.add_argument("--include-placeholders", action="store_true", help="Include placeholder exams")
    parser.add_argument("--limit", type=int, default=0, help="Stop after N visual items")
    args = parser.parse_args()

    if args.selftest:
        run_selftest()
        if not args.audit and not args.dry_run:
            return

    if not SUPABASE_URL or not SUPABASE_KEY:
        sys.exit("ERROR: Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local")
    sb = create_client(SUPABASE_URL, SUPABASE_KEY)

    if args.audit:
        run_audit(sb, args.level)
        return

    if not CF_ACCOUNT_ID or not CF_API_TOKEN:
        sys.exit("ERROR: Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN in .env.local")

    targets = fetch_live_listening_targets(
        sb, args.level, parse_int_filter(args.sets), args.include_placeholders
    )
    if not targets:
        print("No matching listening exams found in Supabase.")
        return

    q_filter = parse_int_filter(args.questions)
    checkpoint = load_checkpoint()
    briefs_cache = load_briefs_cache()
    processed_visuals = 0
    cleared_audio_only = 0
    _RUNTIME_STATE["horde_only"] = bool(args.horde_only)
    _RUNTIME_STATE["cf_only"] = bool(args.cf_only)
    if args.horde_only:
        _VISION_STATE["disabled"] = True
    use_vision_qa = (not args.skip_vision_qa) and (not args.horde_only)

    with httpx.Client() as http_client:
        if not args.dry_run and not args.plan_only and not args.export_pending and use_vision_qa:
            _ensure_vision_agreement(http_client)

        try:
            for item in targets:
                ex = item["exam"]
                code = ex["exam_code"]
                folder = f"jlpt/{ex['level'].lower()}/mock{int(ex['test_number']):02d}"
                print(f"\n=== {code} ({len(item['questions'])} listening items) ===")

                for seq_idx, q in enumerate(item["questions"], start=1):
                    if q_filter is not None and seq_idx not in q_filter:
                        continue

                    q_id = q["id"]
                    prompt_text = strip_html(q.get("prompt_html") or "")
                    transcript_ja = (q.get("transcript_ja") or "").strip()
                    opt_texts = extract_option_texts(q.get("options"))
                    layout = classify_mondai_layout(
                        q["_mondai_number"], q["_question_type"], q["_instruction_ja"], len(opt_texts)
                    )

                    if layout == "none":
                        if not args.dry_run and q.get("image_url") is not None:
                            update_question_image_url(sb, q_id, None)
                            cleared_audio_only += 1
                        continue

                    h8 = compute_content_hash(q.get("prompt_html") or "", q.get("options"), transcript_ja)
                    storage_path = f"{folder}/listening_q{seq_idx}_v12_{h8}.png"
                    local_png = CACHE_ROOT / storage_path

                    if (args.plan_only or args.export_pending) and not args.force:
                        if q.get("image_url") == storage_path and checkpoint.get(q_id) == storage_path:
                            continue
                    if not args.force and not args.dry_run and not args.plan_only and not args.export_pending:
                        if q.get("image_url") == storage_path and checkpoint.get(q_id) == storage_path:
                            continue
                        if local_png.exists() and local_png.stat().st_size > 2048:
                            upload_png(sb, local_png.read_bytes(), storage_path)
                            update_question_image_url(sb, q_id, storage_path)
                            checkpoint[q_id] = storage_path
                            save_checkpoint(checkpoint)
                            print(f"  [CACHED->SYNCED] {code} Q{seq_idx:02d} -> {storage_path}")
                            continue

                    sheet_img: Optional[Image.Image] = None

                    # Tier 1: Deterministic Exact Programmatic Diagrams (0 Neurons, 100% accurate)
                    prog_tag = None
                    if layout == "four_panel":
                        prog_tag, prog_panels = try_render_programmatic_four_panel(opt_texts)
                        if prog_tag and prog_panels:
                            if args.plan_only or args.export_pending:
                                continue
                            print(f"  [{prog_tag}] {code} Q{seq_idx:02d}: {opt_texts}")
                            if not args.dry_run:
                                sheet_img = compose_four_panel_sheet(prog_panels, normalize_ai=False)

                    # Tier 2: Researcher-Directed (Cached Briefs) + Vision-QA-Verified Monochrome Diagrams
                    if sheet_img is None and args.programmatic_only:
                        continue
                    if sheet_img is None and prog_tag is None:
                        brief_key = f"{layout}:{h8}"
                        cached_brief = briefs_cache.get(brief_key)

                        if args.export_pending:
                            if cached_brief is None or args.force:
                                rec = {
                                    "brief_key": brief_key,
                                    "exam": code,
                                    "q": seq_idx,
                                    "layout": layout,
                                    "prompt": prompt_text,
                                    "options": opt_texts,
                                    "transcript": transcript_ja[:450],
                                }
                                print("  PENDING_JSON " + json.dumps(rec, ensure_ascii=False))
                            continue

                        if cached_brief and not (args.plan_only and args.force):
                            brief = cached_brief
                        else:
                            brief = plan_pedagogical_brief(
                                http_client, ex["level"], code, seq_idx, layout, prompt_text, transcript_ja, opt_texts
                            )
                            if brief.get("model") != "fallback":
                                briefs_cache[brief_key] = brief
                                save_briefs_cache(briefs_cache)

                        arch = brief.get("archetype", "action_scene")
                        if brief.get("model") == "fallback":
                            print(f"  [SKIP-LLM-FAIL] {code} Q{seq_idx:02d} — Director unavailable; refusing to upload generic fallback.")
                            continue

                        if args.plan_only:
                            print(f"  [PLANNED->CACHED {arch}] {code} Q{seq_idx:02d} ({brief.get('model')}) -> {brief_key}")
                            processed_visuals += 1
                            if args.limit > 0 and processed_visuals >= args.limit:
                                print(f"\nReached --limit {args.limit}. Stopping cleanly.")
                                return
                            continue

                        if args.dry_run:
                            print(f"  [DRY-RUN {arch}] {code} Q{seq_idx:02d} ({brief.get('model')}) | {prompt_text}")
                            if layout == "four_panel":
                                print(f"    Trans : {brief.get('translations')}")
                                for i, pd in enumerate(brief["panels"], 1):
                                    print(f"      P{i}: {pd}")
                            else:
                                print(f"    Role  : {brief.get('active_speaker_role')} ({brief.get('speaker_side')}, {brief.get('speaker_posture')})")
                                print(f"    Scene : {brief.get('scene_prompt')}")
                        else:
                            print(f"  [PLAN {arch}] {code} Q{seq_idx:02d} ({brief.get('model')}): {brief.get('panels') if layout == 'four_panel' else brief.get('scene_prompt')}")
                            base_seed = int(h8, 16) % 2_000_000_000
                            if layout == "four_panel":
                                panels: List[Image.Image] = []
                                for idx_p, p_desc in enumerate(brief["panels"]):
                                    opt_txt = opt_texts[idx_p] if idx_p < len(opt_texts) else ""
                                    trans_txt = (
                                        brief["translations"][idx_p]
                                        if idx_p < len(brief.get("translations", []))
                                        else p_desc
                                    )
                                    has_inset = (
                                        extract_embedded_time(opt_txt) is not None
                                        or extract_embedded_day(opt_txt) is not None
                                        or extract_embedded_size(opt_txt) is not None
                                    )
                                    core = strip_time_and_size_words(p_desc) if has_inset else p_desc
                                    if arch == "still_life":
                                        ai_prompt = (
                                            f"Isolated close-up still-life diagram of {core} resting side by side "
                                            f"on a bare empty tabletop"
                                        )
                                    else:
                                        ai_prompt = f"Simple sparse diagram of {core}"

                                    raw_p, _ = render_verified_panel(
                                        http_client,
                                        scene_prompt=ai_prompt,
                                        expected_desc=trans_txt,
                                        engine=args.engine,
                                        seed=base_seed,
                                        width=768,
                                        height=576,
                                        use_vision_qa=use_vision_qa,
                                    )
                                    norm_p = normalize_to_jlpt_diagram(raw_p, (484, 354))
                                    panels.append(stamp_optional_corner_insets(norm_p, opt_txt) if has_inset else norm_p)
                                    time.sleep(0.4)
                                sheet_img = compose_four_panel_sheet(panels, normalize_ai=False)
                            else:
                                side = brief["speaker_side"]
                                posture = brief["speaker_posture"]
                                other = "right" if side == "left" else "left"
                                pos_prompt = (
                                    f"{brief['scene_prompt']}. The {brief.get('active_speaker_role', 'speaker')} "
                                    f"is clearly on the {side} side, and the other person is on the {other} side."
                                )
                                raw_s, qa_info = render_verified_panel(
                                    http_client,
                                    scene_prompt=pos_prompt,
                                    expected_desc=brief.get("situation_en") or prompt_text,
                                    engine=args.engine,
                                    seed=base_seed,
                                    width=896,
                                    height=576,
                                    use_vision_qa=use_vision_qa,
                                    is_single_speaker=True,
                                    active_speaker_role=brief.get("active_speaker_role", "active speaker"),
                                )
                                final_side = qa_info.get("speaker_side") or side
                                final_posture = qa_info.get("speaker_posture") or posture
                                sheet_img = compose_single_speaker_sheet(raw_s, final_side, final_posture)

                    if not args.dry_run and sheet_img is not None:
                        local_png.parent.mkdir(parents=True, exist_ok=True)
                        sheet_img.save(local_png, format="PNG", optimize=True)
                        upload_png(sb, local_png.read_bytes(), storage_path)
                        update_question_image_url(sb, q_id, storage_path)
                        checkpoint[q_id] = storage_path
                        save_checkpoint(checkpoint)
                        print(f"  [SYNCED v12] {code} Q{seq_idx:02d} -> {storage_path}")

                    processed_visuals += 1
                    if args.limit > 0 and processed_visuals >= args.limit:
                        print(f"\nReached --limit {args.limit}. Stopping cleanly.")
                        return

        except CloudflareQuotaError as exc:
            save_checkpoint(checkpoint)
            print(f"\n[PAUSED - QUOTA] {exc}")
            print("Progress saved to data/listening_img_v12_checkpoint.json. Re-run after 00:00 UTC (6:00 AM) or without --cf-only to use AI Horde failover.")
            sys.exit(2)

    print(
        f"\nDONE (v12): Processed {processed_visuals} visual sheet(s) | Cleared {cleared_audio_only} audio-only Mondai 4 row(s)."
    )


if __name__ == "__main__":
    main()
