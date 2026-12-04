#!/usr/bin/env python3
"""Scans readable Acode/project paths for N5/N4 draft files, extracts zips, and prints schema."""

import json
import shutil
import sys
import zipfile
from collections import Counter
from pathlib import Path
from typing import List

STAGED_DIR = Path("data/staged_drafts")
CANDIDATE_DIRS = [
    Path("/public/nihonsync-jlpt/data/uploads"),
    Path("/public/nihonsync-jlpt"),
    Path("/public"),
    Path("/sdcard/Android/media/com.foxdebug.acodefree/nihonsync-jlpt"),
    Path("/sdcard/Android/media/com.foxdebug.acodefree"),
    Path("/sdcard/Android/media/com.foxdebug.acode/nihonsync-jlpt"),
    Path("/sdcard/Android/media/com.foxdebug.acode"),
]
SUPPORTED_EXTS = {".zip", ".json", ".pdf", ".md", ".txt"}


def is_readable_file(path: Path) -> bool:
    try:
        if not path.is_file():
            return False
        with path.open("rb") as fh:
            fh.read(4)
        return True
    except OSError:
        return False


def find_draft_files(extra_paths: List[str]) -> List[Path]:
    found: List[Path] = []
    seen = set()

    for raw in extra_paths:
        p = Path(raw)
        if is_readable_file(p):
            resolved = p.resolve()
            if resolved not in seen:
                seen.add(resolved)
                found.append(resolved)

    for folder in CANDIDATE_DIRS:
        if not folder.exists():
            continue
        try:
            for item in sorted(folder.iterdir()):
                if item.suffix.lower() not in SUPPORTED_EXTS:
                    continue
                name = item.name.lower()
                if folder.name != "uploads" and not any(
                    k in name for k in ("n5", "n4", "jlpt", "mock", "set")
                ):
                    continue
                if is_readable_file(item):
                    resolved = item.resolve()
                    if resolved not in seen:
                        seen.add(resolved)
                        found.append(resolved)
        except OSError:
            continue

    return found


def preview_file(path: Path, label: str) -> None:
    ext = path.suffix.lower()
    print(f"\n=== SAMPLE ({ext}): {label} ===")
    if ext == ".json":
        raw = path.read_text(encoding="utf-8", errors="replace")
        try:
            obj = json.loads(raw)
            if isinstance(obj, dict):
                print("TOP KEYS:", list(obj.keys()))
            elif isinstance(obj, list):
                print(f"JSON ARRAY LENGTH: {len(obj)}")
                if obj and isinstance(obj[0], dict):
                    print("ITEM[0] KEYS:", list(obj[0].keys()))
            print(json.dumps(obj, ensure_ascii=False, indent=2)[:1500])
        except json.JSONDecodeError as exc:
            print(f"JSON PARSE ERROR: {exc}")
            print(raw[:1200])
    elif ext in {".txt", ".md"}:
        print(path.read_text(encoding="utf-8", errors="replace")[:1500])
    elif ext == ".pdf":
        try:
            from pypdf import PdfReader

            reader = PdfReader(str(path))
            print(f"PDF PAGES: {len(reader.pages)}")
            text = "\n".join((reader.pages[i].extract_text() or "") for i in range(min(2, len(reader.pages))))
            print(text[:1500])
        except Exception as exc:
            print(f"PDF PREVIEW UNAVAILABLE: {exc}")


def inspect_zip(zip_path: Path) -> None:
    out_dir = STAGED_DIR / zip_path.stem
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    print(f"\n--- EXTRACTING ZIP: {zip_path} -> {out_dir}/ ---")
    with zipfile.ZipFile(zip_path, "r") as zf:
        zf.extractall(out_dir)

    files = sorted(p for p in out_dir.rglob("*") if p.is_file())
    counts = Counter(p.suffix.lower() or "(none)" for p in files)
    print(f"TOTAL FILES: {len(files)} | EXTENSIONS: {dict(counts)}")
    print("SAMPLE PATHS (first 30):")
    for p in files[:30]:
        print(" ", p.relative_to(out_dir))

    for ext in (".json", ".txt", ".md", ".pdf"):
        matches = [p for p in files if p.suffix.lower() == ext]
        if matches:
            preview_file(matches[0], str(matches[0].relative_to(out_dir)))


def main() -> None:
    targets = find_draft_files(sys.argv[1:])
    if not targets:
        print("NO READABLE N5/N4 DRAFT FILES FOUND.")
        print("Copy your draft .zip/.json/.pdf/.md files into:")
        print("  /public/nihonsync-jlpt/data/uploads/")
        print("Then re-run: python3 scripts/inspect_drafts.py")
        sys.exit(1)

    print(f"FOUND {len(targets)} DRAFT FILE(S):")
    for t in targets:
        print(f" - {t} ({t.stat().st_size:,} bytes)")

    for t in targets:
        if t.suffix.lower() == ".zip":
            inspect_zip(t)
        else:
            preview_file(t, t.name)


if __name__ == "__main__":
    main()
