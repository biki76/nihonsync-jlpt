#!/usr/bin/env python3
"""
scripts/patch_v14_kaggle_stability.py
Hardens scripts/kaggle_generate_jlpt_zip_v13.py (Engine v14) for Kaggle T4 x2:
  1. Clears Qwen2.5 HF cache (~15 GB) after Stage 2 before downloading Z-Image-Turbo.
  2. Wraps device_map='balanced' with an automatic enable_model_cpu_offload() fallback.
  3. Prints live unbuffered per-panel render times + free disk diagnostics.
"""

import ast
import os
from pathlib import Path
import sys

TARGET = Path("scripts/kaggle_generate_jlpt_zip_v13.py")


def main() -> None:
    if not TARGET.is_file():
        sys.exit(f"ERROR: {TARGET} not found.")

    src = TARGET.read_text(encoding="utf-8")
    if "ZIMAGE_REPO" not in src:
        sys.exit("ERROR: v14 (Z-Image-Turbo) is not in scripts/kaggle_generate_jlpt_zip_v13.py yet. Re-run the v14 upgrade block first.")

    # 1. Ensure shutil & time imports exist
    if "import shutil\n" not in src:
        src = src.replace("import re\n", "import re\nimport shutil\nimport time\n", 1)

    # 2. Free Qwen2.5 cache immediately after Stage 2 to prevent Kaggle disk-full hangs
    old_stage2_end = (
        "    del model, tokenizer\n"
        "    gc.collect()\n"
        "    torch.cuda.empty_cache()\n"
        "    return briefs"
    )
    new_stage2_end = (
        "    del model, tokenizer\n"
        "    gc.collect()\n"
        "    torch.cuda.empty_cache()\n"
        "    hf_hub = Path.home() / '.cache' / 'huggingface' / 'hub'\n"
        "    if hf_hub.exists():\n"
        "        for d in hf_hub.glob('models--Qwen--Qwen2.5*'):\n"
        "            shutil.rmtree(d, ignore_errors=True)\n"
        "            print(f'[STAGE 2] Cleared cache {d.name} to free Kaggle disk space.', flush=True)\n"
        "    return briefs"
    )
    if "Cleared cache" not in src:
        assert old_stage2_end in src, "Stage 2 cleanup anchor not found"
        src = src.replace(old_stage2_end, new_stage2_end, 1)

    # 3. Replace Stage 3 loader & render loop with safe offload fallback + per-panel timing
    start_idx = src.index("def render_all_with_z_image_turbo(")
    end_idx = src.index("\ndef select_preview_tasks(")

    new_stage3 = '''def render_all_with_z_image_turbo(
    ai_tasks: List[Dict[str, Any]],
    briefs: Dict[str, Dict[str, Any]],
    out_dir: Path,
    steps: int,
) -> None:
    """Stage 3: Renders all AI sheets via Tongyi-MAI/Z-Image-Turbo with safe T4 offload & live logs."""
    if not ai_tasks:
        return
    from diffusers import ZImagePipeline

    num_gpus = torch.cuda.device_count()
    free_gb = shutil.disk_usage("/tmp").free / (1024 ** 3)
    print(f"[STAGE 3] Free disk: {free_gb:.1f} GB | Loading {ZIMAGE_REPO} across {num_gpus} GPU(s) for {len(ai_tasks)} sheets...", flush=True)

    pipe = None
    if num_gpus >= 2:
        try:
            pipe = ZImagePipeline.from_pretrained(
                ZIMAGE_REPO,
                torch_dtype=torch.bfloat16,
                low_cpu_mem_usage=True,
                device_map="balanced",
            )
            print("[STAGE 3] Loaded with device_map='balanced' across both T4 GPUs.", flush=True)
        except Exception as exc:
            print(f"[STAGE 3] device_map='balanced' fallback ({type(exc).__name__}: {exc}) -> using enable_model_cpu_offload()", flush=True)

    if pipe is None:
        pipe = ZImagePipeline.from_pretrained(
            ZIMAGE_REPO,
            torch_dtype=torch.bfloat16,
            low_cpu_mem_usage=True,
        )
        pipe.enable_model_cpu_offload()
        print("[STAGE 3] Loaded with enable_model_cpu_offload().", flush=True)

    if hasattr(pipe, "enable_vae_slicing"):
        pipe.enable_vae_slicing()
    pipe.set_progress_bar_config(disable=True)

    def render_one(full_prompt: str, seed: int, w: int, h: int, tag: str) -> Image.Image:
        t0 = time.time()
        img = None
        for retry in range(2):
            gen = torch.Generator("cpu").manual_seed(seed + retry * 77)
            img = pipe(
                prompt=full_prompt,
                width=w,
                height=h,
                num_inference_steps=steps,
                guidance_scale=0.0,
                generator=gen,
            ).images[0]
            mean_val = ImageStat.Stat(img.convert("L")).mean[0]
            dt = time.time() - t0
            print(f"    [Z-IMAGE] {tag} done in {dt:.1f}s (mean={mean_val:.0f})", flush=True)
            if mean_val >= 40.0:
                return img
            print(f"    [RETRY] Dark/NaN output on {tag}, retrying seed...", flush=True)
        return img  # type: ignore[return-value]

    for idx, t in enumerate(ai_tasks, start=1):
        out_png = out_dir / t["storage_path"]
        if out_png.exists() and out_png.stat().st_size > 2048:
            continue
        bk = f"{t['layout']}:{t['content_hash']}"
        brief = briefs.get(bk)
        if not brief:
            print(f"[Z-IMAGE] SKIP {t['exam_code']} Q{t['seq_idx']:02d} (no brief)", flush=True)
            continue

        seed_base = int(t["content_hash"], 16) % 2_000_000_000
        if t["layout"] == "four_panel":
            prefix = STYLE_FOUR_PANEL_STILL if brief.get("archetype") == "still_life" else STYLE_FOUR_PANEL_ACTION
            panels: List[Image.Image] = []
            for p_i, p_desc in enumerate(brief["panels"][:4]):
                opt_txt = t["options"][p_i] if p_i < len(t["options"]) else ""
                has_inset = bool(extract_time(opt_txt) or extract_day(opt_txt) or extract_size(opt_txt))
                core = re.sub(r"\\b(?:clock|calendar|watch|\\d{1,2}:\\d{2})\\b", "", p_desc, flags=re.I).strip() if has_inset else p_desc
                tag = f"{t['exam_code']} Q{t['seq_idx']:02d} p{p_i + 1}/4"
                raw_p = render_one(f"{prefix}{core}", seed_base + p_i * 19, 640, 480, tag)
                norm_p = normalize_jlpt_textbook_paper(raw_p, (484, 354))
                panels.append(stamp_insets(norm_p, opt_txt) if has_inset else norm_p)
            sheet = compose_four_panel(panels, normalize_ai=False)
        else:
            side = brief.get("speaker_side", "left")
            posture = brief.get("speaker_posture", "standing")
            tag = f"{t['exam_code']} Q{t['seq_idx']:02d} M3"
            raw_s = render_one(f"{STYLE_MONDAI3_SCENE}{brief['scene_prompt']}", seed_base, 896, 576, tag)
            sheet = compose_single_arrow(raw_s, side, posture)

        out_png.parent.mkdir(parents=True, exist_ok=True)
        sheet.save(out_png, format="PNG", optimize=True)
        print(f"[Z-IMAGE] ({idx}/{len(ai_tasks)}) Saved {t['exam_code']} Q{t['seq_idx']:02d} -> {t['storage_path']}", flush=True)

    del pipe
    gc.collect()
    torch.cuda.empty_cache()
'''

    src = src[:start_idx] + new_stage3 + src[end_idx:]
    ast.parse(src)
    tmp = TARGET.with_suffix(".py.tmp")
    tmp.write_text(src, encoding="utf-8")
    os.replace(tmp, TARGET)
    print("OK: Patched scripts/kaggle_generate_jlpt_zip_v13.py (v14.1 Kaggle stability).")


if __name__ == "__main__":
    main()
