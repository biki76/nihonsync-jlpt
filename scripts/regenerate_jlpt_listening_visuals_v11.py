#!/usr/bin/env python3
"""
NihonSync JLPT Listening Visual Regenerator (v11 — 作題担当研究員 Edition)
---------------------------------------------------------------------------
1. Reads LIVE listening questions directly from Supabase PostgreSQL
   (exams -> exam_sections[LISTENING] -> mondai_groups -> questions).
2. Uses Cloudflare Workers AI:
   - @cf/meta/llama-3.1-8b-instruct as Senior Item-Writing Researcher (作題担当研究員)
     to convert each question's prompt_html, transcript_ja, and options into
     unambiguous, culturally appropriate JLPT pedagogical diagram briefs.
   - @cf/black-forest-labs/flux-1-schnell (with SDXL fallback) to render strict
     monochrome minimalist line-art illustrations using a locked per-question seed.
3. Renders mathematically exact monochrome textbook analog clocks & calendars
   programmatically when all 4 options test pure time or day-of-week values.
4. Composites official 2x2 numbered grids (Mondai 1-2) and single-scene bold
   speaker-arrow frames (Mondai 3), while enforcing image_url=NULL on Mondai 4.
5. Uploads content-hashed PNGs (_v11_{hash8}.png) to Supabase Storage ('jlpt-media')
   and updates public.questions.image_url strictly by question UUID.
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

CF_LLM_MODELS = [
    "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    "@cf/google/gemma-3-12b-it",
    "@cf/meta/llama-3.1-8b-instruct",
]
CF_IMG_PRIMARY = "@cf/black-forest-labs/flux-1-schnell"
CF_IMG_FALLBACK = "@cf/bytedance/stable-diffusion-xl-lightning"

CACHE_ROOT = Path("data/generated_listening_sheets_v11")
CHECKPOINT_PATH = Path("data/listening_img_v11_checkpoint.json")
BUCKET_NAME = "jlpt-media"

STYLE_PREFIX = (
    "Clean black-and-white minimalist ink line-art textbook illustration on pure solid white paper, "
    "uniform thin black outlines, flat 2D eye-level perspective, simple neutral character faces, "
    "minimal light-grey flat fill, completely empty pure white background."
)

SDXL_NEGATIVE_PROMPT = (
    "color, colorful, 3d, photo, text, letters, kanji, hiragana, katakana, numbers, "
    "sign, signboard, poster, banner, train ad, watermark, speech bubble, "
    "cross-hatching, dark background, split screen, border, cropped head, nsfw"
)

FONT_BOLD_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
    "/system/fonts/Roboto-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
]

FONT_JP_CANDIDATES = [
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/noto/NotoSansJP-Regular.ttf",
    "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
    "/system/fonts/NotoSansCJK-Regular.ttc",
    "/system/fonts/DroidSansFallback.ttf",
]

KANJI_NUMS = {
    "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6,
    "七": 7, "八": 8, "九": 9, "十": 10, "十一": 11, "十二": 12,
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


class CloudflareQuotaError(RuntimeError):
    """Raised when Cloudflare Workers AI daily free Neurons or rate limits are hit."""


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


_FONT_CACHE: Dict[str, Optional[str]] = {}


def _discover_font_path(jp: bool = False) -> Optional[str]:
    key = "jp" if jp else "latin"
    if key in _FONT_CACHE:
        return _FONT_CACHE[key]

    candidates = FONT_JP_CANDIDATES if jp else FONT_BOLD_CANDIDATES
    for path in candidates:
        if Path(path).exists():
            _FONT_CACHE[key] = path
            return path

    search_roots = [
        Path("/usr/share/fonts"),
        Path("/usr/local/share/fonts"),
        Path("/system/fonts"),
        Path("/data/data/com.termux/files/usr/share/fonts"),
    ]
    found: List[Path] = []
    for root in search_roots:
        if root.exists():
            for ext in ("*.ttf", "*.otf", "*.ttc"):
                try:
                    found.extend(root.rglob(ext))
                except OSError:
                    continue

    if jp:
        prefs = ("notosanscjk", "notosansjp", "cjk", "jp", "droidsansfallback", "gothic")
    else:
        prefs = ("dejavusans-bold", "roboto-bold", "notosans-bold", "liberationsans-bold", "bold", "sans")

    for pref in prefs:
        for fpath in found:
            if pref in fpath.name.lower():
                _FONT_CACHE[key] = str(fpath)
                return str(fpath)

    if found and not jp:
        _FONT_CACHE[key] = str(found[0])
        return str(found[0])

    _FONT_CACHE[key] = None
    return None


def load_font(size: int, jp: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    fpath = _discover_font_path(jp=jp)
    if fpath:
        try:
            return ImageFont.truetype(fpath, size=size)
        except OSError:
            pass
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def draw_crisp_panel_digit(draw: ImageDraw.ImageDraw, x0: int, y0: int, box_sz: int, digit: int) -> None:
    """Draws a large, crisp centered numeral (1..4), falling back to bold vector strokes if no TTF exists."""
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

    # Vector fallback (guaranteed bold 32px-tall JLPT textbook numerals)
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


def classify_mondai_layout(
    mondai_number: int, question_type: str, instruction_ja: str, opt_count: int
) -> str:
    qt = (question_type or "").lower()
    ins = (instruction_ja or "")

    # Mondai 4 / Quick Response is strictly audio-only
    if (
        "quick" in qt
        or "response" in qt
        or "即時" in ins
        or "応答" in ins
        or mondai_number >= 4
    ):
        return "none"

    # Mondai 3 / Verbal Expressions uses a single scene + bold speaker arrow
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

    # Mondai 1 & 2 (Task-based / Key Points): 4-panel visual sheet when 4 options exist
    if opt_count == 4:
        return "four_panel"
    return "single_speaker_arrow" if opt_count == 3 else "none"


def parse_pure_clock_time(text: str) -> Optional[Tuple[int, int]]:
    clean = text.strip()
    if len(clean) > 18:
        return None
    m_dig = re.fullmatch(r"(?:午前|午後|ごぜん|ごご)?\s*(\d{1,2})\s*[:：]\s*(\d{2})\s*", clean)
    if m_dig:
        return int(m_dig.group(1)), int(m_dig.group(2))
    m_ja = re.fullmatch(
        r"(?:午前|午後|ごぜん|ごご)?\s*(十二|十一|十|九|八|七|六|五|四|三|二|一|\d{1,2})\s*(?:時|じ)\s*(半|はん|(?:三十|十五|四十五|十|二十|四十|五十|\d{1,2})\s*(?:分|ふん|ぷん))?\s*",
        clean,
    )
    if not m_ja:
        return None
    h_raw = m_ja.group(1)
    h = int(h_raw) if h_raw.isdigit() else KANJI_NUMS.get(h_raw, 12)
    min_raw = (m_ja.group(2) or "").strip()
    mins = 0
    if min_raw in ("半", "はん"):
        mins = 30
    elif "四十五" in min_raw:
        mins = 45
    elif "三十" in min_raw:
        mins = 30
    elif "十五" in min_raw:
        mins = 15
    elif "二十" in min_raw:
        mins = 20
    elif "四十" in min_raw:
        mins = 40
    elif "五十" in min_raw:
        mins = 50
    elif "十" in min_raw:
        mins = 10
    elif re.search(r"\d+", min_raw):
        mins = int(re.search(r"\d+", min_raw).group(0))
    return h, mins


def parse_pure_day(text: str) -> Optional[Tuple[str, str, Optional[Tuple[int, int]]]]:
    """
    Matches ONLY pure weekday options (e.g. '月曜日', '水よう日の 午後') or
    pure weekday + clock time options (e.g. '金よう日の 七時').
    Returns (day_kanji, am_pm_sub, optional_(hour, minute)), or None if extra
    action/place words are present so FLUX illustrates the scene instead.
    """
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
        rem = re.sub(r"\d{1,2}\s*[:：]\s*\d{2}", "", rem, count=1)
        rem = re.sub(
            r"(?:十二|十一|十|九|八|七|六|五|四|三|二|一|\d{1,2})(?:時|じ)(?:半|はん|(?:四十五|三十|十五|二十|四十|五十|十|五|\d{1,2})(?:分|ふん|ぷん))?",
            "",
            rem,
            count=1,
        )

    rem = re.sub(r"[のにからまで]", "", rem)
    if rem:
        return None
    return matched_kanji, sub, t_val


def _draw_analog_clock(
    draw: ImageDraw.ImageDraw, cx: int, cy: int, r: int, hour: int, minute: int, show_numbers: bool = True
) -> None:
    """Draws a crisp monochrome analog clock where hands never overlap 12/3/6/9 numerals."""
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255, outline=20, width=4 if r >= 80 else 3)
    if r >= 80:
        draw.ellipse([cx - r + 6, cy - r + 6, cx + r - 6, cy + r - 6], fill=255, outline=185, width=2)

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

    # Hands kept cleanly inside the numeral ring (zero overlap with 12/3/6/9)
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


def draw_programmatic_clock_panel(hour: int, minute: int, size: Tuple[int, int] = (500, 370)) -> Image.Image:
    w, h = size
    img = Image.new("L", (w, h), 255)
    draw = ImageDraw.Draw(img)
    _draw_analog_clock(draw, w // 2, h // 2 + 8, 128, hour, minute, show_numbers=True)
    return img.convert("RGB")


def draw_programmatic_calendar_panel(day_kanji: str, sub: str, size: Tuple[int, int] = (500, 370)) -> Image.Image:
    w, h = size
    img = Image.new("L", (w, h), 255)
    draw = ImageDraw.Draw(img)
    cw, ch = 220, 224
    x0 = (w - cw) // 2
    y0 = (h - ch) // 2 + 8

    draw.rounded_rectangle([x0, y0 + 20, x0 + cw, y0 + ch], radius=14, fill=255, outline=20, width=5)
    draw.rectangle([x0, y0 + 20, x0 + cw, y0 + 68], fill=215, outline=20, width=5)
    for rx in (x0 + 44, x0 + cw - 62):
        draw.rounded_rectangle([rx, y0, rx + 18, y0 + 36], radius=6, fill=255, outline=20, width=4)

    f_day = load_font(96, jp=True)
    bbox = draw.textbbox((0, 0), day_kanji, font=f_day)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    draw.text((x0 + (cw - tw) // 2 - bbox[0], y0 + 82 + (110 - th) // 2 - bbox[1]), day_kanji, fill=20, font=f_day)

    if sub:
        f_sub = load_font(24, jp=False)
        sb = draw.textbbox((0, 0), sub, font=f_sub)
        sw = sb[2] - sb[0]
        draw.text((x0 + (cw - sw) // 2, y0 + 30), sub, fill=20, font=f_sub)
    return img.convert("RGB")


def draw_programmatic_day_clock_panel(
    day_kanji: str, sub: str, hour: int, minute: int, size: Tuple[int, int] = (500, 370)
) -> Image.Image:
    """Renders a crisp monochrome JLPT tear-off calendar (left) + analog clock (right)."""
    w, h = size
    img = Image.new("L", (w, h), 255)
    draw = ImageDraw.Draw(img)

    cw, ch = 172, 204
    x0, y0 = 42, 92
    draw.rounded_rectangle([x0, y0 + 18, x0 + cw, y0 + ch], radius=12, fill=255, outline=20, width=4)
    draw.rectangle([x0, y0 + 18, x0 + cw, y0 + 58], fill=215, outline=20, width=4)
    for rx in (x0 + 34, x0 + cw - 50):
        draw.rounded_rectangle([rx, y0, rx + 16, y0 + 30], radius=5, fill=255, outline=20, width=4)

    f_day = load_font(84, jp=True)
    bb = draw.textbbox((0, 0), day_kanji, font=f_day)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    draw.text((x0 + (cw - tw) // 2 - bb[0], y0 + 66 + (122 - th) // 2 - bb[1]), day_kanji, fill=20, font=f_day)
    if sub:
        f_sub = load_font(22, jp=False)
        sb = draw.textbbox((0, 0), sub, font=f_sub)
        draw.text((x0 + (cw - (sb[2] - sb[0])) // 2, y0 + 25), sub, fill=20, font=f_sub)

    _draw_analog_clock(draw, 360, 200, 102, hour, minute, show_numbers=True)
    return img.convert("RGB")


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


def parse_pure_people(text: str) -> Optional[int]:
    """Matches pure headcount options like 'ひとり', 'ふたり', 'さんにん', 'よにん', '三人家族'."""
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
    """Matches pure time + people-count options like '七時に 四人' or '五時半に 五人'."""
    clean = re.sub(r"[\s\u3000、。・]", "", text.strip())
    t_val = extract_embedded_time(clean)
    if t_val is None:
        return None
    rem = re.sub(r"\d{1,2}\s*[:：]\s*\d{2}", "", clean, count=1)
    rem = re.sub(
        r"(?:午前|午後|ごぜん|ごご)?(?:十二|十一|十|九|八|七|六|五|四|三|二|一|\d{1,2})(?:時|じ)(?:半|はん|(?:四十五|三十|十五|二十|四十|五十|十|五|\d{1,2})(?:分|ふん|ぷん))?",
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
    if rem:
        return None
    return t_val[0], t_val[1], people


def _draw_person_bust(draw: ImageDraw.ImageDraw, cx: int, cy: int, scale: float = 1.0) -> None:
    """Draws one clean monochrome JLPT textbook human silhouette (head + shoulders)."""
    hr = int(18 * scale)
    sw = int(28 * scale)
    sh = int(36 * scale)
    draw.pieslice(
        [cx - sw, cy + hr - 2, cx + sw, cy + hr + sh * 2],
        start=180,
        end=360,
        fill=232,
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


def draw_programmatic_people_panel(people_count: int, size: Tuple[int, int] = (500, 370)) -> Image.Image:
    """Renders exact countable JLPT figures centered cleanly in the panel (fixes Q9)."""
    w, h = size
    img = Image.new("L", (w, h), 255)
    draw = ImageDraw.Draw(img)

    if people_count == 1:
        _draw_person_bust(draw, w // 2, 175, scale=1.55)
    elif people_count == 2:
        for cx in (175, 325):
            _draw_person_bust(draw, cx, 175, scale=1.35)
    elif people_count == 3:
        for cx in (125, 250, 375):
            _draw_person_bust(draw, cx, 175, scale=1.22)
    elif people_count == 4:
        for cx, cy in [(175, 132), (325, 132), (175, 245), (325, 245)]:
            _draw_person_bust(draw, cx, cy, scale=1.10)
    elif people_count == 5:
        for cx, cy in [(135, 132), (250, 132), (365, 132), (190, 245), (310, 245)]:
            _draw_person_bust(draw, cx, cy, scale=1.05)
    else:
        top_n = (people_count + 1) // 2
        bot_n = people_count - top_n
        for i in range(top_n):
            cx = int(95 + (310 / max(1, top_n - 1)) * i) if top_n > 1 else w // 2
            _draw_person_bust(draw, cx, 132, scale=0.95)
        for i in range(bot_n):
            cx = int(125 + (250 / max(1, bot_n - 1)) * i) if bot_n > 1 else w // 2
            _draw_person_bust(draw, cx, 245, scale=0.95)
    return img.convert("RGB")


def draw_programmatic_time_people_panel(
    hour: int, minute: int, people_count: int, size: Tuple[int, int] = (500, 370)
) -> Image.Image:
    """Renders exact countable JLPT figures (left) + crisp labeled analog clock (right)."""
    w, h = size
    img = Image.new("L", (w, h), 255)
    draw = ImageDraw.Draw(img)

    if people_count <= 3:
        xs = [70 + int((180 / max(1, people_count)) * (i + 0.5)) for i in range(people_count)]
        for x in xs:
            _draw_person_bust(draw, x, 175, scale=1.05)
    elif people_count == 4:
        for cx, cy in [(105, 138), (195, 138), (105, 238), (195, 238)]:
            _draw_person_bust(draw, cx, cy, scale=0.95)
    elif people_count == 5:
        for cx, cy in [(82, 138), (150, 138), (218, 138), (116, 238), (184, 238)]:
            _draw_person_bust(draw, cx, cy, scale=0.90)
    else:
        top_n = (people_count + 1) // 2
        bot_n = people_count - top_n
        for i in range(top_n):
            _draw_person_bust(draw, 76 + i * 68, 138, scale=0.82)
        for i in range(bot_n):
            _draw_person_bust(draw, 76 + i * 68, 238, scale=0.82)

    draw.line([(266, 70), (266, 315)], fill=215, width=2)
    _draw_analog_clock(draw, 378, 194, 92, hour, minute, show_numbers=True)
    return img.convert("RGB")


def strip_time_words_for_inset(prompt: str) -> str:
    """Removes clock/time/calendar words so FLUX never draws a second clock behind our inset."""
    cleaned = re.sub(
        r"\b(?:at\s+)?\d{1,2}\s*(?::\d{2}|o'?clock|\s*(?:am|pm))\b",
        "",
        prompt,
        flags=re.I,
    )
    cleaned = re.sub(
        r"\b(?:wall\s+clock|analog\s+clock|round\s+clock|clock|watch|calendar|showing\s+\d+[:\d]*)\b",
        "",
        cleaned,
        flags=re.I,
    )
    return re.sub(r"\s+", " ", cleaned).strip(" ,.")


def sanitize_flux_prompt(prompt: str) -> str:
    """
    Removes negative/meta words that FLUX.1-Schnell (no negative prompt support)
    would otherwise hallucinate into trains, signs, kanji banners, or posters.
    """
    s = re.sub(
        r"\b(?:no|without|zero)\s+(?:text|kanji|writing|letters|numbers|signs?|posters?|banners?|labels?|clocks?|calendars?|people|backgrounds?|speech\s+bubbles?)\b",
        "",
        prompt,
        flags=re.I,
    )
    s = re.sub(r"\b(?:JLPT|Japanese|signboard|marquee|billboard|poster|banner)\b", "", s, flags=re.I)
    s = re.sub(r"\s*,\s*,+", ", ", s)
    return re.sub(r"\s+", " ", s).strip(" ,.")


def extract_embedded_time(text: str) -> Optional[Tuple[int, int]]:
    m_dig = re.search(r"(\d{1,2})\s*[:：]\s*(\d{2})", text)
    if m_dig:
        return int(m_dig.group(1)), int(m_dig.group(2))
    m_ja = re.search(
        r"(十二|十一|十|九|八|七|六|五|四|三|二|一|\d{1,2})\s*(?:時|じ)\s*(半|はん|(?:四十五|三十|十五|二十|四十|五十|十|五|\d{1,2})\s*(?:分|ふん|ぷん))?",
        text,
    )
    if not m_ja:
        return None
    h_raw = m_ja.group(1)
    h = int(h_raw) if h_raw.isdigit() else KANJI_NUMS.get(h_raw, 12)
    min_raw = (m_ja.group(2) or "").strip()
    mins = 0
    if min_raw in ("半", "はん"):
        mins = 30
    elif "四十五" in min_raw:
        mins = 45
    elif "三十" in min_raw:
        mins = 30
    elif "十五" in min_raw:
        mins = 15
    elif "二十" in min_raw:
        mins = 20
    elif "四十" in min_raw:
        mins = 40
    elif "五十" in min_raw:
        mins = 50
    elif "十" in min_raw:
        mins = 10
    elif "五" in min_raw:
        mins = 5
    elif re.search(r"\d+", min_raw):
        mins = int(re.search(r"\d+", min_raw).group(0))
    return h, mins


def extract_embedded_day(text: str) -> Optional[str]:
    for pattern, kanji in DAY_MAP:
        if pattern in text:
            return kanji
    return None


def stamp_time_day_inset(panel: Image.Image, opt_text: str) -> Image.Image:
    """Stamps a crisp monochrome textbook clock and/or day tag in the top-right corner."""
    t_val = extract_embedded_time(opt_text)
    d_val = extract_embedded_day(opt_text)
    if t_val is None and d_val is None:
        return panel

    out = panel.copy()
    draw = ImageDraw.Draw(out)
    w, _ = out.size
    cursor_x = w - 12

    if t_val is not None:
        hour, minute = t_val
        r = 44
        cx = cursor_x - r
        cy = 12 + r
        draw.ellipse([cx - r - 4, cy - r - 4, cx + r + 4, cy + r + 4], fill="#FFFFFF")
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill="#FFFFFF", outline="#111111", width=3)
        for tick in range(12):
            ang = math.radians(tick * 30 - 90)
            inner = r - (9 if tick % 3 == 0 else 5)
            draw.line(
                [
                    cx + int(inner * math.cos(ang)),
                    cy + int(inner * math.sin(ang)),
                    cx + int((r - 2) * math.cos(ang)),
                    cy + int((r - 2) * math.sin(ang)),
                ],
                fill="#111111",
                width=2 if tick % 3 == 0 else 1,
            )
        h_ang = math.radians(((hour % 12) + minute / 60.0) * 30 - 90)
        m_ang = math.radians(minute * 6 - 90)
        draw.line([cx, cy, cx + int(r * 0.50 * math.cos(h_ang)), cy + int(r * 0.50 * math.sin(h_ang))], fill="#111111", width=5)
        draw.line([cx, cy, cx + int(r * 0.76 * math.cos(m_ang)), cy + int(r * 0.76 * math.sin(m_ang))], fill="#111111", width=3)
        draw.ellipse([cx - 4, cy - 4, cx + 4, cy + 4], fill="#111111")
        cursor_x = cx - r - 10

    if d_val is not None:
        bw, bh = 58, 66
        x0 = cursor_x - bw
        y0 = 14
        draw.rectangle([x0 - 3, y0 - 3, x0 + bw + 3, y0 + bh + 3], fill="#FFFFFF")
        draw.rectangle([x0, y0, x0 + bw, y0 + bh], fill="#FFFFFF", outline="#111111", width=3)
        draw.rectangle([x0, y0, x0 + bw, y0 + 16], fill="#D4D4D4", outline="#111111", width=3)
        f_day = load_font(34, jp=True)
        bb = draw.textbbox((0, 0), d_val, font=f_day)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        draw.text((x0 + (bw - tw) // 2 - bb[0], y0 + 18 + (bh - 20 - th) // 2 - bb[1]), d_val, fill="#111111", font=f_day)

    return out


def parse_json_from_llm(raw_text: Any) -> Optional[Dict[str, Any]]:
    if isinstance(raw_text, dict):
        return raw_text
    if not isinstance(raw_text, str):
        return None
    text = raw_text.strip()
    text = re.sub(r"^```(?:json)?\s*", "", text)
    text = re.sub(r"\s*```$", "", text)
    m = re.search(r"\{[\s\S]*\}", text)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except json.JSONDecodeError:
        return None


def cf_headers() -> Dict[str, str]:
    return {
        "Authorization": f"Bearer {CF_API_TOKEN}",
        "Content-Type": "application/json",
    }


def plan_visual_brief_with_researcher_llm(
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
    Uses Cloudflare Workers AI Llama 3.3 70B (with Gemma 3 12B fallback) acting as
    a Senior JLPT 作題担当研究員 (Item-Writing Researcher). Translates every Japanese
    option literally before authoring self-contained, unambiguous textbook diagram prompts.
    """
    if layout == "four_panel":
        sys_prompt = (
            "You are a Senior JLPT Item-Writing Researcher (作題担当研究員). "
            "First translate the 4 Japanese options literally into English, then author 4 ultra-clean, "
            "self-contained English illustration prompts for a 4-panel monochrome textbook diagram.\n"
            "STRICT RULES:\n"
            '1. Output ONLY valid JSON: {"translations": ["eng 1", "eng 2", "eng 3", "eng 4"], "panels": ["scene 1", "scene 2", "scene 3", "scene 4"]}.\n'
            "2. Every translation MUST be 100% faithful to the Japanese (えんぴつ=wooden pencil, けしゴム=rectangular eraser, さとう=sugar jar with spoon, ぎゅうにゅう=milk carton, たまご=eggs, パン=loaf of bread, さかな=grilled whole fish on a plate, にく=steak on a plate, カレー=plate of curry rice).\n"
            "3. STILL-LIFE OBJECT/FOOD/GROCERY/STATIONERY RULE: Whenever options are physical items, school supplies, groceries, clothes, or foods (e.g., Q1 pen+dictionary, Q4 eggs+bread, Q8 fish/bread/meat), describe ONLY a centered close-up of those large unmistakable items resting side by side on a simple bare wooden table against an empty white backdrop. Do NOT put any people, supermarkets, cashiers, trains, or background rooms in those panels!\n"
            "4. ACTION/REASON RULE: Whenever options are verbs, events, or reasons (e.g., overslept, got lost, train stopped, bus delayed, washing dishes, sweeping), depict ONE clear subject performing that exact moment against an empty white backdrop. NEVER put a bedroom or walking scene inside a train!\n"
            "5. POSITIVE VISUAL WORDS ONLY: Write 10-20 concrete English words per panel. NEVER write the words 'JLPT', 'Japanese', 'text', 'kanji', 'sign', 'poster', 'banner', 'label', or negative phrases like 'no text' inside the panel strings—just describe the clean objects or actions directly."
        )
        user_prompt = (
            f"Level: {level} | Exam: {exam_code} | Q{q_no}\n"
            f"Question: {prompt_text}\n"
            f"Dialogue Context: {transcript_ja[:650]}\n"
            f"Option 1: {options[0] if len(options) > 0 else ''}\n"
            f"Option 2: {options[1] if len(options) > 1 else ''}\n"
            f"Option 3: {options[2] if len(options) > 2 else ''}\n"
            f"Option 4: {options[3] if len(options) > 3 else ''}\n"
            "Return ONLY the JSON object."
        )
    else:
        sys_prompt = (
            "You are a Senior JLPT Item-Writing Researcher (作題担当研究員). "
            "Design ONE clear, minimalist textbook line-art scene for a JLPT Mondai 3 (Verbal Expressions / 発話表現) listening question.\n"
            "STRICT RULES:\n"
            "1. Output ONLY valid JSON: "
            '{"situation_en": "...", "scene_prompt": "...", "speaker_side": "left"|"right", "speaker_posture": "standing"|"seated"}.\n'
            "2. Depict the EXACT moment the speaker is about to speak (e.g., bowing goodbye at a home doorway, leaving an office while a colleague sits at a desk, raising a hand in class, asking a shop clerk).\n"
            "3. Place the active speaker clearly on either the LEFT or RIGHT side and match speaker_side + speaker_posture accurately.\n"
            "4. Include only 2 generic simplified Japanese figures (full heads and upper bodies visible) and bare minimal context props.\n"
            "5. NEVER mention arrows, speech bubbles, text, labels, whiteboards (unless classroom), or borders in scene_prompt."
        )
        user_prompt = (
            f"Level: {level} | Exam: {exam_code} | Q{q_no}\n"
            f"Situation: {prompt_text}\n"
            f"Dialogue Context: {transcript_ja[:650]}\n"
            f"Spoken Choices (context only, do NOT draw text): {', '.join(options)}\n"
            "Return ONLY the JSON object."
        )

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
            if resp.status_code == 429:
                raise CloudflareQuotaError(f"Cloudflare 429 rate/quota limit on LLM ({model_id}): {resp.text[:200]}")
            if resp.status_code >= 500:
                time.sleep(2.0 * (attempt + 1))
                continue
            if resp.status_code >= 400:
                break
            body = resp.json()
            raw = body.get("result", {}).get("response", "")
            parsed = parse_json_from_llm(raw)
            if layout == "four_panel" and parsed and isinstance(parsed.get("panels"), list) and len(parsed["panels"]) >= 4:
                return {
                    "model": model_id,
                    "translations": [str(t).strip() for t in (parsed.get("translations") or [])[:4]],
                    "panels": [str(p).strip() for p in parsed["panels"][:4]],
                }
            if layout == "single_speaker_arrow" and parsed and parsed.get("scene_prompt"):
                side = str(parsed.get("speaker_side", "left")).lower()
                posture = str(parsed.get("speaker_posture", "standing")).lower()
                return {
                    "model": model_id,
                    "situation_en": str(parsed.get("situation_en", "")).strip(),
                    "scene_prompt": str(parsed["scene_prompt"]).strip(),
                    "speaker_side": "right" if "right" in side else "left",
                    "speaker_posture": "seated" if "seat" in posture else "standing",
                }
            time.sleep(1.0)

    if layout == "four_panel":
        return {
            "model": "fallback",
            "translations": options[:4],
            "panels": [f"simple everyday object or action representing choice {i+1}" for i in range(4)],
        }
    return {
        "model": "fallback",
        "situation_en": prompt_text,
        "scene_prompt": "two generic Japanese people facing each other in a simple everyday setting, person on left gesturing politely",
        "speaker_side": "left",
        "speaker_posture": "standing",
    }


def is_valid_monochrome_render(img: Image.Image) -> bool:
    gray = img.convert("L")
    w, h = gray.size
    hist = gray.histogram()
    total = max(1, w * h)
    dark_ratio = sum(hist[:50]) / total
    bright_ratio = sum(hist[200:]) / total
    if dark_ratio >= 0.35 or bright_ratio <= 0.45:
        return False
    # Reject top-cropped heads (heavy ink right along top edge)
    top_strip = gray.crop((0, 0, w, max(1, int(h * 0.06))))
    th = top_strip.histogram()
    if sum(th[:120]) / max(1, sum(th)) > 0.18:
        return False
    return True


def clean_to_jlpt_monochrome(img: Image.Image, target_size: Tuple[int, int]) -> Image.Image:
    fitted = ImageOps.fit(img.convert("RGB"), target_size, method=Image.Resampling.LANCZOS)
    gray = ImageOps.grayscale(fitted)
    gray = ImageOps.autocontrast(gray, cutoff=(0, 3))
    gray = ImageEnhance.Contrast(gray).enhance(1.18)
    lut = [255 if v >= 230 else v for v in range(256)]
    return gray.point(lut).convert("RGB")


def generate_cf_image(
    client: httpx.Client, prompt: str, seed: int, width: int, height: int
) -> Image.Image:
    clean_scene = sanitize_flux_prompt(str(prompt))[:240]
    full_prompt = f"{clean_scene}. {STYLE_PREFIX}"
    fallback_img: Optional[Image.Image] = None

    for model_name in (CF_IMG_PRIMARY, CF_IMG_FALLBACK):
        url = f"https://api.cloudflare.com/client/v4/accounts/{CF_ACCOUNT_ID}/ai/run/{model_name}"
        if "flux" in model_name:
            payload: Dict[str, Any] = {"prompt": full_prompt, "steps": 6}
        else:
            payload = {
                "prompt": full_prompt,
                "negative_prompt": SDXL_NEGATIVE_PROMPT,
                "width": width,
                "height": height,
                "num_steps": 4,
            }

        for attempt in range(3):
            resp = client.post(url, headers=cf_headers(), json=payload, timeout=90.0)
            if resp.status_code == 429:
                if attempt == 0:
                    print("  [RATE LIMIT] 429 burst — waiting 8s before checking quota...")
                    time.sleep(8.0)
                    continue
                raise CloudflareQuotaError(f"Cloudflare 429 daily Neuron/rate limit: {resp.text[:200]}")
            if resp.status_code == 402 or ("limit" in resp.text.lower() and resp.status_code >= 400):
                raise CloudflareQuotaError(f"Cloudflare quota limit ({resp.status_code}): {resp.text[:200]}")
            if resp.status_code >= 500:
                time.sleep(2.5 * (attempt + 1))
                continue
            if resp.status_code >= 400:
                if "8007" in resp.text or "NSFW" in resp.text:
                    payload["prompt"] = (
                        f"Two polite fully clothed people standing in a simple empty room. {STYLE_PREFIX}"
                    )
                    continue
                break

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
                if is_valid_monochrome_render(img):
                    return img
                gray = img.convert("L")
                hist = gray.histogram()
                tot = max(1, gray.width * gray.height)
                if sum(hist[:50]) / tot < 0.35 and sum(hist[200:]) / tot > 0.35 and fallback_img is None:
                    fallback_img = img

    if fallback_img is not None:
        return fallback_img
    raise RuntimeError("Failed to generate a valid monochrome JLPT illustration from Cloudflare Workers AI.")


def compose_four_panel_sheet(panels: List[Image.Image]) -> Image.Image:
    """
    Composes 4 monochrome panels into an authentic 1040x780 JLPT 2x2 grid
    with clean thin black panel borders and crisp top-left 1, 2, 3, 4 number boxes.
    """
    pw, ph = 490, 360
    pad = 20
    gap = 20
    canvas_w = pad * 2 + pw * 2 + gap
    canvas_h = pad * 2 + ph * 2 + gap

    sheet = Image.new("RGB", (canvas_w, canvas_h), "#FFFFFF")
    draw = ImageDraw.Draw(sheet)
    f_num = load_font(36)

    for idx in range(4):
        col = idx % 2
        row = idx // 2
        x0 = pad + col * (pw + gap)
        y0 = pad + row * (ph + gap)
        x1 = x0 + pw
        y1 = y0 + ph

        panel_img = clean_to_jlpt_monochrome(panels[idx], (pw - 6, ph - 6))
        sheet.paste(panel_img, (x0 + 3, y0 + 3))

        # Uniform black panel border
        draw.rectangle([x0, y0, x1, y1], outline="#111111", width=3)

        # Official JLPT top-left white square badge with large bold numeral (1..4)
        box_sz = 56
        draw.rectangle([x0, y0, x0 + box_sz, y0 + box_sz], fill="#FFFFFF", outline="#111111", width=3)
        draw_crisp_panel_digit(draw, x0, y0, box_sz, idx + 1)

    return sheet


def draw_bold_jlpt_arrow(
    draw: ImageDraw.ImageDraw,
    start: Tuple[int, int],
    tip: Tuple[int, int],
    shaft_width: int = 34,
    head_len: int = 58,
    head_half_w: int = 44,
) -> None:
    dx = tip[0] - start[0]
    dy = tip[1] - start[1]
    length = math.hypot(dx, dy)
    if length < 10:
        return
    ux, uy = dx / length, dy / length
    px, py = -uy, ux

    base_x = tip[0] - ux * head_len
    base_y = tip[1] - uy * head_len
    hw = shaft_width / 2.0

    poly = [
        (start[0] + px * hw, start[1] + py * hw),
        (base_x + px * hw, base_y + py * hw),
        (base_x + px * head_half_w, base_y + py * head_half_w),
        (tip[0], tip[1]),
        (base_x - px * head_half_w, base_y - py * head_half_w),
        (base_x - px * hw, base_y - py * hw),
        (start[0] - px * hw, start[1] - py * hw),
    ]

    # Subtle white outer halo so the black arrow stands out cleanly over background lines
    for ox, oy in [(-4, 0), (4, 0), (0, -4), (0, 4), (-3, -3), (3, 3), (-3, 3), (3, -3)]:
        shifted = [(x + ox, y + oy) for x, y in poly]
        draw.polygon(shifted, fill="#FFFFFF")
    draw.polygon(poly, fill="#111111")


def compose_single_speaker_sheet(
    scene_img: Image.Image, speaker_side: str, speaker_posture: str
) -> Image.Image:
    """
    Composes an official 960x640 Mondai 3 (Verbal Expressions) scene with a crisp
    black outer frame and a bold solid-black JLPT arrow pointing at the active speaker.
    """
    canvas_w, canvas_h = 960, 640
    pad = 24
    inner_w = canvas_w - pad * 2 - 6
    inner_h = canvas_h - pad * 2 - 6

    sheet = Image.new("RGB", (canvas_w, canvas_h), "#FFFFFF")
    cleaned = clean_to_jlpt_monochrome(scene_img, (inner_w, inner_h))
    sheet.paste(cleaned, (pad + 3, pad + 3))

    draw = ImageDraw.Draw(sheet)
    draw.rectangle([pad, pad, canvas_w - pad, canvas_h - pad], outline="#111111", width=3)

    tip_y = 250 if speaker_posture == "seated" else 185
    if speaker_side == "right":
        start = (canvas_w - 110, 95)
        tip = (canvas_w - 250, tip_y)
    else:
        start = (110, 95)
        tip = (250, tip_y)

    draw_bold_jlpt_arrow(draw, start, tip)
    return sheet


def parse_set_filter(raw: Optional[str]) -> Optional[Set[int]]:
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
        tnum = int(ex["test_number"])
        if set_filter is not None and tnum not in set_filter:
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

        exam_questions: List[Dict[str, Any]] = []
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
                if any(tag in a_url for tag in ("_v7.mp3", "_v8.mp3", "_studio", "listening_q")):
                    has_curated_audio = True
                row["_mondai_number"] = int(mg["mondai_number"])
                row["_question_type"] = mg.get("question_type") or ""
                row["_instruction_ja"] = mg.get("instruction_ja") or ""
                exam_questions.append(row)

        if not exam_questions:
            continue
        is_curated_set = has_curated_audio or len(exam_questions) >= 24
        if not include_placeholders and not is_curated_set and set_filter is None:
            continue

        targets.append(
            {
                "exam": ex,
                "has_curated_audio": is_curated_set,
                "questions": exam_questions,
            }
        )
    return targets


def run_audit(sb: Client, level_filter: str) -> None:
    targets = fetch_live_listening_targets(sb, level_filter, None, include_placeholders=True)
    print("\n=== LIVE SUPABASE LISTENING IMAGE AUDIT ===")
    for item in targets:
        ex = item["exam"]
        qs = item["questions"]
        visual_needed = 0
        audio_only = 0
        v11_synced = 0
        legacy_img = 0
        for q in qs:
            opts = extract_option_texts(q.get("options"))
            layout = classify_mondai_layout(
                q["_mondai_number"], q["_question_type"], q["_instruction_ja"], len(opts)
            )
            cur = q.get("image_url") or ""
            if layout == "none":
                audio_only += 1
            else:
                visual_needed += 1
                if "_v11_" in cur:
                    v11_synced += 1
                elif cur:
                    legacy_img += 1
        tag = "CURATED" if item["has_curated_audio"] else "PLACEHOLDER"
        print(
            f"  {ex['exam_code']:<16} [{tag:<11}] | Total:{len(qs):2d} | "
            f"Visual:{visual_needed:2d} (v11:{v11_synced:2d}, legacy:{legacy_img:2d}) | Audio-only:{audio_only:2d}"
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


def main() -> None:
    parser = argparse.ArgumentParser(description="Regenerate JLPT Listening visuals (v11) directly from Supabase.")
    parser.add_argument("--level", default="ALL", help="Target level: N5, N4, N3, N2, N1, or ALL")
    parser.add_argument("--sets", default=None, help="Set numbers, e.g. '1-2', '1-20', or '1,3,5'")
    parser.add_argument("--questions", default=None, help="Listening question sequence numbers, e.g. '1,2,3,4,13,14'")
    parser.add_argument("--audit", action="store_true", help="Inspect live Supabase listening image status only")
    parser.add_argument("--dry-run", action="store_true", help="Plan visual briefs via Researcher LLM without generating/uploading images")
    parser.add_argument("--force", action="store_true", help="Regenerate even if already synced as v11")
    parser.add_argument("--restamp-numbers", action="store_true", help="Re-stamp bold 1-4 badges onto cached 4-panel PNGs and re-upload (0 AI Neurons)")
    parser.add_argument("--include-placeholders", action="store_true", help="Include legacy placeholder exams without curated audio")
    parser.add_argument("--limit", type=int, default=0, help="Stop after processing N visual questions (useful for testing)")
    args = parser.parse_args()

    if not SUPABASE_URL or not SUPABASE_KEY:
        sys.exit("ERROR: Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local")

    sb = create_client(SUPABASE_URL, SUPABASE_KEY)

    if args.audit:
        run_audit(sb, args.level)
        return

    if not CF_ACCOUNT_ID or not CF_API_TOKEN:
        sys.exit("ERROR: Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN in .env.local")

    set_filter = parse_set_filter(args.sets)
    q_filter = parse_set_filter(args.questions)
    targets = fetch_live_listening_targets(sb, args.level, set_filter, args.include_placeholders)
    if not targets:
        print("No matching listening exams found in Supabase.")
        return

    checkpoint = load_checkpoint()
    processed_visuals = 0
    cleared_audio_only = 0

    with httpx.Client() as http_client:
        try:
            for item in targets:
                ex = item["exam"]
                code = ex["exam_code"]
                lvl = ex["level"].lower()
                tnum = int(ex["test_number"])
                folder = f"jlpt/{lvl}/mock{tnum:02d}"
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
                    storage_path = f"{folder}/listening_q{seq_idx}_v11_{h8}.png"
                    local_png = CACHE_ROOT / storage_path

                    if args.restamp_numbers and layout == "four_panel" and local_png.exists():
                        img_cached = Image.open(local_png).convert("RGB")
                        d_fix = ImageDraw.Draw(img_cached)
                        for idx_b in range(4):
                            bx = 20 + (idx_b % 2) * 510
                            by = 20 + (idx_b // 2) * 380
                            d_fix.rectangle([bx, by, bx + 56, by + 56], fill="#FFFFFF", outline="#111111", width=3)
                            draw_crisp_panel_digit(d_fix, bx, by, 56, idx_b + 1)
                        img_cached.save(local_png, format="PNG", optimize=True)
                        upload_png(sb, local_png.read_bytes(), storage_path)
                        update_question_image_url(sb, q_id, storage_path)
                        print(f"  [RESTAMPED 1-4] {code} Q{seq_idx:02d} -> {storage_path}")
                        processed_visuals += 1
                        continue

                    if not args.force and not args.dry_run:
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
                    handled_programmatically = False

                    if layout == "four_panel" and len(opt_texts) == 4:
                        clocks = [parse_pure_clock_time(o) for o in opt_texts]
                        time_people = [parse_pure_time_people(o) for o in opt_texts]
                        pure_people = [parse_pure_people(o) for o in opt_texts]
                        days = [parse_pure_day(o) for o in opt_texts]
                        if all(tp is not None for tp in time_people):
                            handled_programmatically = True
                            print(f"  [TIME+PEOPLE-EXACT] {code} Q{seq_idx:02d}: {opt_texts} -> programmatic Pillow")
                            if not args.dry_run:
                                panels = [
                                    draw_programmatic_time_people_panel(tp[0], tp[1], tp[2])
                                    for tp in time_people
                                    if tp
                                ]
                                sheet_img = compose_four_panel_sheet(panels)
                        elif all(pp is not None for pp in pure_people):
                            handled_programmatically = True
                            print(f"  [PEOPLE-EXACT] {code} Q{seq_idx:02d}: {opt_texts} -> programmatic Pillow")
                            if not args.dry_run:
                                panels = [draw_programmatic_people_panel(pp) for pp in pure_people if pp is not None]
                                sheet_img = compose_four_panel_sheet(panels)
                        elif all(c is not None for c in clocks):
                            handled_programmatically = True
                            print(f"  [CLOCK-EXACT] {code} Q{seq_idx:02d}: {opt_texts} -> programmatic Pillow clocks")
                            if not args.dry_run:
                                panels = [draw_programmatic_clock_panel(c[0], c[1]) for c in clocks if c]
                                sheet_img = compose_four_panel_sheet(panels)
                        elif all(d is not None for d in days):
                            handled_programmatically = True
                            has_time = any(d[2] is not None for d in days if d)
                            tag = "CALENDAR+CLOCK-EXACT" if has_time else "CALENDAR-EXACT"
                            print(f"  [{tag}] {code} Q{seq_idx:02d}: {opt_texts} -> programmatic Pillow")
                            if not args.dry_run:
                                panels = [
                                    draw_programmatic_day_clock_panel(d[0], d[1], d[2][0], d[2][1])
                                    if d[2] is not None
                                    else draw_programmatic_calendar_panel(d[0], d[1])
                                    for d in days
                                    if d
                                ]
                                sheet_img = compose_four_panel_sheet(panels)

                    if not handled_programmatically:
                        brief = plan_visual_brief_with_researcher_llm(
                            http_client, ex["level"], code, seq_idx, layout, prompt_text, transcript_ja, opt_texts
                        )
                        if args.dry_run:
                            print(f"  [DRY-RUN {layout}] {code} Q{seq_idx:02d} ({brief.get('model')}) | {prompt_text}")
                            print(f"    Options: {opt_texts}")
                            if layout == "four_panel":
                                print(f"    Trans  : {brief.get('translations')}")
                                for i, pd in enumerate(brief["panels"], 1):
                                    print(f"      P{i}: {pd}")
                            else:
                                print(f"    Sit_EN : {brief.get('situation_en')}")
                                print(f"    Scene  : {brief.get('scene_prompt')}")
                                print(f"    Arrow  : side={brief.get('speaker_side')}, posture={brief.get('speaker_posture')}")
                        else:
                            base_seed = int(h8, 16) % 2_000_000_000
                            if layout == "four_panel":
                                print(f"    [BRIEF] {brief.get('panels')}")
                                panels = []
                                for idx_p, p_desc in enumerate(brief["panels"]):
                                    opt_txt = opt_texts[idx_p] if idx_p < len(opt_texts) else ""
                                    has_inset = (
                                        extract_embedded_time(opt_txt) is not None
                                        or extract_embedded_day(opt_txt) is not None
                                    )
                                    prompt_for_flux = (
                                        strip_time_words_for_inset(p_desc) if has_inset else p_desc
                                    )
                                    raw_panel = generate_cf_image(http_client, prompt_for_flux, base_seed, 512, 384)
                                    norm_panel = clean_to_jlpt_monochrome(raw_panel, (484, 354))
                                    panels.append(stamp_time_day_inset(norm_panel, opt_txt) if has_inset else norm_panel)
                                    time.sleep(0.5)
                                sheet_img = compose_four_panel_sheet(panels)
                            else:
                                side = brief["speaker_side"]
                                other = "right" if side == "left" else "left"
                                pos_lock = (
                                    f"The active speaker is positioned clearly on the {side.upper()} side of the frame, "
                                    f"and the other person is on the {other.upper()} side."
                                )
                                scene = generate_cf_image(
                                    http_client, f"{brief['scene_prompt']}. {pos_lock}", base_seed, 768, 512
                                )
                                sheet_img = compose_single_speaker_sheet(
                                    scene, side, brief["speaker_posture"]
                                )

                    if not args.dry_run and sheet_img is not None:
                        local_png.parent.mkdir(parents=True, exist_ok=True)
                        sheet_img.save(local_png, format="PNG", optimize=True)
                        upload_png(sb, local_png.read_bytes(), storage_path)
                        update_question_image_url(sb, q_id, storage_path)
                        checkpoint[q_id] = storage_path
                        save_checkpoint(checkpoint)
                        print(f"  [SYNCED {layout}] {code} Q{seq_idx:02d} -> {storage_path}")

                    processed_visuals += 1
                    if args.limit > 0 and processed_visuals >= args.limit:
                        print(f"\nReached --limit {args.limit}. Stopping cleanly.")
                        return

        except CloudflareQuotaError as exc:
            save_checkpoint(checkpoint)
            print(f"\n[PAUSED - QUOTA] {exc}")
            print("Progress saved to data/listening_img_v11_checkpoint.json. Re-run the exact same command tomorrow to resume automatically.")
            return

    print(
        f"\nDONE: Processed {processed_visuals} visual sheet(s) | Cleared {cleared_audio_only} audio-only Mondai 4 row(s)."
    )


if __name__ == "__main__":
    main()
