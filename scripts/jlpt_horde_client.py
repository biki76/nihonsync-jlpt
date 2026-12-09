#!/usr/bin/env python3
"""
scripts/jlpt_horde_client.py
Modular, strictly typed AI Horde image client for monochrome JLPT textbook
diagrams with non-photorealistic model filtering, 512x512 kudos step-down,
socket-drop recovery, DELETE queue cleanup, and autocontrast luminance checks.
"""

import base64
from dataclasses import dataclass
import io
import sys
import time
from typing import Any, Dict, List, Optional, Tuple

import httpx
from PIL import Image, ImageOps, ImageStat

BANNED_MODEL_TERMS: Tuple[str, ...] = (
    "anime", "waifu", "hentai", "nsfw", "pony", "furry", "yiff", "nud", "erot",
    "chibi", "anything", "counterfeit", "meina", "pastel", "illustrious", "noob",
    "realism", "realistic", "photo", "inkpunk", "cyber", "dark", "epic", "3d",
    "pixel", "moss", "cinema", "film", "juggernaut", "icbinp", "absolute",
)

PREFERRED_MODEL_TERMS: Tuple[str, ...] = (
    "flux", "dreamshaper", "albedobase", "sdxl", "deliberate", "stable diffusion",
)


@dataclass(frozen=True)
class HordeConfig:
    api_key: str
    base_url: str = "https://aihorde.net/api/v2"
    client_agent: str = "NihonSync:v12.4:python"


@dataclass(frozen=True)
class CandidateQuality:
    is_clean: bool
    is_usable_fallback: bool
    dark_ratio: float
    bright_ratio: float
    reason: str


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
                if any(b in low for b in BANNED_MODEL_TERMS):
                    continue
                prio = 0 if any(p in low for p in PREFERRED_MODEL_TERMS) else 1
                ranked.append((prio, eta, name))
    except Exception as exc:
        print(f"  [HORDE] Model discovery warning: {exc}")

    ranked.sort(key=lambda row: (row[0], row[1]))
    _CACHED_MODELS = [row[2] for row in ranked[:5]]
    print(f"  [HORDE] Clean illustration models (count>=2, eta<=60s): {_CACHED_MODELS or ['<open-pool>']}")
    return _CACHED_MODELS


def evaluate_monochrome_candidate(img: Image.Image) -> CandidateQuality:
    """Rejects solid-black NSFW/blank renders while normalizing off-white textbook paper."""
    raw_gray = img.convert("L")
    raw_hist = raw_gray.histogram()
    total = max(1, raw_gray.width * raw_gray.height)
    raw_mean = ImageStat.Stat(raw_gray).mean[0]
    raw_dark = sum(raw_hist[:45]) / total
    if raw_mean < 28.0 or raw_dark > 0.72:
        return CandidateQuality(False, False, raw_dark, 0.0, f"dark_or_censored(mean={raw_mean:.0f})")

    norm = ImageOps.autocontrast(raw_gray, cutoff=2)
    hist = norm.histogram()
    dark_ratio = sum(hist[:70]) / total
    bright_ratio = sum(hist[185:]) / total
    ink_ratio = sum(hist[:165]) / total

    if ink_ratio < 0.012:
        return CandidateQuality(False, False, dark_ratio, bright_ratio, "blank_canvas")

    is_clean = dark_ratio < 0.38 and bright_ratio > 0.42
    is_usable = raw_dark < 0.62 and bright_ratio > 0.28
    reason = "ok" if is_clean else f"tone(dark={dark_ratio:.2f},bright={bright_ratio:.2f})"
    return CandidateQuality(is_clean, is_usable, dark_ratio, bright_ratio, reason)


def submit_horde_image_job(
    client: httpx.Client,
    cfg: HordeConfig,
    prompt: str,
    width: int,
    height: int,
    steps: int,
    seed: int,
    models: Optional[List[str]],
) -> Tuple[Optional[str], int, str]:
    payload: Dict[str, Any] = {
        "prompt": prompt,
        "params": {
            "width": width,
            "height": height,
            "steps": steps,
            "cfg_scale": 6.5,
            "sampler_name": "k_euler_a",
            "seed": str(seed),
            "n": 1,
        },
        "nsfw": False,
        "censor_nsfw": True,
        "trusted_workers": False,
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
    while time.time() - started < 130.0:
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
        if allow_early_abort and (time.time() - started > 25.0) and not data.get("processing") and wait_s > 90:
            cancel_horde_job(client, cfg, job_id)
            sys.stdout.write("\r" + " " * 46 + "\r")
            sys.stdout.flush()
            return False, f"slow_queue_{wait_s}s"

    cancel_horde_job(client, cfg, job_id)
    sys.stdout.write("\r" + " " * 46 + "\r")
    sys.stdout.flush()
    return False, "timeout_130s"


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
    """Renders one monochrome JLPT panel on AI Horde with 512x512 fallback and full logging."""
    fast_models = discover_lineart_horde_models(client, cfg)
    width, height, steps = 640, 512, 20
    best_fallback: Optional[Tuple[float, Image.Image]] = None
    last_reason = "no_attempts"

    for try_idx in range(4):
        use_models = fast_models if (try_idx == 0 and fast_models) else None
        if try_idx >= 2:
            width, height, steps = 512, 512, 18
        full_prompt = f"{scene_prompt}. {positive_style} ### {negative_prompt}"

        job_id, code, msg = submit_horde_image_job(
            client, cfg, full_prompt, width, height, steps, seed + try_idx * 41, use_models
        )
        if not job_id:
            last_reason = f"submit_http_{code}:{msg}"
            print(f"    [HORDE try {try_idx + 1}/4] Submit failed ({last_reason})")
            if code in (400, 403):
                width, height, steps = 512, 512, 18
            continue

        done_ok, poll_reason = poll_horde_job(client, cfg, job_id, allow_early_abort=(try_idx < 2))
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
        if qa.is_clean:
            print(f"    [HORDE try {try_idx + 1}/4] OK model={model_name} dark={qa.dark_ratio:.2f} bright={qa.bright_ratio:.2f}")
            return img

        last_reason = f"{model_name}:{qa.reason}"
        print(f"    [HORDE try {try_idx + 1}/4] Retry ({last_reason})")
        if qa.is_usable_fallback and (best_fallback is None or qa.bright_ratio > best_fallback[0]):
            best_fallback = (qa.bright_ratio, img)

    if best_fallback is not None:
        print(f"    [HORDE] Using brightest usable candidate (bright={best_fallback[0]:.2f})")
        return best_fallback[1]
    raise RuntimeError(f"AI Horde failed after 4 attempts ({last_reason}).")
