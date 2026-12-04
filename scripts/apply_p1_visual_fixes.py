#!/usr/bin/env python3
"""
Fixes the 3 screenshot visual issues while keeping original Warm Porcelain Washi
/ Pure Sumi / Hanko Vermilion colors intact:
  1. Replace non-compiling dark:bg-[#E04F33]/12 with solid dark:bg-[#241614]
     (fixes invisible white 'NihonSync Pro' heading in Dark Mode)
  2. Fix 'NOT PASSED (不合格)' mid-word kanji wrap on narrow mobile screens
  3. Update 'Official Scorecard' -> 'Practice Scorecard' + practice estimate note
"""

from pathlib import Path

ROOT = Path(".")


def sweep_dark_tint_bug() -> None:
    targets = list((ROOT / "src").rglob("*.tsx"))
    fixed = 0
    for fp in targets:
        text = fp.read_text(encoding="utf-8")
        if "dark:bg-[#E04F33]/12" in text:
            fp.write_text(
                text.replace("dark:bg-[#E04F33]/12", "dark:bg-[#241614]"),
                encoding="utf-8",
            )
            print(f"  [PATCHED] {fp} (dark:bg-[#E04F33]/12 -> dark:bg-[#241614])")
            fixed += 1
    if fixed == 0:
        print("  [OK] No dark:bg-[#E04F33]/12 tokens remaining")


def patch_results_page() -> None:
    p = ROOT / "src/app/attempts/[attemptId]/results/page.tsx"
    if not p.exists():
        print(f"  [SKIP] {p} not found")
        return

    text = p.read_text(encoding="utf-8")
    orig = text

    # 1. Practice Scorecard header label
    text = text.replace(
        "{exam.exam_code} • Official Scorecard",
        "{exam.exam_code} • Practice Scorecard",
    )

    # 2. Prevent mid-word wrap on (不合格) / (合格) on 360px mobile
    old_h1 = """                <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold tracking-tight text-[#18181B] dark:text-[#F4F4F5]">
                  {passed ? (
                    <>
                      <CheckCircle2 className="h-6 w-6 text-emerald-600" />
                      <span>PASSED (合格)</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="h-6 w-6 text-[#E04F33]" />
                      <span>NOT PASSED (不合格)</span>
                    </>
                  )}
                </h1>"""

    new_h1 = """                <h1 className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xl font-extrabold tracking-tight text-[#18181B] dark:text-[#F4F4F5] sm:text-2xl">
                  {passed ? (
                    <>
                      <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 sm:h-6 sm:w-6" />
                      <span>PASSED</span>
                      <span className="whitespace-nowrap font-jp">(合格)</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="h-5 w-5 shrink-0 text-[#E04F33] sm:h-6 sm:w-6" />
                      <span>NOT PASSED</span>
                      <span className="whitespace-nowrap font-jp">(不合格)</span>
                    </>
                  )}
                </h1>"""

    if old_h1 in text:
        text = text.replace(old_h1, new_h1, 1)

    # 3. Practice score estimate note in Sectional Breakdown card
    old_desc = "The vertical marker on each bar indicates the official JLPT minimum required score."
    new_desc = (
        "The vertical marker shows the official JLPT minimum pass mark. "
        "Scores are simulated practice estimates (not official IRT equated scores)."
    )
    if old_desc in text:
        text = text.replace(old_desc, new_desc, 1)

    if text != orig:
        p.write_text(text, encoding="utf-8")
        print(f"  [PATCHED] {p} (Practice Scorecard + nowrap kanji + disclaimer)")
    else:
        print(f"  [OK] {p} already updated")


if __name__ == "__main__":
    sweep_dark_tint_bug()
    patch_results_page()
    print("\nALL P1 & VISUAL FIXES APPLIED.")
