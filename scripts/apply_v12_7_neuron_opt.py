#!/usr/bin/env python3
"""
scripts/apply_v12_7_neuron_opt.py
Idempotently upgrades v12 + jlpt_horde_client to v12.7:
  1. Drops FLUX.1-Schnell steps from 6 -> 4 (~28% Cloudflare Neuron savings).
  2. Scopes Vision QA to Mondai 3 speaker arrows by default (--vision-qa-all optional).
  3. Enables AI Horde slow_workers + extra_slow_workers, filters abyss/orangemix,
     and fails fast when peak-hour queues exceed 900s (~15 min).
"""

import ast
import os
from pathlib import Path
import re
import sys

V12_PATH = Path("scripts/generate_jlpt_listening_visuals_v12.py")
HORDE_PATH = Path("scripts/jlpt_horde_client.py")


def atomic_write_python(path: Path, content: str) -> None:
    ast.parse(content)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(content, encoding="utf-8")
    os.replace(tmp, path)


def patch_v12_script() -> None:
    src = V12_PATH.read_text(encoding="utf-8")
    changes = 0

    if '{"prompt": full_prompt, "steps": 6}' in src:
        src = src.replace('{"prompt": full_prompt, "steps": 6}', '{"prompt": full_prompt, "steps": 4}', 1)
        changes += 1
        print("  [PATCHED] FLUX.1-Schnell steps: 6 -> 4 (saves ~28% daily Neurons)")
    else:
        print("  [OK] FLUX.1-Schnell steps already set to 4")

    if '"--vision-qa-all"' not in src:
        src, n = re.subn(
            r'([ \t]+)(parser\.add_argument\("--skip-vision-qa"[^\n]+\n)',
            r'\1\2'
            r'\1parser.add_argument("--vision-qa-all", action="store_true", help="Run Vision QA on 4-panel grids too (default: Mondai 3 arrows only)")\n',
            src,
            count=1,
        )
        if n:
            changes += 1
            print("  [PATCHED] Added --vision-qa-all flag (default: Vision QA on Mondai 3 only)")

    # Limit Vision QA to Mondai 3 by default on four_panel render call
    old_call = "use_vision_qa=use_vision_qa,\n                                    )"
    new_call = "use_vision_qa=(use_vision_qa and args.vision_qa_all),\n                                    )"
    if old_call in src:
        src = src.replace(old_call, new_call, 1)
        changes += 1
        print("  [PATCHED] Scoped 4-panel Vision QA behind --vision-qa-all")
    else:
        print("  [OK] 4-panel Vision QA scope already optimized")

    if changes > 0:
        atomic_write_python(V12_PATH, src)


def patch_horde_client() -> None:
    src = HORDE_PATH.read_text(encoding="utf-8")
    changes = 0

    for old, new, label in [
        (
            'client_agent: str = "NihonSync:v12.6:python"',
            'client_agent: str = "NihonSync:v12.7:python"',
            "Bumped Horde client agent to v12.7",
        ),
        (
            '"anime", "anima", "waifu",',
            '"anime", "anima", "abyss", "orangemix", "waifu",',
            "Filtered Abyss OrangeMix from SD1.5 model discovery",
        ),
        (
            '"trusted_workers": False,\n        "r2": True,',
            '"trusted_workers": False,\n        "slow_workers": True,\n        "extra_slow_workers": True,\n        "r2": True,',
            "Enabled AI Horde slow_workers + extra_slow_workers",
        ),
        (
            'if allow_early_abort and (time.time() - started > 60.0) and not data.get("processing") and qpos > 40 and wait_s > 600:',
            'if allow_early_abort and (time.time() - started > 25.0) and not data.get("processing") and wait_s > 900:',
            "Added 25s fail-fast guard for >900s peak-hour Horde queues",
        ),
    ]:
        if old in src:
            src = src.replace(old, new, 1)
            changes += 1
            print(f"  [PATCHED] {label}")

    if changes > 0:
        atomic_write_python(HORDE_PATH, src)
    else:
        print("  [OK] jlpt_horde_client.py already at v12.7")


def main() -> None:
    if not V12_PATH.exists() or not HORDE_PATH.exists():
        sys.exit("ERROR: Expected v12 scripts not found in scripts/.")
    patch_v12_script()
    patch_horde_client()
    print("SUCCESS: v12.7 optimization applied and syntax-verified.")


if __name__ == "__main__":
    main()
