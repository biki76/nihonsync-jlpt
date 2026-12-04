#!/usr/bin/env python3
"""Locate readable JLPT_N5_COMPLETE_20_SETS.zip, extract, and inspect."""

import json
import shutil
import sys
import zipfile
from collections import Counter
from pathlib import Path
from typing import Optional

TARGET_ZIP = "JLPT_N5_COMPLETE_20_SETS.zip"
EXTRACT_DIR = Path("data/raw_n5_20sets")

SEARCH_DIRS = [
    Path("/public/nihonsync-jlpt"),
    Path("/public"),
    Path("/sdcard/Android/media/com.foxdebug.acodefree/nihonsync-jlpt"),
    Path("/storage/emulated/0/Android/media/com.foxdebug.acodefree/nihonsync-jlpt"),
    Path("/sdcard/Android/media/com.foxdebug.acodefree"),
    Path("/storage/emulated/0/Android/media/com.foxdebug.acodefree"),
    Path("/sdcard/Android/data/com.foxdebug.acodefree/files/nihonsync-jlpt"),
    Path("/sdcard/Android/data/com.foxdebug.acodefree/files"),
    Path("/sdcard/nihonsync-jlpt"),
    Path("/storage/emulated/0/nihonsync-jlpt"),
]


def can_read_zip(path: Path) -> bool:
    try:
        if not path.is_file():
            return False
        with path.open("rb") as fh:
            return fh.read(2) == b"PK"
    except OSError:
        return False


def locate_archive() -> Optional[Path]:
    if len(sys.argv) > 1:
        custom = Path(sys.argv[1])
        if can_read_zip(custom):
            return custom

    for d in SEARCH_DIRS:
        candidate = d / TARGET_ZIP
        if can_read_zip(candidate):
            return candidate

    fallback: list[Path] = []
    for d in SEARCH_DIRS:
        try:
            if not d.is_dir():
                continue
            for z in sorted(d.glob("*.zip")):
                if can_read_zip(z):
                    if "20" in z.name and "n5" in z.name.lower():
                        return z
                    fallback.append(z)
        except OSError:
            continue

    if fallback:
        fallback.sort(key=lambda p: p.stat().st_mtime, reverse=True)
        return fallback[0]
    return None


def main() -> None:
    archive = locate_archive()
    if archive is None:
        print(f"ERROR: No readable {TARGET_ZIP} found.")
        print("Checked /public/nihonsync-jlpt and Acode storage folders.")
        print("Files in /public/nihonsync-jlpt:")
        for p in sorted(Path(".").iterdir()):
            print(" ", p.name)
        sys.exit(1)

    if EXTRACT_DIR.exists():
        shutil.rmtree(EXTRACT_DIR)
    EXTRACT_DIR.mkdir(parents=True, exist_ok=True)

    print(f"FOUND READABLE ZIP: {archive}")
    print(f"EXTRACTING -> {EXTRACT_DIR}/")
    with zipfile.ZipFile(archive, "r") as zf:
        zf.extractall(EXTRACT_DIR)

    files = sorted(p for p in EXTRACT_DIR.rglob("*") if p.is_file())
    exts = Counter(p.suffix.lower() or "(none)" for p in files)
    print(f"\nTOTAL FILES: {len(files)}")
    print("EXTENSIONS:", dict(exts))

    top = sorted(p.name for p in EXTRACT_DIR.iterdir())
    print("\nTOP-LEVEL ENTRIES:", top[:30])

    print("\nSAMPLE PATHS (first 40):")
    for p in files[:40]:
        print(" ", p.relative_to(EXTRACT_DIR))

    metas = sorted(EXTRACT_DIR.rglob("SET_METADATA.json"))
    jsons = sorted(p for p in files if p.suffix.lower() == ".json")
    print(f"\nJSON COUNT: {len(jsons)} | SET_METADATA.json: {len(metas)}")

    sample_json = metas[0] if metas else (jsons[0] if jsons else None)
    if sample_json:
        print(f"\n=== SAMPLE JSON: {sample_json.relative_to(EXTRACT_DIR)} ===")
        raw = sample_json.read_text(encoding="utf-8", errors="replace")
        try:
            obj = json.loads(raw)
            if isinstance(obj, dict):
                print("TOP KEYS:", list(obj.keys()))
            print(json.dumps(obj, ensure_ascii=False, indent=2)[:2000])
        except json.JSONDecodeError:
            print(raw[:2000])

    drafts = sorted(EXTRACT_DIR.rglob("LISTENING_DRAFT.txt"))
    texts = [p for p in files if p.suffix.lower() in {".txt", ".md"}]
    sample_txt = drafts[0] if drafts else (texts[0] if texts else None)
    if sample_txt:
        print(f"\n=== SAMPLE TEXT: {sample_txt.relative_to(EXTRACT_DIR)} ===")
        print(sample_txt.read_text(encoding="utf-8", errors="replace")[:1400])

    pdfs = [p for p in files if p.suffix.lower() == ".pdf"]
    if pdfs:
        print(f"\nPDF COUNT: {len(pdfs)}")
        try:
            from pypdf import PdfReader
            exam_pdfs = [p for p in pdfs if "exam" in p.name.lower()]
            target_pdf = exam_pdfs[0] if exam_pdfs else pdfs[0]
            reader = PdfReader(str(target_pdf))
            print(f"SAMPLE PDF: {target_pdf.relative_to(EXTRACT_DIR)} ({len(reader.pages)} pages)")
            for idx in range(min(2, len(reader.pages))):
                print(f"--- Page {idx + 1} ---")
                print((reader.pages[idx].extract_text() or "")[:700])
        except Exception as exc:
            print("PDF preview skipped:", exc)


if __name__ == "__main__":
    main()
