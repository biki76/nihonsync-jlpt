#!/usr/bin/env python3
"""
scripts/jlpt_horde_client.py
Strictly typed AI Horde client for monochrome JLPT textbook diagrams (v12.5).
Enforces free-budget 512x512 first-order k_euler submissions, fast SD 1.5 model
selection, DELETE queue cleanup, and adaptive p72 paper-whitening QA.
"""

import base64
from dataclasses import dataclass
import io
import sys
import time
from typing import Any, Dict, List, Optional, Tuple

import httpx
from PIL import Image, ImageStat

BANNED_MODEL_TERMS: Tuple[str, ...] = (
    "anime", "anima", "abyss", "orangemix", "waifu", "hentai", "nsfw", "pony", "furry", "yiff", "nud",
    "erot", "chibi", "anything", "counterfeit", "meina", "pastel", "illustrious",
    "noob", "realism", "realistic", "photo", "inkpunk", "cyber", "dark", "epic",
    "3d", "pixel", "moss", "cinema", "film", "juggernaut", "icbinp", "absolute",
    "xl", "flux", "turbo", "lightning", "z-image",
)

PREFERRED_MODEL_TERMS: Tuple[str, ...] = (
    "dreamshaper", "deliberate", "stable_diffusion", "stable diffusion",
)


@dataclass(frozen=True)
class HordeConfig:
    api_key: str
    base_url: str = "https://aihorde.net/api/v2"
    client_agent: str = "NihonSync:v12.7:python"


@dataclass(frozen=True)
class CandidateQuality:
    is_clean: bool
    is_usable_fallback: bool
    dark_ratio: float
    bright_ratio: float
    reason: str
    whitened_img: Optional[Image.Image] = None


_CACHED_MODELS: Optional[List[str]] = None


def build_horde_headers(cfg: HordeConfig) -> Dict[str, str]:
    return {
        "apikey": cfg.api_key or "0000000000",
        "Client-Agent": cfg.client_agent,
        "Content-Type": "application/json",
    }


def cancel_horde_job(client: httpx.Client, cfg: HordeConfig, job_id: str) -> None:
    try:
        client.delete(
            f"{cfg.base_url}/generate/status/{job_id}",
            headers=build_horde_headers(cfg),
            timeout=10.0,
        )
    except Exception:
        pass


def discover_lineart_horde_models(client: httpx.Client, cfg: HordeConfig) -> List[str]:
    global _CACHED_MODELS
    if _CACHED_MODELS is not None:
        return _CACHED_MODELS

    ranked: List[Tuple[int, float, str]] = []
    try:
        resp = client.get(
            f"{cfg.base_url}/status/models?type=image",
            headers=build_horde_headers(cfg),
            timeout=20.0,
        )
        if resp.status_code == 200:
            for item in resp.json():
                name = str(item.get("name") or "")
                low = name.lower()
                count = int(item.get("count") or 0)
                eta = float(item.get("eta") or 9999.0)
                if not name or count < 2 or eta > 60.0:
                    continue
                if any(term in low for term in BANNED_MODEL_TERMS):
                    continue
                prio = 0 if any(p in low for p in PREFERRED_MODEL_TERMS) else 1
                ranked.append((prio, eta, name))
    except Exception as exc:
        print(f"  [HORDE] Model discovery warning: {exc}")

    ranked.sort(key=lambda row: (row[0], row[1]))
    _CACHED_MODELS = [row[2] for row in ranked[:4]]
    print(f"  [HORDE] Fast SD1.5 illustration models: {_CACHED_MODELS or ['stable_diffusion']}")
    return _CACHED_MODELS


def percentile_from_histogram(hist: List[int], pct: float) -> int:
    total = sum(hist)
    if total <= 0:
        return 255
    threshold = total * pct
    running = 0
    for level, count in enumerate(hist):
        running += count
        if running >= threshold:
            return level
    return 255


def whiten_textbook_paper(gray: Image.Image) -> Image.Image:
    """Lifts off-white/toned sketch paper (p72) to #FFFFFF while keeping ink crisp."""
    hist = gray.histogram()
    black_pt = min(40, percentile_from_histogram(hist, 0.015))
    paper_pt = max(black_pt + 40, min(245, percentile_from_histogram(hist, 0.72)))
    span = float(paper_pt - black_pt)
    lut = [
        255 if v >= paper_pt else (16 if v <= black_pt else int(16 + (v - black_pt) * 239.0 / span))
        for v in range(256)
    ]
    return gray.point(lut)


def evaluate_monochrome_candidate(img: Image.Image) -> CandidateQuality:
    """Rejects dark/NSFW/blank renders first, then whitens off-white paper before scoring."""
    raw_gray = img.convert("L")
    raw_hist = raw_gray.histogram()
    total = max(1, raw_gray.width * raw_gray.height)
    stat = ImageStat.Stat(raw_gray)
    raw_mean, raw_std = stat.mean[0], stat.stddev[0]
    raw_dark = sum(raw_hist[:45]) / total
    p72 = percentile_from_histogram(raw_hist, 0.72)

    if raw_mean < 48.0 or raw_dark > 0.60 or p72 < 115:
        return CandidateQuality(False, False, raw_dark, 0.0, f"dark_or_censored(mean={raw_mean:.0f},p72={p72})")
    if raw_std < 8.0:
        return CandidateQuality(False, False, raw_dark, 0.0, "blank_flat_canvas")

    whitened = whiten_textbook_paper(raw_gray)
    w_hist = whitened.histogram()
    dark_ratio = sum(w_hist[:85]) / total
    bright_ratio = sum(w_hist[200:]) / total
    ink_ratio = sum(w_hist[:175]) / total

    if ink_ratio < 0.012:
        return CandidateQuality(False, False, dark_ratio, bright_ratio, "blank_after_whiten")

    is_clean = dark_ratio < 0.38 and bright_ratio > 0.40
    is_usable = dark_ratio < 0.48 and bright_ratio > 0.30
    reason = "ok" if is_clean else f"tone(dark={dark_ratio:.2f},bright={bright_ratio:.2f})"
    return CandidateQuality(is_clean, is_usable, dark_ratio, bright_ratio, reason, whitened.convert("RGB"))


def submit_horde_image_job(
    client: httpx.Client,
    cfg: HordeConfig,
    prompt: str,
    steps: int,
    seed: int,
    models: Optional[List[str]],
) -> Tuple[Optional[str], int, str]:
    payload: Dict[str, Any] = {
        "prompt": prompt,
        "params": {
            "width": 512,
            "height": 512,
            "steps": steps,
            "cfg_scale": 6.5,
            "sampler_name": "k_euler",
            "seed": str(seed),
            "n": 1,
        },
        "nsfw": False,
        "censor_nsfw": True,
        "trusted_workers": False,
        "slow_workers": True,
        "extra_slow_workers": True,
        "r2": True,
        "shared": False,
    }
    if models:
        payload["models"] = models

    for sub in range(3):
        try:
            resp = client.post(
                f"{cfg.base_url}/generate/async",
                headers=build_horde_headers(cfg),
                json=payload,
                timeout=30.0,
            )
            if resp.status_code == 429:
                time.sleep(5.0 * (sub + 1))
                continue
            if resp.status_code >= 500:
                time.sleep(3.0)
                continue
            if resp.status_code >= 400:
                return None, resp.status_code, resp.text[:180]
            job_id = resp.json().get("id")
            return (str(job_id) if job_id else None), resp.status_code, "ok"
        except httpx.RequestError as exc:
            time.sleep(3.0 * (sub + 1))
            if sub == 2:
                return None, 0, f"network_error:{exc}"
    return None, 429, "rate_limited"


def poll_horde_job(
    client: httpx.Client, cfg: HordeConfig, job_id: str, allow_early_abort: bool
) -> Tuple[bool, str]:
    started = time.time()
    while time.time() - started < 240.0:
        time.sleep(3.5)
        try:
            resp = client.get(
                f"{cfg.base_url}/generate/check/{job_id}",
                headers=build_horde_headers(cfg),
                timeout=20.0,
            )
            if resp.status_code == 404:
                return False, "job_not_found_404"
            if resp.status_code == 429:
                time.sleep(4.0)
                continue
            if resp.status_code >= 400:
                continue
            data = resp.json()
        except (httpx.RequestError, ValueError):
            continue

        wait_s = int(data.get("wait_time") or 0)
        qpos = int(data.get("queue_position") or 0)
        sys.stdout.write(f"\r    [HORDE] wait={wait_s:3d}s queue={qpos:<3d}   ")
        sys.stdout.flush()

        if data.get("done"):
            sys.stdout.write("\r" + " " * 46 + "\r")
            sys.stdout.flush()
            return True, "done"
        if data.get("faulted"):
            sys.stdout.write("\r" + " " * 46 + "\r")
            sys.stdout.flush()
            return False, "worker_faulted"
        if allow_early_abort and (time.time() - started > 25.0) and not data.get("processing") and wait_s > 900:
            cancel_horde_job(client, cfg, job_id)
            sys.stdout.write("\r" + " " * 46 + "\r")
            sys.stdout.flush()
            return False, f"slow_queue_{wait_s}s"

    cancel_horde_job(client, cfg, job_id)
    sys.stdout.write("\r" + " " * 46 + "\r")
    sys.stdout.flush()
    return False, "timeout_240s"


def fetch_horde_generation(
    client: httpx.Client, cfg: HordeConfig, job_id: str
) -> Tuple[Optional[Image.Image], str, str]:
    for attempt in range(4):
        try:
            st = client.get(
                f"{cfg.base_url}/generate/status/{job_id}",
                headers=build_horde_headers(cfg),
                timeout=30.0,
            )
            st.raise_for_status()
            gens = st.json().get("generations") or []
            if not gens:
                return None, "unknown", "empty_generations"
            model_name = str(gens[0].get("model") or "unknown")
            if gens[0].get("censored"):
                return None, model_name, "censored_by_worker"
            raw_ref = str(gens[0].get("img") or "")
            if not raw_ref:
                return None, model_name, "missing_img_ref"
            img_bytes = (
                client.get(raw_ref, timeout=45.0).content
                if raw_ref.startswith("http")
                else base64.b64decode(raw_ref)
            )
            return Image.open(io.BytesIO(img_bytes)).convert("RGB"), model_name, "ok"
        except Exception as exc:
            if attempt == 3:
                return None, "unknown", f"fetch_error:{exc}"
            time.sleep(2.0 * (attempt + 1))
    return None, "unknown", "fetch_failed"


def render_monochrome_panel_horde(
    client: httpx.Client,
    cfg: HordeConfig,
    scene_prompt: str,
    positive_style: str,
    negative_prompt: str,
    seed: int,
) -> Image.Image:
    """Renders one 512x512 monochrome JLPT panel on fast SD 1.5 AI Horde workers."""
    fast_models = discover_lineart_horde_models(client, cfg)
    schedule: List[Tuple[Optional[List[str]], int]] = [
        (fast_models or ["stable_diffusion"], 16),
        (None, 16),
        (None, 14),
        (None, 16),
    ]
    best_fallback: Optional[Tuple[float, Image.Image]] = None
    last_reason = "no_attempts"

    for try_idx, (models, steps) in enumerate(schedule):
        full_prompt = f"{scene_prompt}. {positive_style} ### {negative_prompt}"
        job_id, code, msg = submit_horde_image_job(
            client, cfg, full_prompt, steps, seed + try_idx * 41, models
        )
        if not job_id:
            last_reason = f"submit_http_{code}:{msg}"
            print(f"    [HORDE try {try_idx + 1}/4] Submit failed ({last_reason})")
            continue

        done_ok, poll_reason = poll_horde_job(client, cfg, job_id, allow_early_abort=(try_idx < 3))
        if not done_ok:
            last_reason = poll_reason
            print(f"    [HORDE try {try_idx + 1}/4] Poll stopped ({poll_reason})")
            continue

        img, model_name, fetch_err = fetch_horde_generation(client, cfg, job_id)
        if img is None:
            last_reason = f"{model_name}:{fetch_err}"
            print(f"    [HORDE try {try_idx + 1}/4] Fetch rejected ({last_reason})")
            continue

        qa = evaluate_monochrome_candidate(img)
        if qa.is_clean and qa.whitened_img is not None:
            print(f"    [HORDE try {try_idx + 1}/4] OK model={model_name} dark={qa.dark_ratio:.2f} bright={qa.bright_ratio:.2f}")
            return qa.whitened_img

        last_reason = f"{model_name}:{qa.reason}"
        print(f"    [HORDE try {try_idx + 1}/4] Retry ({last_reason})")
        if qa.is_usable_fallback and qa.whitened_img is not None:
            if best_fallback is None or qa.bright_ratio > best_fallback[0]:
                best_fallback = (qa.bright_ratio, qa.whitened_img)

    if best_fallback is not None:
        print(f"    [HORDE] Using whitened fallback (bright={best_fallback[0]:.2f})")
        return best_fallback[1]
    raise RuntimeError(f"AI Horde failed after 4 attempts ({last_reason}).")
