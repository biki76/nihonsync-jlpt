#!/usr/bin/env python3
"""
scripts/apply_v12_4_horde_fix.py
Idempotently wires jlpt_horde_client.render_monochrome_panel_horde into
scripts/generate_jlpt_listening_visuals_v12.py using Python AST line bounds
and atomic temp-file replacement.
"""

import ast
import os
from pathlib import Path
import sys

TARGET = Path("scripts/generate_jlpt_listening_visuals_v12.py")
CLIENT_MODULE = Path("scripts/jlpt_horde_client.py")

DELEGATE_FN = (
    "def render_ai_panel_horde(\n"
    "    client: httpx.Client, scene_prompt: str, seed: int\n"
    ") -> Image.Image:\n"
    '    """Delegates AI Horde monochrome rendering to jlpt_horde_client (v12.4)."""\n'
    "    clean_scene = sanitize_positive_prompt(scene_prompt)[:240]\n"
    "    cfg = HordeConfig(api_key=HORDE_API_KEY, base_url=HORDE_BASE)\n"
    "    return render_monochrome_panel_horde(\n"
    "        client=client,\n"
    "        cfg=cfg,\n"
    "        scene_prompt=clean_scene,\n"
    "        positive_style=FLUX_POSITIVE_STYLE,\n"
    "        negative_prompt=PHOENIX_NEGATIVE_PROMPT,\n"
    "        seed=seed,\n"
    "    )\n"
)


def inject_client_import(src: str) -> str:
    if "render_monochrome_panel_horde" in src:
        print("  [OK] jlpt_horde_client import already present")
        return src

    anchor = 'BRIEFS_CACHE_PATH = Path("data/listening_visual_briefs_v12.json")'
    if anchor not in src:
        raise RuntimeError("Missing BRIEFS_CACHE_PATH anchor in target script.")

    imp_block = (
        anchor
        + "\n\ntry:\n"
        + "    from jlpt_horde_client import HordeConfig, render_monochrome_panel_horde\n"
        + "except ImportError:\n"
        + "    from scripts.jlpt_horde_client import HordeConfig, render_monochrome_panel_horde"
    )
    print("  [PATCHED] Imported jlpt_horde_client into v12")
    return src.replace(anchor, imp_block, 1)


def replace_function_by_ast(src: str, fn_name: str, replacement: str) -> str:
    tree = ast.parse(src)
    target_node = next(
        (
            node
            for node in tree.body
            if isinstance(node, ast.FunctionDef) and node.name == fn_name
        ),
        None,
    )
    if target_node is None or target_node.end_lineno is None:
        raise RuntimeError(f"Top-level function '{fn_name}' not found in {TARGET}.")

    lines = src.splitlines(keepends=True)
    before = "".join(lines[: target_node.lineno - 1])
    after = "".join(lines[target_node.end_lineno :])
    updated = before + replacement + after
    ast.parse(updated)  # Validate syntax before touching disk
    print(
        f"  [PATCHED] Replaced {fn_name}() (lines {target_node.lineno}-{target_node.end_lineno}) cleanly."
    )
    return updated


def atomic_write(path: Path, content: str) -> None:
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    tmp_path.write_text(content, encoding="utf-8")
    os.replace(tmp_path, path)


def main() -> None:
    if not TARGET.exists():
        sys.exit(f"ERROR: {TARGET} not found.")
    if not CLIENT_MODULE.exists():
        sys.exit(f"ERROR: {CLIENT_MODULE} not found.")

    src = TARGET.read_text(encoding="utf-8")
    src = inject_client_import(src)
    src = replace_function_by_ast(src, "render_ai_panel_horde", DELEGATE_FN)
    atomic_write(TARGET, src)
    print("SUCCESS: scripts/generate_jlpt_listening_visuals_v12.py upgraded to v12.4.")


if __name__ == "__main__":
    main()
