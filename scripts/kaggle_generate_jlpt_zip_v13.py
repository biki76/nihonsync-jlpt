#!/usr/bin/env python3
"""
scripts/kaggle_generate_jlpt_zip_v13.py (Engine v13.1 — Strict JLPT Pedagogical Spec)
100% Free, Open-Source Clean-Slate JLPT Listening Diagram Generator for Kaggle T4 x2.

Fixes from v13 preview audit:
  1. Style-First Short Prompting (<50 CLIP tokens): prevents 77-token truncation so
     minimalist outlines and blank white backgrounds are never overridden.
  2. Strict 5-10 Word Grounded Briefs + Negative-Phrase & Clutter Sanitizer:
     eliminates multi-sentence stories, random rooms/windows, and "no umbrella" leaks.
  3. Expanded Deterministic Vector Engines: adds WEATHER/DAY+WEATHER, PRICE, and FLOOR
     alongside CLOCK, DAY, DAY+CLOCK, DATE, PEOPLE, and TIME+PEOPLE (0 AI errors).
  4. Pure Outline Ink Normalization + ColoringBookRedmond-V2 (scale=1.05):
     eliminates cross-hatching, internal grey noise, and 3D depth shading.
  5. Targeted --preview-check Mode: renders 10 representative N4+N5 sheets (including
     Mondai 3 arrows) with Japanese prompt/options metadata for fast visual sign-off.
"""

import argparse
import gc
import json
import math
import multiprocessing as mp
from pathlib import Path
import re
from typing import Any, Dict, List, Optional, Tuple
import zipfile

from PIL import Image, ImageDraw, ImageEnhance, ImageFont, ImageOps, ImageStat
import torch

LORA_REPO = "artificialguybr/ColoringBookRedmond-V2"
LORA_WEIGHT = "ColoringBookRedmond-ColoringBook-ColoringBookAF.safetensors"

# Style tokens FIRST so CLIP never truncates minimalist line-art & blank-background rules
JLPT_STYLE_PREFIX = (
    "ColoringBookAF, simple minimalist black ink outline drawing on pure blank white background, "
    "isolated subject centered, empty white background, flat 2D eye-level diagram, "
    "uniform thin black lines, generic neutral shapes, zero shading, "
)

JLPT_NEGATIVE_PROMPT = (
    "background, room, wall, walls, window, windows, blinds, curtains, ceiling, floor tiles, "
    "bookshelf, shelves, hallway, corridor, street scene, city, skyscrapers, buildings, trees, "
    "furniture clutter, decorative objects, complex interior, deep perspective, vanishing point, "
    "3d render, photorealistic, realistic depth, foreshortening, dramatic lighting, cast shadows, "
    "shading, greyscale gradient, cross-hatching, hatching, texture, stippling, screentone, "
    "dense lines, intricate detail, color, colorful, watercolor, painterly, anime, chibi, "
    "detailed face, text, letters, kanji, hiragana, katakana, numbers, signs, posters, banners, "
    "speech bubbles, comic panels, borders, frames, extra limbs, cropped head, watermark, logo, nsfw"
)

KANJI_DIGIT = {"〇": 0, "零": 0, "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}
DAY_MAP = [
    ("月よう", "月"), ("月曜", "月"), ("火よう", "火"), ("火曜", "火"),
    ("水よう", "水"), ("水曜", "水"), ("木よう", "木"), ("木曜", "木"),
    ("金よう", "金"), ("金曜", "金"), ("土よう", "土"), ("土曜", "土"),
    ("日よう", "日"), ("日曜", "日"),
]
WEATHER_MAP = [
    (r"(?:はれ|晴れ|いい天気|いい てんき|天気)", "sun"),
    (r"(?:くもり|曇り|くも)", "cloud"),
    (r"(?:あめ|雨)", "rain"),
    (r"(?:ゆき|雪)", "snow"),
]
PEOPLE_COUNT_PATTERNS = [
    (r"(?:ひとり|一人|1人)", 1), (r"(?:ふたり|二人|2人)", 2), (r"(?:さんにん|三人|3人)", 3),
    (r"(?:よにん|よんにん|四人|4人)", 4), (r"(?:ごにん|五人|5人)", 5), (r"(?:ろくにん|六人|6人)", 6),
    (r"(?:しちにん|ななにん|七人|7人)", 7), (r"(?:はちにん|八人|8人)", 8),
]
_FONT_CACHE: Dict[str, Optional[str]] = {}


def discover_font(jp: bool = False) -> Optional[str]:
    key = "jp" if jp else "latin"
    if key in _FONT_CACHE:
        return _FONT_CACHE[key]
    found: List[Path] = []
    for root in (Path("/usr/share/fonts"), Path("/usr/local/share/fonts")):
        if root.exists():
            for ext in ("*.ttf", "*.otf", "*.ttc"):
                found.extend(root.rglob(ext))
    prefs = ("notosanscjk", "notosansjp", "cjk", "gothic") if jp else ("dejavusans-bold", "liberation", "bold", "sans")
    for pref in prefs:
        for fpath in found:
            if pref in fpath.name.lower():
                _FONT_CACHE[key] = str(fpath)
                return str(fpath)
    _FONT_CACHE[key] = str(found[0]) if (found and not jp) else None
    return _FONT_CACHE[key]


def load_font(size: int, jp: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    fpath = discover_font(jp=jp)
    if fpath:
        try:
            return ImageFont.truetype(fpath, size=size)
        except OSError:
            pass
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def parse_ja_int(raw: str) -> Optional[int]:
    s = (raw or "").strip()
    if not s:
        return None
    if s.isdigit():
        return int(s)
    if s == "十":
        return 10
    if "十" in s:
        a, b = s.split("十", 1)
        tens = 1 if a == "" else KANJI_DIGIT.get(a)
        ones = 0 if b == "" else KANJI_DIGIT.get(b)
        return (tens * 10 + ones) if (tens is not None and ones is not None) else None
    return KANJI_DIGIT.get(s) if len(s) == 1 else None


def extract_time(text: str) -> Optional[Tuple[int, int]]:
    m_d = re.search(r"(\d{1,2})\s*[:：]\s*(\d{2})", text)
    if m_d:
        h, m = int(m_d.group(1)), int(m_d.group(2))
        if 0 <= h <= 24 and 0 <= m < 60:
            return h, m
    m_j = re.search(
        r"([一二三四五六七八九十]{1,3}|\d{1,2})\s*(?:時|じ)\s*"
        r"(半|はん|(?:[一二三四五六七八九十]{1,3}|\d{1,2})\s*(?:分|ふん|ぷん))?",
        text,
    )
    if not m_j:
        return None
    h = parse_ja_int(m_j.group(1))
    if h is None or not (0 <= h <= 24):
        return None
    mr = (m_j.group(2) or "").strip()
    if not mr:
        return h, 0
    if mr in ("半", "はん"):
        return h, 30
    mins = parse_ja_int(re.sub(r"(?:分|ふん|ぷん|\s)", "", mr))
    return h, (mins if (mins is not None and 0 <= mins < 60) else 0)


def extract_day(text: str) -> Optional[str]:
    for pat, k in DAY_MAP:
        if pat in text:
            return k
    return None


def extract_size(text: str) -> Optional[str]:
    m = re.search(r"(?:^|[\s・、の])(XS|XL|XXL|S|M|L)(?:$|[\s・、の]|サイズ)", text, flags=re.I)
    return m.group(1).upper() if m else None


def sanitize_panel_phrase(raw: str, max_words: int = 14) -> str:
    """
    Enforces ultra-short, single-clause, positive-only JLPT diagram phrases:
    strips second sentences, negative-token leaks ('no umbrella'), and room clutter.
    """
    s = re.sub(r"\s+", " ", str(raw or "")).strip()
    # Keep only the first sentence to prevent cluttered multi-object paragraphs
    first_sent = re.split(r"[.!?]\s+", s)[0].strip(" .,:;")
    # Strip negative clauses that trigger positive-token leaks in SDXL (e.g., 'with no umbrella')
    first_sent = re.sub(
        r"\b(?:with\s+)?(?:no|without|free\s+of|empty\s+of|not\s+having)\s+(?:any\s+)?[a-z0-9\-]+(?:\s+[a-z0-9\-]+)?",
        "",
        first_sent,
        flags=re.I,
    )
    # Strip room/architectural clutter triggers and text triggers
    clutter_re = (
        r"\b(?:in\s+the\s+background|on\s+the\s+wall\s+behind\s+\w+|behind\s+a\s+building|"
        r"scattered\s+around|looking\s+outside\s+a\s+window|window|windows|blinds|curtains|"
        r"bookshelf|wallpaper|skyscrapers?|JLPT|Japanese|kanji|hiragana|katakana|text|sign|poster|banner|bubble)\b"
    )
    first_sent = re.sub(clutter_re, " ", first_sent, flags=re.I)
    # Normalize awkward umbrella phrasing so SDXL doesn't draw giant patio umbrellas
    first_sent = re.sub(r"\bfolded\s+umbrella\b", "closed rolled compact umbrella lying flat", first_sent, flags=re.I)
    first_sent = re.sub(r"\s*,\s*,+", ", ", first_sent)
    words = [w for w in re.sub(r"\s+", " ", first_sent).strip(" ,.;:").split(" ") if w]
    if len(words) > max_words:
        words = words[:max_words]
    return " ".join(words) or "simple everyday object"


# ---------------------------------------------------------------------------
# Deterministic Minimalist Vector Diagram Drawers (Zero AI Clutter/Hallucination)
# ---------------------------------------------------------------------------

def _draw_clock(
    draw: ImageDraw.ImageDraw, cx: int, cy: int, r: int, hour: int, minute: int, nums: bool = True
) -> None:
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255, outline=18, width=4 if r >= 80 else 3)
    for tick in range(12):
        ang = math.radians(tick * 30 - 90)
        inn = r - (14 if tick % 3 == 0 else 8) if r >= 80 else r - (8 if tick % 3 == 0 else 4)
        draw.line(
            [
                cx + int(inn * math.cos(ang)), cy + int(inn * math.sin(ang)),
                cx + int((r - 3) * math.cos(ang)), cy + int((r - 3) * math.sin(ang)),
            ],
            fill=18,
            width=3 if tick % 3 == 0 else 2,
        )
    if nums and r >= 80:
        fn = load_font(max(16, int(r * 0.19)))
        for num, deg in [(12, -90), (3, 0), (6, 90), (9, 180)]:
            txt = str(num)
            bb = draw.textbbox((0, 0), txt, font=fn)
            nx = cx + int((r - 25) * math.cos(math.radians(deg))) - (bb[2] - bb[0]) // 2 - bb[0]
            ny = cy + int((r - 25) * math.sin(math.radians(deg))) - (bb[3] - bb[1]) // 2 - bb[1]
            draw.text((nx, ny), txt, fill=18, font=fn)
    hl, ml = r * (0.37 if nums and r >= 80 else 0.48), r * (0.55 if nums and r >= 80 else 0.74)
    ha, ma = math.radians(((hour % 12) + minute / 60.0) * 30 - 90), math.radians(minute * 6 - 90)
    draw.line([cx, cy, cx + int(hl * math.cos(ha)), cy + int(hl * math.sin(ha))], fill=18, width=7 if r >= 80 else 5)
    draw.line([cx, cy, cx + int(ml * math.cos(ma)), cy + int(ml * math.sin(ma))], fill=18, width=4 if r >= 80 else 3)
    hub = 6 if r >= 80 else 4
    draw.ellipse([cx - hub, cy - hub, cx + hub, cy + hub], fill=18)


def _draw_person_outline(draw: ImageDraw.ImageDraw, cx: int, cy: int, sc: float = 1.0) -> None:
    hr, sw, sh = int(18 * sc), int(28 * sc), int(36 * sc)
    draw.pieslice([cx - sw, cy + hr - 2, cx + sw, cy + hr + sh * 2], start=180, end=360, fill=255, outline=18, width=3)
    draw.line([(cx - sw, cy + hr + sh), (cx + sw, cy + hr + sh)], fill=18, width=3)
    draw.ellipse([cx - hr, cy - hr, cx + hr, cy + hr], fill=255, outline=18, width=3)
    draw.arc([cx - hr, cy - hr, cx + hr, cy + hr], start=195, end=345, fill=18, width=4)
    eo = max(4, int(5 * sc))
    draw.ellipse([cx - eo - 1, cy - 2, cx - eo + 2, cy + 1], fill=18)
    draw.ellipse([cx + eo - 2, cy - 2, cx + eo + 1, cy + 1], fill=18)
    draw.arc([cx - 5, cy + 2, cx + 5, cy + 9], start=15, end=165, fill=18, width=2)


def _draw_calendar(
    draw: ImageDraw.ImageDraw, x0: int, y0: int, cw: int, ch: int, hdr: str, body: str, jp: bool = True
) -> None:
    draw.rounded_rectangle([x0, y0 + 18, x0 + cw, y0 + ch], radius=12, fill=255, outline=18, width=4)
    hh = max(40, int(ch * 0.22))
    draw.rectangle([x0, y0 + 18, x0 + cw, y0 + 18 + hh], fill=244, outline=18, width=4)
    for rx in (x0 + int(cw * 0.2), x0 + cw - int(cw * 0.2) - 16):
        draw.rounded_rectangle([rx, y0, rx + 16, y0 + 30], radius=5, fill=255, outline=18, width=4)
    if hdr:
        fh = load_font(max(20, int(hh * 0.58)), jp=any(ord(c) > 127 for c in hdr))
        hb = draw.textbbox((0, 0), hdr, font=fh)
        draw.text(
            (x0 + (cw - (hb[2] - hb[0])) // 2 - hb[0], y0 + 18 + (hh - (hb[3] - hb[1])) // 2 - hb[1]),
            hdr,
            fill=18,
            font=fh,
        )
    fb = load_font(int(cw * (0.46 if len(body) <= 1 else 0.40)), jp=jp)
    bb = draw.textbbox((0, 0), body, font=fb)
    draw.text(
        (x0 + (cw - (bb[2] - bb[0])) // 2 - bb[0], y0 + 18 + hh + (ch - 18 - hh - (bb[3] - bb[1])) // 2 - bb[1]),
        body,
        fill=18,
        font=fb,
    )


def _draw_weather_icon(draw: ImageDraw.ImageDraw, cx: int, cy: int, kind: str, r: int = 58) -> None:
    """Draws pure minimalist black-ink JLPT weather icons (sun, cloud, rain, snow)."""
    if kind == "sun":
        sr = int(r * 0.58)
        draw.ellipse([cx - sr, cy - sr, cx + sr, cy + sr], fill=255, outline=18, width=4)
        for deg in range(0, 360, 45):
            ang = math.radians(deg)
            draw.line(
                [
                    cx + int((sr + 10) * math.cos(ang)), cy + int((sr + 10) * math.sin(ang)),
                    cx + int((r + 12) * math.cos(ang)), cy + int((r + 12) * math.sin(ang)),
                ],
                fill=18,
                width=4,
            )
        return
    # Cloud base for cloud / rain / snow
    top_y = cy - (18 if kind in ("rain", "snow") else 0)
    draw.ellipse([cx - 56, top_y - 26, cx - 2, top_y + 28], fill=255, outline=18, width=4)
    draw.ellipse([cx - 24, top_y - 46, cx + 38, top_y + 18], fill=255, outline=18, width=4)
    draw.ellipse([cx + 10, top_y - 24, cx + 62, top_y + 28], fill=255, outline=18, width=4)
    draw.rectangle([cx - 32, top_y - 12, cx + 36, top_y + 26], fill=255)
    draw.line([(cx - 34, top_y + 28), (cx + 38, top_y + 28)], fill=18, width=4)
    if kind == "rain":
        for dx in (-30, -10, 10, 30):
            draw.line([(cx + dx, top_y + 40), (cx + dx - 10, top_y + 68)], fill=18, width=4)
    elif kind == "snow":
        for dx in (-26, 0, 26):
            sy = top_y + 54
            draw.line([(cx + dx - 8, sy), (cx + dx + 8, sy)], fill=18, width=3)
            draw.line([(cx + dx, sy - 8), (cx + dx, sy + 8)], fill=18, width=3)


def _parse_weather_opt(text: str) -> Optional[Tuple[Optional[str], str, str]]:
    clean = re.sub(r"[\s\u3000、。・]", "", text.strip())
    dk = None
    rem = clean
    for pat, k in DAY_MAP:
        m = re.search(pat + r"(?:日|び)?", rem)
        if m:
            dk, rem = k, rem[: m.start()] + rem[m.end() :]
            break
    sub = "AM" if ("午前" in rem or "ごぜん" in rem) else ("PM" if ("午後" in rem or "ごご" in rem) else "")
    rem = rem.replace("午前", "").replace("ごぜん", "").replace("午後", "").replace("ごご", "")
    wkind = None
    for pat, k in WEATHER_MAP:
        m = re.search(pat, rem)
        if m:
            wkind, rem = k, rem[: m.start()] + rem[m.end() :]
            break
    if not wkind:
        return None
    rem = re.sub(r"[のにでのはが]", "", rem)
    return (dk, sub, wkind) if not rem else None


def _parse_time_people_opt(text: str) -> Optional[Tuple[int, int, int]]:
    clean = re.sub(r"[\s\u3000、。・]", "", text.strip())
    tv = extract_time(clean)
    if not tv:
        return None
    rem = re.sub(
        r"(?:午前|午後|ごぜん|ごご)?(?:\d{1,2}[:：]\d{2}|(?:[一二三四五六七八九十]{1,3}|\d{1,2})(?:時|じ)(?:半|はん|(?:[一二三四五六七八九十]{1,3}|\d{1,2})(?:分|ふん|ぷん))?)",
        "",
        clean,
        count=1,
    )
    people: Optional[int] = None
    for pat, cnt in PEOPLE_COUNT_PATTERNS:
        m = re.search(pat, rem)
        if m:
            people = cnt
            rem = rem[: m.start()] + rem[m.end() :]
            break
    if people is None or re.sub(r"[にでのからまで名様]", "", rem):
        return None
    return tv[0], tv[1], people


def try_programmatic_panels(opts: List[str]) -> Tuple[Optional[str], Optional[List[Image.Image]]]:
    if len(opts) != 4:
        return None, None

    # 1. Weather or Day + Weather
    w_list = [_parse_weather_opt(o) for o in opts]
    if all(w_list):
        panels: List[Image.Image] = []
        for dk, sub, wkind in w_list:  # type: ignore[misc]
            im = Image.new("L", (500, 370), 255)
            d = ImageDraw.Draw(im)
            if dk:
                _draw_calendar(d, 48, 92, 172, 204, sub, dk, jp=True)
                _draw_weather_icon(d, 355, 195, wkind, r=56)
            else:
                _draw_weather_icon(d, 250, 195, wkind, r=70)
            panels.append(im.convert("RGB"))
        return "PROG:WEATHER", panels

    # 2. Time + People
    tp_list = [_parse_time_people_opt(o) for o in opts]
    if all(tp_list):
        panels = []
        for h, m, cnt in tp_list:  # type: ignore[misc]
            im = Image.new("L", (500, 370), 255)
            d = ImageDraw.Draw(im)
            if cnt <= 3:
                for i in range(cnt):
                    _draw_person_outline(d, 70 + int((180 / max(1, cnt)) * (i + 0.5)), 175, 1.05)
            elif cnt == 4:
                for cx, cy in [(105, 138), (195, 138), (105, 238), (195, 238)]:
                    _draw_person_outline(d, cx, cy, 0.95)
            else:
                top_n = (cnt + 1) // 2
                for i in range(top_n):
                    _draw_person_outline(d, 76 + i * 68, 138, 0.85)
                for i in range(cnt - top_n):
                    _draw_person_outline(d, 76 + i * 68, 238, 0.85)
            d.line([(266, 70), (266, 315)], fill=210, width=2)
            _draw_clock(d, 378, 194, 92, h, m)
            panels.append(im.convert("RGB"))
        return "PROG:TIME+PEOPLE", panels

    # 3. Pure Clock Times
    clocks = []
    for o in opts:
        c = re.sub(r"[\s\u3000、。・]", "", o)
        tv = extract_time(c)
        rem = re.sub(r"^(?:午前|午後|ごぜん|ごご|朝|夜)", "", c)
        rem = re.sub(
            r"\d{1,2}[:：]\d{2}|(?:[一二三四五六七八九十]{1,3}|\d{1,2})(?:時|じ)(?:半|はん|(?:[一二三四五六七八九十]{1,3}|\d{1,2})(?:分|ふん|ぷん))?",
            "",
            rem,
            count=1,
        )
        clocks.append(tv if (tv and not re.sub(r"[にからまでごろ]", "", rem)) else None)
    if all(clocks):
        panels = []
        for h, m in clocks:  # type: ignore[misc]
            im = Image.new("L", (500, 370), 255)
            _draw_clock(ImageDraw.Draw(im), 250, 193, 128, h, m)
            panels.append(im.convert("RGB"))
        return "PROG:CLOCK", panels

    # 4. Pure People Counts
    ppl = []
    for o in opts:
        c = re.sub(r"[\s\u3000、。・]", "", o)
        found = None
        for pat, cnt in PEOPLE_COUNT_PATTERNS:
            m = re.search(pat, c)
            if m and not re.sub(r"(?:ぐらし|暮らし|かぞく|家族|名様|名|様|で|の|だけ)", "", c[: m.start()] + c[m.end() :]):
                found = cnt
                break
        ppl.append(found)
    if all(ppl):
        panels = []
        for cnt in ppl:  # type: ignore[misc]
            im = Image.new("L", (500, 370), 255)
            d = ImageDraw.Draw(im)
            presets = {
                1: [(250, 175, 1.5)],
                2: [(175, 175, 1.3), (325, 175, 1.3)],
                3: [(125, 175, 1.2), (250, 175, 1.2), (375, 175, 1.2)],
                4: [(175, 132, 1.1), (325, 132, 1.1), (175, 245, 1.1), (325, 245, 1.1)],
            }.get(cnt)
            if presets:
                for cx, cy, sc in presets:
                    _draw_person_outline(d, cx, cy, sc)
            else:
                top_n = (cnt + 1) // 2
                for i in range(top_n):
                    _draw_person_outline(d, int(105 + 290 * i / max(1, top_n - 1)), 132, 0.95)
                for i in range(cnt - top_n):
                    _draw_person_outline(d, int(135 + 230 * i / max(1, cnt - top_n - 1)), 245, 0.95)
            panels.append(im.convert("RGB"))
        return "PROG:PEOPLE", panels

    # 5. Pure Weekday or Weekday + Clock
    days = []
    for o in opts:
        c = re.sub(r"[\s\u3000、。・]", "", o)
        dk, rem = None, c
        for pat, k in DAY_MAP:
            m = re.search(pat + r"(?:日|び)?", rem)
            if m:
                dk, rem = k, rem[: m.start()] + rem[m.end() :]
                break
        if not dk:
            days.append(None)
            continue
        sub = "AM" if ("午前" in rem or "ごぜん" in rem) else ("PM" if ("午後" in rem or "ごご" in rem) else "")
        rem = rem.replace("午前", "").replace("ごぜん", "").replace("午後", "").replace("ごご", "")
        tv = extract_time(rem)
        if tv:
            rem = re.sub(
                r"\d{1,2}[:：]\d{2}|(?:[一二三四五六七八九十]{1,3}|\d{1,2})(?:時|じ)(?:半|はん|(?:[一二三四五六七八九十]{1,3}|\d{1,2})(?:分|ふん|ぷん))?",
                "",
                rem,
                count=1,
            )
        days.append((dk, sub, tv) if not re.sub(r"[のにからまで]", "", rem) else None)
    if all(days):
        panels = []
        for dk, sub, tv in days:  # type: ignore[misc]
            im = Image.new("L", (500, 370), 255)
            d = ImageDraw.Draw(im)
            if tv:
                _draw_calendar(d, 42, 92, 172, 204, sub, dk, jp=True)
                _draw_clock(d, 360, 200, 102, tv[0], tv[1])
            else:
                _draw_calendar(d, 140, 78, 220, 224, sub, dk, jp=True)
            panels.append(im.convert("RGB"))
        return "PROG:DAY", panels

    # 6. Pure Month/Day Dates
    dates = []
    for o in opts:
        m = re.fullmatch(
            r"([一二三四五六七八九十]{1,3}|\d{1,2})月([一二三四五六七八九十]{1,3}|\d{1,2})日[のに]?",
            re.sub(r"[\s\u3000、。・]", "", o),
        )
        dates.append((parse_ja_int(m.group(1)), parse_ja_int(m.group(2))) if m else None)
    if all(d and d[0] and d[1] for d in dates):
        panels = []
        for mo, dy in dates:  # type: ignore[misc]
            im = Image.new("L", (500, 370), 255)
            _draw_calendar(ImageDraw.Draw(im), 140, 78, 220, 224, f"{mo}月", str(dy), jp=False)
            panels.append(im.convert("RGB"))
        return "PROG:DATE", panels

    # 7. Pure Prices (e.g., 500円 / 1000円)
    prices = []
    for o in opts:
        m = re.fullmatch(r"([0-9,]+)円", re.sub(r"[\s\u3000]", "", o))
        prices.append(m.group(1) if m else None)
    if all(prices):
        panels = []
        for val in prices:  # type: ignore[misc]
            im = Image.new("L", (500, 370), 255)
            d = ImageDraw.Draw(im)
            d.rounded_rectangle([85, 115, 415, 255], radius=18, fill=255, outline=18, width=4)
            d.ellipse([105, 173, 129, 197], fill=255, outline=18, width=3)
            txt = f"¥{val}"
            f = load_font(54)
            bb = d.textbbox((0, 0), txt, font=f)
            d.text((265 - (bb[2] - bb[0]) // 2 - bb[0], 185 - (bb[3] - bb[1]) // 2 - bb[1]), txt, fill=18, font=f)
            panels.append(im.convert("RGB"))
        return "PROG:PRICE", panels

    return None, None


def normalize_jlpt_minimalist_lineart(img: Image.Image, target: Tuple[int, int]) -> Image.Image:
    """
    Produces pure monochrome JLPT line art: eliminates background grey haze and
    subtle internal hatching while preserving clean uniform black ink edges.
    """
    fitted = ImageOps.fit(img.convert("RGB"), target, method=Image.Resampling.LANCZOS)
    gray = ImageOps.grayscale(fitted)
    gray = ImageOps.autocontrast(gray, cutoff=(0, 3))
    gray = ImageEnhance.Contrast(gray).enhance(1.38)
    lut = [
        255 if v >= 192 else (16 if v <= 112 else min(252, int(205 + (v - 112) * 0.58)))
        for v in range(256)
    ]
    return gray.point(lut).convert("RGB")


def stamp_insets(panel: Image.Image, opt_text: str) -> Image.Image:
    tv, dv, sz = extract_time(opt_text), extract_day(opt_text), extract_size(opt_text)
    if not (tv or dv or sz):
        return panel
    out = panel.copy()
    d = ImageDraw.Draw(out)
    cx = out.width - 12
    if tv:
        r = 42
        d.ellipse([cx - 2 * r - 4, 8, cx + 4, 16 + 2 * r], fill="#FFFFFF")
        _draw_clock(d, cx - r, 12 + r, r, tv[0], tv[1], nums=False)
        cx -= 2 * r + 10
    if dv:
        x0, y0, bw, bh = cx - 54, 14, 54, 62
        d.rectangle([x0 - 3, y0 - 3, x0 + bw + 3, y0 + bh + 3], fill="#FFFFFF")
        d.rectangle([x0, y0, x0 + bw, y0 + bh], fill="#FFFFFF", outline="#121212", width=3)
        d.rectangle([x0, y0, x0 + bw, y0 + 14], fill="#EFEFEF", outline="#121212", width=3)
        fd = load_font(30, jp=True)
        bb = d.textbbox((0, 0), dv, font=fd)
        d.text(
            (x0 + (bw - (bb[2] - bb[0])) // 2 - bb[0], y0 + 16 + (bh - 18 - (bb[3] - bb[1])) // 2 - bb[1]),
            dv,
            fill="#121212",
            font=fd,
        )
        cx = x0 - 10
    if sz:
        x0, y0, bw, bh = cx - 56, 14, 56, 44
        d.rectangle([x0 - 3, y0 - 3, x0 + bw + 3, y0 + bh + 3], fill="#FFFFFF")
        d.rectangle([x0, y0, x0 + bw, y0 + bh], fill="#FFFFFF", outline="#121212", width=3)
        fs = load_font(24)
        bb = d.textbbox((0, 0), sz, font=fs)
        d.text(
            (x0 + (bw - (bb[2] - bb[0])) // 2 - bb[0], y0 + (bh - (bb[3] - bb[1])) // 2 - bb[1]),
            sz,
            fill="#121212",
            font=fs,
        )
    return out


def compose_four_panel(panels: List[Image.Image], normalize_ai: bool = True) -> Image.Image:
    pw, ph, pad, gap = 490, 360, 20, 20
    sheet = Image.new("RGB", (pad * 2 + pw * 2 + gap, pad * 2 + ph * 2 + gap), "#FFFFFF")
    d = ImageDraw.Draw(sheet)
    fn = load_font(34)
    for i in range(4):
        x0, y0 = pad + (i % 2) * (pw + gap), pad + (i // 2) * (ph + gap)
        p = (
            normalize_jlpt_minimalist_lineart(panels[i], (pw - 6, ph - 6))
            if normalize_ai
            else ImageOps.fit(panels[i].convert("RGB"), (pw - 6, ph - 6), method=Image.Resampling.LANCZOS)
        )
        sheet.paste(p, (x0 + 3, y0 + 3))
        d.rectangle([x0, y0, x0 + pw, y0 + ph], outline="#121212", width=3)
        d.rectangle([x0, y0, x0 + 56, y0 + 56], fill="#FFFFFF", outline="#121212", width=3)
        s = str(i + 1)
        bb = d.textbbox((0, 0), s, font=fn)
        d.text(
            (x0 + (56 - (bb[2] - bb[0])) // 2 - bb[0], y0 + (56 - (bb[3] - bb[1])) // 2 - bb[1]),
            s,
            fill="#121212",
            font=fn,
        )
    return sheet


def compose_single_arrow(scene: Image.Image, side: str, posture: str) -> Image.Image:
    cw, ch, pad = 960, 640, 24
    sheet = Image.new("RGB", (cw, ch), "#FFFFFF")
    sheet.paste(normalize_jlpt_minimalist_lineart(scene, (cw - pad * 2 - 6, ch - pad * 2 - 6)), (pad + 3, pad + 3))
    d = ImageDraw.Draw(sheet)
    d.rectangle([pad, pad, cw - pad, ch - pad], outline="#121212", width=3)
    tip_y = 250 if posture == "seated" else 185
    start, tip = ((cw - 110, 95), (cw - 255, tip_y)) if side == "right" else ((110, 95), (255, tip_y))
    dx, dy = tip[0] - start[0], tip[1] - start[1]
    ln = math.hypot(dx, dy)
    ux, uy = dx / ln, dy / ln
    px, py = -uy, ux
    bx, by = tip[0] - ux * 58, tip[1] - uy * 58
    poly = [
        (start[0] + px * 17, start[1] + py * 17), (bx + px * 17, by + py * 17),
        (bx + px * 44, by + py * 44), tip,
        (bx - px * 44, by - py * 44), (bx - px * 17, by - py * 17), (start[0] - px * 17, start[1] - py * 17),
    ]
    for ox, oy in [(-4, 0), (4, 0), (0, -4), (0, 4), (-3, -3), (3, 3), (-3, 3), (3, -3)]:
        d.polygon([(x + ox, y + oy) for x, y in poly], fill="#FFFFFF")
    d.polygon(poly, fill="#121212")
    return sheet


def parse_json_obj(text: str) -> Optional[Dict[str, Any]]:
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", (text or "").strip())
    m = re.search(r"\{[\s\S]*\}", cleaned)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except json.JSONDecodeError:
        return None


def plan_briefs_with_local_qwen(tasks: List[Dict[str, Any]], cache_path: Path) -> Dict[str, Dict[str, Any]]:
    """Stage 2: Strict 5-10 word literal-option-grounded JLPT briefs via Qwen2.5."""
    briefs: Dict[str, Dict[str, Any]] = {}
    if cache_path.exists():
        try:
            briefs = json.loads(cache_path.read_text(encoding="utf-8"))
        except Exception:
            briefs = {}

    pending = [t for t in tasks if f"{t['layout']}:{t['content_hash']}" not in briefs]
    if not pending:
        print(f"[STAGE 2] All {len(tasks)} v13.1 briefs already cached.")
        return briefs

    total_vram_gb = sum(torch.cuda.get_device_properties(i).total_memory for i in range(torch.cuda.device_count())) / 1e9
    model_id = "Qwen/Qwen2.5-7B-Instruct" if total_vram_gb >= 24.0 else "Qwen/Qwen2.5-3B-Instruct"
    print(f"[STAGE 2] Loading {model_id} across {torch.cuda.device_count()} GPU(s) for {len(pending)} grounded briefs...")

    from transformers import AutoModelForCausalLM, AutoTokenizer

    tokenizer = AutoTokenizer.from_pretrained(model_id)
    model = AutoModelForCausalLM.from_pretrained(model_id, torch_dtype=torch.float16, device_map="auto")

    for idx, t in enumerate(pending, start=1):
        bk = f"{t['layout']}:{t['content_hash']}"
        if t["layout"] == "four_panel":
            sys_p = (
                "You are a Senior JLPT Listening Exam Illustrator Director.\n"
                "Your job is to convert 4 Japanese answer options into 4 ULTRA-SPARSE, LITERAL, "
                "UNAMBIGUOUS line-art icon/diagram phrases.\n"
                'Output ONLY JSON: {"archetype":"still_life"|"action_scene","literal_en":["...","...","...","..."],"panels":["...","...","...","..."]}\n'
                "NON-NEGOTIABLE RULES:\n"
                "1. EXACT OPTION FIDELITY: Each panel MUST depict ONLY its corresponding Japanese option (1->1, 2->2, 3->3, 4->4). Never invent extra stories, rooms, or unrelated characters.\n"
                "2. ULTRA-SHORT (5 TO 10 WORDS MAX PER PANEL): ONE short phrase only. ZERO second sentences. ZERO background rooms, walls, windows, buildings, sky, or clutter.\n"
                "3. 'still_life': Use for objects, food, stationery, umbrellas, clothes, bags, or spatial positions. Depict ONLY the isolated object(s) (e.g., 'closed rolled compact umbrella lying flat', 'bare empty table', 'open handheld rain umbrella', 'wooden pencil next to small eraser').\n"
                "4. 'action_scene': Use ONLY when options are verbs/actions. Keep the EXACT SAME generic neutral person across all 4 panels (e.g., 'young man' in all 4) performing that single clear verb with 1 minimal prop (e.g., 'young man buying train ticket at machine', 'young man washing a plate at sink', 'young man sweeping floor with broom', 'young man closing travel suitcase on floor').\n"
                "5. POSITIVE WORDS ONLY: NEVER write 'no', 'without', 'not', 'empty of', 'text', 'sign', 'kanji', or 'bubble'. To show an empty table, write 'bare empty wooden table'."
            )
            opts_lines = "\n".join(f"{i + 1}: {o}" for i, o in enumerate(t["options"][:4]))
            usr_p = (
                f"Level:{t['level']} Q{t['seq_idx']}\n"
                f"Question: {t['prompt_text']}\n"
                f"Options (MUST match 1-to-1):\n{opts_lines}\n"
                f"Script Context: {t['transcript_ja'][:480]}"
            )
        else:
            sys_p = (
                "You are a Senior JLPT Mondai 3 (Verbal Expressions / 発話表現) Diagram Director.\n"
                'Output ONLY JSON: {"situation_en":"...","speaker_side":"left"|"right","speaker_posture":"standing"|"seated","scene_prompt":"..."}\n'
                "NON-NEGOTIABLE RULES:\n"
                "1. Depict the EXACT moment the active speaker is about to speak the tested phrase.\n"
                "2. ULTRA-SPARSE (10 TO 16 WORDS MAX): Exactly 2 simplified generic neutral figures facing each other + AT MOST 1 minimal prop (one doorway, one desk, or one counter). ZERO background walls, windows, or clutter.\n"
                "3. Place active speaker clearly on LEFT or RIGHT, listener on the opposite side.\n"
                "4. NEVER mention arrows, text, kanji, signs, or speech bubbles."
            )
            usr_p = (
                f"Level:{t['level']} Q{t['seq_idx']}\n"
                f"Situation: {t['prompt_text']}\n"
                f"Script: {t['transcript_ja'][:480]}\n"
                f"Spoken Choices: {', '.join(t['options'])}"
            )

        msgs = [{"role": "system", "content": sys_p}, {"role": "user", "content": usr_p}]
        prompt_str = tokenizer.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
        inputs = tokenizer([prompt_str], return_tensors="pt").to(model.device)
        with torch.no_grad():
            out_ids = model.generate(**inputs, max_new_tokens=340, do_sample=False)
        gen_txt = tokenizer.decode(out_ids[0][inputs["input_ids"].shape[1] :], skip_special_tokens=True)
        parsed = parse_json_obj(gen_txt)

        if t["layout"] == "four_panel" and parsed and isinstance(parsed.get("panels"), list) and len(parsed["panels"]) >= 4:
            briefs[bk] = {
                "model": model_id,
                "archetype": "still_life" if "still" in str(parsed.get("archetype", "")).lower() else "action_scene",
                "literal_en": [str(x).strip() for x in (parsed.get("literal_en") or t["options"])[:4]],
                "panels": [sanitize_panel_phrase(str(x), max_words=12) for x in parsed["panels"][:4]],
            }
        elif t["layout"] == "single_speaker_arrow" and parsed and parsed.get("scene_prompt"):
            briefs[bk] = {
                "model": model_id,
                "archetype": "verbal_expression",
                "situation_en": str(parsed.get("situation_en", "")).strip(),
                "speaker_side": "right" if "right" in str(parsed.get("speaker_side", "left")).lower() else "left",
                "speaker_posture": "seated" if "seat" in str(parsed.get("speaker_posture", "standing")).lower() else "standing",
                "scene_prompt": sanitize_panel_phrase(str(parsed["scene_prompt"]), max_words=18),
            }
        if idx % 10 == 0 or idx == len(pending):
            cache_path.write_text(json.dumps(briefs, ensure_ascii=False, indent=2), encoding="utf-8")
            print(f"  [QWEN] Planned {idx}/{len(pending)} strict minimalist briefs")

    del model, tokenizer
    gc.collect()
    torch.cuda.empty_cache()
    return briefs


def sdxl_worker_loop(
    gpu_idx: int,
    shard_tasks: List[Dict[str, Any]],
    briefs: Dict[str, Dict[str, Any]],
    out_dir_str: str,
    steps: int,
) -> None:
    """Stage 3 GPU worker: SDXL 1.0 + FP16-Fix VAE + ColoringBookRedmond-V2 (scale=1.05)."""
    from diffusers import AutoencoderKL, DPMSolverMultistepScheduler, StableDiffusionXLPipeline

    device = f"cuda:{gpu_idx}"
    out_root = Path(out_dir_str)
    print(f"[GPU {gpu_idx}] Loading SDXL 1.0 + FP16 VAE + {LORA_REPO} (scale=1.05) for {len(shard_tasks)} sheets...")

    vae = AutoencoderKL.from_pretrained("madebyollin/sdxl-vae-fp16-fix", torch_dtype=torch.float16)
    pipe = StableDiffusionXLPipeline.from_pretrained(
        "stabilityai/stable-diffusion-xl-base-1.0",
        vae=vae,
        torch_dtype=torch.float16,
        variant="fp16",
        use_safetensors=True,
    )
    pipe.scheduler = DPMSolverMultistepScheduler.from_config(pipe.scheduler.config, use_karras_sigmas=True)
    pipe.load_lora_weights(LORA_REPO, weight_name=LORA_WEIGHT)
    pipe.fuse_lora(lora_scale=1.05)
    pipe.to(device)
    pipe.set_progress_bar_config(disable=True)

    def render_one(subject_phrase: str, seed: int, w: int, h: int) -> Image.Image:
        # Style-first short prompt keeps total tokens well under CLIP's 77-token limit
        prompt = f"{JLPT_STYLE_PREFIX}{subject_phrase}"
        gen = torch.Generator(device=device).manual_seed(seed)
        img = pipe(
            prompt=prompt,
            negative_prompt=JLPT_NEGATIVE_PROMPT,
            width=w,
            height=h,
            num_inference_steps=steps,
            guidance_scale=6.5,
            generator=gen,
        ).images[0]
        if ImageStat.Stat(img.convert("L")).mean[0] < 65.0:
            gen2 = torch.Generator(device=device).manual_seed(seed + 77)
            img = pipe(
                prompt=f"{JLPT_STYLE_PREFIX}very simple outline icon of {subject_phrase}",
                negative_prompt=JLPT_NEGATIVE_PROMPT,
                width=w,
                height=h,
                num_inference_steps=steps,
                guidance_scale=6.0,
                generator=gen2,
            ).images[0]
        return img

    for idx, t in enumerate(shard_tasks, start=1):
        out_png = out_root / t["storage_path"]
        if out_png.exists() and out_png.stat().st_size > 2048:
            continue
        bk = f"{t['layout']}:{t['content_hash']}"
        brief = briefs.get(bk)
        if not brief:
            print(f"[GPU {gpu_idx}] SKIP {t['exam_code']} Q{t['seq_idx']:02d} (no brief)")
            continue

        seed_base = int(t["content_hash"], 16) % 2_000_000_000
        if t["layout"] == "four_panel":
            panels: List[Image.Image] = []
            for p_i, p_desc in enumerate(brief["panels"][:4]):
                opt_txt = t["options"][p_i] if p_i < len(t["options"]) else ""
                has_inset = bool(extract_time(opt_txt) or extract_day(opt_txt) or extract_size(opt_txt))
                core = re.sub(r"\b(?:clock|calendar|watch|\d{1,2}:\d{2})\b", "", p_desc, flags=re.I).strip() if has_inset else p_desc
                raw_p = render_one(core, seed_base + p_i * 13, 768, 576)
                norm_p = normalize_jlpt_minimalist_lineart(raw_p, (484, 354))
                panels.append(stamp_insets(norm_p, opt_txt) if has_inset else norm_p)
            sheet = compose_four_panel(panels, normalize_ai=False)
        else:
            side = brief.get("speaker_side", "left")
            posture = brief.get("speaker_posture", "standing")
            other = "right" if side == "left" else "left"
            scene_p = f"{brief['scene_prompt']}, speaker on {side}, listener on {other}"
            raw_s = render_one(scene_p, seed_base, 896, 576)
            sheet = compose_single_arrow(raw_s, side, posture)

        out_png.parent.mkdir(parents=True, exist_ok=True)
        sheet.save(out_png, format="PNG", optimize=True)
        print(f"[GPU {gpu_idx}] ({idx}/{len(shard_tasks)}) Saved {t['exam_code']} Q{t['seq_idx']:02d} -> {t['storage_path']}")


def select_preview_tasks(all_tasks: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Picks 10 representative sheets (N4 Mock 01 Q1/Q5/Q10/Q16/Q17 + N5 Mock 01 Q1/Q3/Q4/Q13/Q14)."""
    wanted = {
        ("JLPT-N4-MOCK-01", 1), ("JLPT-N4-MOCK-01", 5), ("JLPT-N4-MOCK-01", 10),
        ("JLPT-N4-MOCK-01", 16), ("JLPT-N4-MOCK-01", 17),
        ("JLPT-N5-MOCK-01", 1), ("JLPT-N5-MOCK-01", 3), ("JLPT-N5-MOCK-01", 4),
        ("JLPT-N5-MOCK-01", 13), ("JLPT-N5-MOCK-01", 14),
    }
    picked = [t for t in all_tasks if (t["exam_code"], int(t["seq_idx"])) in wanted]
    return picked or all_tasks[:10]


def build_zip_bundle(manifest: Dict[str, Any], out_dir: Path, zip_path: Path) -> int:
    ready_entries: List[Dict[str, Any]] = []
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for t in manifest["tasks"]:
            png_path = out_dir / t["storage_path"]
            if png_path.exists() and png_path.stat().st_size > 2048:
                zf.write(png_path, arcname=t["storage_path"])
                ready_entries.append(
                    {
                        "question_id": t["question_id"],
                        "exam_code": t["exam_code"],
                        "seq_idx": t["seq_idx"],
                        "storage_folder": t["storage_folder"],
                        "storage_path": t["storage_path"],
                    }
                )
        upload_meta = {
            "schema_version": manifest.get("schema_version", "v13-jlpt-minimalist-clean-slate"),
            "total_ready": len(ready_entries),
            "expected_per_folder": manifest.get("expected_per_folder", {}),
            "audio_only_clear_ids": manifest.get("audio_only_clear_ids", []),
            "entries": ready_entries,
        }
        zf.writestr("upload_manifest.json", json.dumps(upload_meta, ensure_ascii=False, indent=2))
    print(f"ZIP READY: {zip_path} ({len(ready_entries)} sheets, {zip_path.stat().st_size / (1024 * 1024):.1f} MB)")
    return len(ready_entries)


def main() -> None:
    parser = argparse.ArgumentParser(description="Free Open-Source Kaggle Clean-Slate JLPT v13.1 ZIP Generator")
    parser.add_argument("--manifest", required=True, help="Path to jlpt_kaggle_manifest_v13.json")
    parser.add_argument("--out-dir", default="/tmp/jlpt_bundle_v13", help="Working PNG folder")
    parser.add_argument("--zip-out", default="/kaggle/working/jlpt_listening_v13_bundle.zip", help="Output ZIP path")
    parser.add_argument("--steps", type=int, default=18, help="SDXL inference steps (16-20)")
    parser.add_argument("--max-sheets", type=int, default=0, help="Optional cap (0 = all 540)")
    parser.add_argument("--preview-check", action="store_true", help="Render 10 targeted N4+N5 QA sheets with Japanese labels")
    args = parser.parse_args()

    manifest = json.loads(Path(args.manifest).read_text(encoding="utf-8"))
    if args.preview_check:
        tasks = select_preview_tasks(manifest["tasks"])
    elif args.max_sheets > 0:
        tasks = manifest["tasks"][: args.max_sheets]
    else:
        tasks = manifest["tasks"]

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    # Stage 1: Deterministic Exact Vector Diagrams (0 GPU time, 0 AI error)
    ai_tasks: List[Dict[str, Any]] = []
    prog_done = 0
    for t in tasks:
        out_png = out_dir / t["storage_path"]
        if out_png.exists() and out_png.stat().st_size > 2048:
            continue
        if t["layout"] == "four_panel":
            tag, panels = try_programmatic_panels(t["options"])
            if tag and panels:
                out_png.parent.mkdir(parents=True, exist_ok=True)
                compose_four_panel(panels, normalize_ai=False).save(out_png, format="PNG", optimize=True)
                prog_done += 1
                print(f"[STAGE 1] [{tag}] {t['exam_code']} Q{t['seq_idx']:02d}: {t['options']}")
                continue
        ai_tasks.append(t)
    print(f"[STAGE 1] Programmatic sheets: {prog_done} | Remaining AI sheets: {len(ai_tasks)}")

    # Stage 2: Local Qwen2.5 Grounded Minimalist Briefs
    briefs = plan_briefs_with_local_qwen(ai_tasks, out_dir / "briefs_v13_1_cache.json")

    # Save task + brief lookup for side-by-side Japanese accuracy inspection
    qa_records = []
    for t in tasks:
        bk = f"{t['layout']}:{t['content_hash']}"
        qa_records.append({
            "exam_code": t["exam_code"],
            "seq_idx": t["seq_idx"],
            "layout": t["layout"],
            "storage_path": t["storage_path"],
            "prompt_text": t["prompt_text"],
            "options": t["options"],
            "brief": briefs.get(bk),
        })
    (out_dir / "qa_inspection.json").write_text(json.dumps(qa_records, ensure_ascii=False, indent=2), encoding="utf-8")

    # Stage 3: Dual-GPU (T4 x2) or Single-GPU SDXL + ColoringBookRedmond-V2 Rendering
    num_gpus = max(1, torch.cuda.device_count())
    if num_gpus >= 2 and len(ai_tasks) >= 2:
        ctx = mp.get_context("spawn")
        shards = [ai_tasks[i::num_gpus] for i in range(num_gpus)]
        procs = [
            ctx.Process(target=sdxl_worker_loop, args=(g, shards[g], briefs, str(out_dir), args.steps))
            for g in range(num_gpus)
        ]
        for proc in procs:
            proc.start()
        for proc in procs:
            proc.join()
    elif ai_tasks:
        sdxl_worker_loop(0, ai_tasks, briefs, str(out_dir), args.steps)

    build_zip_bundle(manifest, out_dir, Path(args.zip_out))


if __name__ == "__main__":
    main()
