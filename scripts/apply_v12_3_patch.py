#!/usr/bin/env python3
"""
scripts/apply_v12_3_patch.py
Idempotent, whitespace-resilient patcher upgrading generate_jlpt_listening_visuals_v12.py
to v12.3 (atomic brief cache, explicit AI Horde error logging, --plan-only, --export-pending).
"""

from pathlib import Path
import re
import sys

TARGET_FILE = Path("scripts/generate_jlpt_listening_visuals_v12.py")


def patch_imports_and_constants(src: str) -> str:
    if "BRIEFS_CACHE_PATH" in src:
        print("  [OK] Brief store import & BRIEFS_CACHE_PATH already present")
        return src

    anchor = 'CHECKPOINT_PATH = Path("data/listening_img_v12_checkpoint.json")'
    if anchor not in src:
        raise RuntimeError("Missing CHECKPOINT_PATH anchor in target script")

    addition = (
        anchor
        + '\nBRIEFS_CACHE_PATH = Path("data/listening_visual_briefs_v12.json")\n\n'
        + "try:\n"
        + "    from jlpt_brief_store import (\n"
        + "        format_pending_record,\n"
        + "        load_briefs_cache,\n"
        + "        save_briefs_cache,\n"
        + "        validate_visual_brief,\n"
        + "    )\n"
        + "except ImportError:\n"
        + "    from scripts.jlpt_brief_store import (\n"
        + "        format_pending_record,\n"
        + "        load_briefs_cache,\n"
        + "        save_briefs_cache,\n"
        + "        validate_visual_brief,\n"
        + "    )"
    )
    print("  [PATCHED] Added jlpt_brief_store import & BRIEFS_CACHE_PATH")
    return src.replace(anchor, addition, 1)


def patch_horde_text_logging(src: str) -> str:
    start_marker = "def plan_brief_via_horde_text("
    end_marker = "def render_ai_panel_horde("
    if start_marker not in src or end_marker not in src:
        raise RuntimeError("Missing plan_brief_via_horde_text function boundaries")

    s_idx = src.index(start_marker)
    e_idx = src.index(end_marker, s_idx)
    fn_body = src[s_idx:e_idx]

    if "[HORDE-TEXT HTTP" not in fn_body:
        fn_body, n_http = re.subn(
            r"([ \t]+)if r\.status_code >= 400:\s*\n([ \t]+)return None",
            r'\1if r.status_code >= 400:\n\2print(f"    [HORDE-TEXT HTTP {r.status_code}] {r.text[:140]}")\n\2return None',
            fn_body,
            count=1,
        )
        print(f"  [{'PATCHED' if n_http else 'WARN'}] AI Horde Text HTTP error logging (matches={n_http})")
    else:
        print("  [OK] AI Horde Text HTTP error logging already present")

    if "[HORDE-TEXT ERR]" not in fn_body:
        fn_body, n_exc = re.subn(
            r"([ \t]+)except Exception:\s*\n([ \t]+)return None",
            r'\1except Exception as exc:\n\2print(f"    [HORDE-TEXT ERR] {exc}")\n\2return None',
            fn_body,
            count=1,
        )
        print(f"  [{'PATCHED' if n_exc else 'WARN'}] AI Horde Text exception logging (matches={n_exc})")
    else:
        print("  [OK] AI Horde Text exception logging already present")

    return src[:s_idx] + fn_body + src[e_idx:]


def patch_cli_and_guards(src: str) -> str:
    if '"--plan-only"' not in src:
        src, n = re.subn(
            r'([ \t]+)(parser\.add_argument\("--cf-only"[^\n]+\n)',
            r'\1\2'
            r'\1parser.add_argument("--plan-only", action="store_true", help="Plan and cache Researcher briefs without rendering images")\n'
            r'\1parser.add_argument("--export-pending", action="store_true", help="Print uncached AI listening questions as JSON and exit")\n',
            src,
            count=1,
        )
        if not n:
            raise RuntimeError("Missing --cf-only CLI flag anchor")
        print("  [PATCHED] Added --plan-only and --export-pending CLI flags")
    else:
        print("  [OK] CLI flags already present")

    if "briefs_cache = load_briefs_cache(" not in src:
        src, n = re.subn(
            r"([ \t]+)(checkpoint = load_checkpoint\(\)\n)",
            r"\1\2\1briefs_cache = load_briefs_cache(BRIEFS_CACHE_PATH)\n",
            src,
            count=1,
        )
        if not n:
            raise RuntimeError("Missing checkpoint = load_checkpoint() anchor")
        print("  [PATCHED] Wired load_briefs_cache(BRIEFS_CACHE_PATH) in main()")

    if "not args.plan_only and not args.export_pending and use_vision_qa" not in src:
        src = re.sub(
            r"if not args\.dry_run and use_vision_qa:",
            "if not args.dry_run and not args.plan_only and not args.export_pending and use_vision_qa:",
            src,
            count=1,
        )
        print("  [PATCHED] Skipped Vision license check during planning/export")

    if "if (args.plan_only or args.export_pending) and not args.force:" not in src:
        src, n = re.subn(
            r"([ \t]+)if not args\.force and not args\.dry_run:\n",
            r'\1if (args.plan_only or args.export_pending) and not args.force:\n'
            r'\1    if q.get("image_url") == storage_path and checkpoint.get(q_id) == storage_path:\n'
            r'\1        continue\n'
            r'\1if not args.force and not args.dry_run and not args.plan_only and not args.export_pending:\n',
            src,
            count=1,
        )
        if not n:
            raise RuntimeError("Missing cache-skip guard in main()")
        print("  [PATCHED] Isolated read-only --plan-only / --export-pending from uploads")

    return src


def patch_tiers_with_brief_cache(src: str) -> str:
    m_t1 = re.search(
        r"^([ \t]+)# Tier 1: Deterministic Exact Programmatic Diagrams",
        src,
        flags=re.M,
    )
    if not m_t1:
        raise RuntimeError("Missing Tier 1 section anchor")

    m_dry = re.search(r"^([ \t]+)if args\.dry_run:\s*$", src[m_t1.start() :], flags=re.M)
    if not m_dry:
        raise RuntimeError("Missing Tier 2 'if args.dry_run:' anchor")

    t1_start = m_t1.start()
    dry_start = t1_start + m_dry.start()
    existing_slice = src[t1_start:dry_start]
    if "args.export_pending" in existing_slice:
        print("  [OK] Tier 1 & Tier 2 brief-cache routing already present")
        return src

    i1 = m_t1.group(1)
    i2 = m_dry.group(1)
    step = i2[len(i1) :] or "    "
    i3 = i2 + step
    i4 = i3 + step

    replacement = "\n".join([
        f"{i1}# Tier 1: Deterministic Exact Programmatic Diagrams (0 Neurons, 100% accurate)",
        f"{i1}prog_tag = None",
        f'{i1}if layout == "four_panel":',
        f"{i2}prog_tag, prog_panels = try_render_programmatic_four_panel(opt_texts)",
        f"{i2}if prog_tag and prog_panels:",
        f"{i3}if args.plan_only or args.export_pending:",
        f"{i4}continue",
        f'{i3}print(f"  [{{prog_tag}}] {{code}} Q{{seq_idx:02d}}: {{opt_texts}}")',
        f"{i3}if not args.dry_run:",
        f"{i4}sheet_img = compose_four_panel_sheet(prog_panels, normalize_ai=False)",
        "",
        f"{i1}# Tier 2: Researcher-Directed (Atomic Cached Briefs) + Vision-QA Diagrams",
        f"{i1}if sheet_img is None and args.programmatic_only:",
        f"{i2}continue",
        f"{i1}if sheet_img is None and prog_tag is None:",
        f'{i2}brief_key = f"{{layout}}:{{h8}}"',
        f"{i2}cached_brief = briefs_cache.get(brief_key)",
        "",
        f"{i2}if args.export_pending:",
        f"{i3}if cached_brief is None or args.force:",
        f'{i4}print("  PENDING_JSON " + format_pending_record(',
        f"{i4}    brief_key=brief_key,",
        f"{i4}    exam_code=code,",
        f"{i4}    question_seq=seq_idx,",
        f"{i4}    layout=layout,",
        f"{i4}    prompt_text=prompt_text,",
        f"{i4}    options=opt_texts,",
        f"{i4}    transcript_ja=transcript_ja,",
        f"{i4}))",
        f"{i4}processed_visuals += 1",
        f"{i4}if args.limit > 0 and processed_visuals >= args.limit:",
        f'{i4}    print(f"\\nReached --limit {{args.limit}}. Stopping cleanly.")',
        f"{i4}    return",
        f"{i3}continue",
        "",
        f"{i2}if cached_brief is not None and not (args.plan_only and args.force):",
        f"{i3}brief = cached_brief",
        f"{i2}else:",
        f"{i3}brief = plan_pedagogical_brief(",
        f'{i3}    http_client, ex["level"], code, seq_idx, layout, prompt_text, transcript_ja, opt_texts',
        f"{i3})",
        f'{i3}if brief.get("model") != "fallback" and validate_visual_brief(brief, layout):',
        f"{i4}briefs_cache[brief_key] = brief",
        f"{i4}save_briefs_cache(BRIEFS_CACHE_PATH, briefs_cache)",
        "",
        f'{i2}arch = brief.get("archetype", "action_scene")',
        f'{i2}if brief.get("model") == "fallback":',
        f'{i3}print(f"  [SKIP-LLM-FAIL] {{code}} Q{{seq_idx:02d}} — Director unavailable; refusing to upload generic fallback.")',
        f"{i3}continue",
        "",
        f"{i2}if args.plan_only:",
        f"{i3}print(f\"  [PLANNED->CACHED {{arch}}] {{code}} Q{{seq_idx:02d}} ({{brief.get('model')}}) -> {{brief_key}}\")",
        f"{i3}processed_visuals += 1",
        f"{i3}if args.limit > 0 and processed_visuals >= args.limit:",
        f'{i4}print(f"\\nReached --limit {{args.limit}}. Stopping cleanly.")',
        f"{i4}return",
        f"{i3}continue",
        "",
        "",
    ])
    print("  [PATCHED] Wired atomic brief cache, --plan-only, and --export-pending into main()")
    return src[:t1_start] + replacement + src[dry_start:]


def main() -> None:
    if not TARGET_FILE.exists():
        sys.exit(f"ERROR: {TARGET_FILE} not found.")
    src = TARGET_FILE.read_text(encoding="utf-8")
    src = patch_imports_and_constants(src)
    src = patch_horde_text_logging(src)
    src = patch_cli_and_guards(src)
    src = patch_tiers_with_brief_cache(src)
    TARGET_FILE.write_text(src, encoding="utf-8")
    print("SUCCESS: scripts/generate_jlpt_listening_visuals_v12.py upgraded to v12.3 cleanly.")


if __name__ == "__main__":
    main()
