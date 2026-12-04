#!/usr/bin/env python3
"""
Applies P0 UI/UX & Accessibility Quick Wins to NihonSync while preserving
the original Warm Porcelain Washi / Pure Sumi / Hanko Vermilion palette.
Idempotent and anchor-verified: never silently corrupts mismatched files.
"""

from pathlib import Path
import re

ROOT = Path(".")


def patch_globals_css() -> None:
    p = ROOT / "src/app/globals.css"
    if not p.exists():
        print("[SKIP] src/app/globals.css not found")
        return

    text = p.read_text(encoding="utf-8")
    marker = "/* P0_QUICK_WINS_V1 */"
    if marker in text:
        print("[OK] src/app/globals.css already patched")
        return

    addition = """

/* P0_QUICK_WINS_V1 */
/* Tall-glyph line-height protection for Bangla, Hindi, Thai, and Vietnamese */
:root[lang="bn"],
:root[lang="hi"],
:root[lang="th"],
:root[lang="vi"] {
  line-height: 1.72;
}

/* Keep sticky exam top bar from overlapping jumped-to question headers */
.exam-question-anchor,
[id^="question-"] {
  scroll-margin-top: 84px;
}

/* Clean horizontal filter rail on mobile */
.no-scrollbar::-webkit-scrollbar {
  display: none;
}
.no-scrollbar {
  -ms-overflow-style: none;
  scrollbar-width: none;
}

/* WCAG 2.2 AA focus-visible outline using original Hanko Vermilion */
button:focus-visible,
a:focus-visible,
input:focus-visible,
select:focus-visible,
[role="radio"]:focus-visible {
  outline: 2px solid var(--accent-vermilion, #E04F33);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
"""
    p.write_text(text.rstrip() + addition, encoding="utf-8")
    print("[PATCHED] src/app/globals.css (original colors preserved)")


def patch_wcag_contrast_sweep() -> None:
    """
    Replaces sub-AA light-mode muted grays (#94A3B8, slate-400, zinc-400)
    with existing original --text-muted (#52525B, 6.9:1 on #FAF9F7).
    Leaves all dark:text-* tokens and brand/furigana colors untouched.
    """
    targets = list((ROOT / "src/app").rglob("*.tsx")) + list(
        (ROOT / "src/components").rglob("*.tsx")
    )
    pattern = re.compile(
        r"(?<!dark:)\btext-(?:\[#94A3B8\]|\[#94a3b8\]|slate-400|zinc-400)\b"
    )
    updated_files = 0
    total_hits = 0

    for fp in targets:
        orig = fp.read_text(encoding="utf-8")
        new_text, count = pattern.subn("text-[#52525B]", orig)
        if count > 0:
            fp.write_text(new_text, encoding="utf-8")
            updated_files += 1
            total_hits += count

    print(
        f"[PATCHED] WCAG muted contrast sweep: {total_hits} token(s) across {updated_files} file(s)"
    )


def patch_global_header() -> None:
    p = ROOT / "src/components/layout/GlobalHeader.tsx"
    if not p.exists():
        print("[SKIP] src/components/layout/GlobalHeader.tsx not found")
        return

    text = p.read_text(encoding="utf-8")
    orig = text

    # Ensure narrow mobile email subtitle never pushes right-side controls off-screen
    text = text.replace(
        '<div className="flex items-center gap-2.5">',
        '<div className="flex min-w-0 items-center gap-2.5">',
    )
    text = re.sub(
        r'className="text-xs text-\[#(?:71717A|64748B|52525B)\]"',
        'className="block max-w-[140px] truncate text-xs text-[#52525B] dark:text-[#A1A1AA] sm:max-w-[220px]"',
        text,
    )

    if text != orig:
        p.write_text(text, encoding="utf-8")
        print("[PATCHED] src/components/layout/GlobalHeader.tsx")
    else:
        print("[OK] src/components/layout/GlobalHeader.tsx already hardened")


def patch_paywall_modal() -> None:
    p = ROOT / "src/components/catalog/PaywallModal.tsx"
    if not p.exists():
        print("[SKIP] src/components/catalog/PaywallModal.tsx not found")
        return

    text = p.read_text(encoding="utf-8")
    orig = text

    # Ensure role="dialog", aria-modal, viewport scroll safety, Escape & Tab trap
    if "useEffect" not in text and "react" in text:
        text = re.sub(
            r'import\s+\{([^}]+)\}\s+from\s+"react";',
            lambda m: (
                m.group(0)
                if "useEffect" in m.group(1) and "useRef" in m.group(1)
                else f'import {{ {m.group(1).strip()}, useEffect, useRef }} from "react";'
            ),
            text,
            count=1,
        )
    elif "from \"react\"" not in text and "from 'react'" not in text:
        text = text.replace(
            '"use client";',
            '"use client";\n\nimport { useEffect, useRef } from "react";',
            1,
        )
    elif "useRef" not in text:
        text = text.replace("useEffect", "useEffect, useRef", 1)

    if "dialogRef" not in text and "if (!exam) return null;" in text:
        focus_block = """  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!exam) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const container = dialogRef.current;
    const focusables = container?.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    focusables?.[0]?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key === "Tab" && focusables && focusables.length > 0) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      prevFocus?.focus();
    };
  }, [exam, onClose]);

  if (!exam) return null;"""
        text = text.replace("  if (!exam) return null;", focus_block, 1)

    if 'ref={dialogRef}' not in text:
        if 'role="dialog"' in text:
            text = text.replace('role="dialog"', 'ref={dialogRef} role="dialog"', 1)
        else:
            text = re.sub(
                r'className="(relative[^"]*max-w-md[^"]*)"',
                r'ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="paywall-modal-title" className="max-h-[90dvh] overflow-y-auto \1"',
                text,
                count=1,
            )

    if 'id="paywall-modal-title"' not in text:
        text = text.replace("<h3 ", '<h3 id="paywall-modal-title" ', 1)

    if text != orig:
        p.write_text(text, encoding="utf-8")
        print("[PATCHED] src/components/catalog/PaywallModal.tsx (focus-trap + ARIA)")
    else:
        print("[OK] src/components/catalog/PaywallModal.tsx already hardened")


def patch_mock_test_catalog() -> None:
    p = ROOT / "src/components/catalog/MockTestCatalog.tsx"
    if not p.exists():
        print("[SKIP] src/components/catalog/MockTestCatalog.tsx not found")
        return

    text = p.read_text(encoding="utf-8")
    orig = text
    patched_level = False
    patched_filter = False

    # 1. Convert wrapped N5-N1 level container to 5-col single row on mobile
    if "grid-cols-5" not in text:
        # Match div wrapping LEVELS.map or ["N5", "N4"...].map
        level_pat = re.compile(
            r'(<div\s+className=")([^"]*flex[^"]*flex-wrap[^"]*)("\s*>\s*\n\s*\{(?:LEVELS|\[[^\]]*"N5"[^\]]*\])\.map)'
        )
        new_text, n = level_pat.subn(
            r'\1grid grid-cols-5 gap-1.5 sm:inline-flex sm:flex-wrap sm:gap-2\3',
            text,
            count=1,
        )
        if n > 0:
            text = new_text
            patched_level = True
    else:
        patched_level = True

    # 2. Convert tier/status filter pills row to clean single-line horizontal rail on mobile
    if "no-scrollbar" not in text:
        filter_pat = re.compile(
            r'(<div\s+className=")([^"]*flex[^"]*flex-wrap[^"]*)("\s*>\s*\n\s*\{(?:\[\s*\{\s*id:\s*"all"|FILTER|TIER|STATUS))'
        )
        new_text, n = filter_pat.subn(
            r'\1flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar sm:flex-wrap\3',
            text,
            count=1,
        )
        if n > 0:
            text = new_text
            patched_filter = True
    else:
        patched_filter = True

    if text != orig:
        p.write_text(text, encoding="utf-8")
        print(
            f"[PATCHED] src/components/catalog/MockTestCatalog.tsx "
            f"(5-col level bar={patched_level}, filter rail={patched_filter})"
        )
    else:
        if patched_level and patched_filter:
            print("[OK] src/components/catalog/MockTestCatalog.tsx already patched")
        else:
            print(
                "[MANUAL CHECK] MockTestCatalog.tsx filter/level container did not match regex."
            )
            lines = text.splitlines()
            for idx, line in enumerate(lines):
                if "N5" in line or "flex-wrap" in line or "Completed" in line:
                    start = max(0, idx - 2)
                    end = min(len(lines), idx + 4)
                    print(f"--- lines {start+1}..{end} ---")
                    for j in range(start, end):
                        print(f"{j+1:4d}: {lines[j]}")


def inspect_and_patch_exam_workspace() -> None:
    p = ROOT / "src/components/exam/ExamWorkspace.tsx"
    if not p.exists():
        print("[SKIP] src/components/exam/ExamWorkspace.tsx not found")
        return

    text = p.read_text(encoding="utf-8")
    if "MobileExamBottomBar" in text and "flushPendingAnswers" in text:
        print("[OK] src/components/exam/ExamWorkspace.tsx already wired for P0")
        return

    # Print exact signatures so we wire ExamWorkspace.tsx with 100% precision if custom
    has_save = "saveAnswer" in text
    has_submit = "submitCurrentSection" in text
    print(
        f"[DIAGNOSTIC] ExamWorkspace.tsx found (saveAnswer={has_save}, submitCurrentSection={has_submit})."
    )
    print(
        "[INFO] Printing key ExamWorkspace.tsx handler & sticky-bar lines for exact safe wiring:"
    )
    lines = text.splitlines()
    keywords = (
        "export function",
        "saveAnswer",
        "submitCurrentSection",
        "useState",
        "sticky top",
        "Palette",
        "Finish",
        "Next Section",
        "saveStatus",
    )
    shown = set()
    for idx, line in enumerate(lines):
        if any(k in line for k in keywords):
            for j in range(max(0, idx - 1), min(len(lines), idx + 3)):
                if j not in shown:
                    shown.add(j)
                    print(f"{j+1:4d}: {lines[j]}")


if __name__ == "__main__":
    patch_globals_css()
    patch_wcag_contrast_sweep()
    patch_global_header()
    patch_paywall_modal()
    patch_mock_test_catalog()
    inspect_and_patch_exam_workspace()
