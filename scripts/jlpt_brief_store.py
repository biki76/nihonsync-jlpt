#!/usr/bin/env python3
"""
scripts/jlpt_brief_store.py
Strictly typed, atomic brief cache and pending-item serializer for the
NihonSync JLPT Listening Visual Engine (v12.3).
"""

from dataclasses import asdict, dataclass
import json
import os
from pathlib import Path
from typing import Any, Dict, List, Literal, Mapping, TypedDict

LayoutKind = Literal["four_panel", "single_speaker_arrow", "none"]
ArchetypeKind = Literal["still_life", "action_scene", "verbal_expression"]


class VisualBriefRecord(TypedDict, total=False):
    model: str
    archetype: ArchetypeKind
    translations: List[str]
    panels: List[str]
    situation_en: str
    active_speaker_role: str
    speaker_side: Literal["left", "right"]
    speaker_posture: Literal["standing", "seated"]
    scene_prompt: str


@dataclass(frozen=True)
class PendingBriefPayload:
    brief_key: str
    exam: str
    q: int
    layout: LayoutKind
    prompt: str
    options: List[str]
    transcript: str


def validate_visual_brief(brief: Mapping[str, Any], layout: str) -> bool:
    """Validates required fields before accepting a Researcher brief into cache."""
    if not isinstance(brief, Mapping):
        return False
    if str(brief.get("model", "")).strip() in ("", "fallback"):
        return False
    if layout == "four_panel":
        panels = brief.get("panels")
        return (
            isinstance(panels, list)
            and len(panels) == 4
            and all(isinstance(p, str) and len(p.strip()) >= 4 for p in panels)
        )
    if layout == "single_speaker_arrow":
        scene = brief.get("scene_prompt")
        side = brief.get("speaker_side")
        posture = brief.get("speaker_posture")
        return (
            isinstance(scene, str)
            and len(scene.strip()) >= 8
            and side in ("left", "right")
            and posture in ("standing", "seated")
        )
    return False


def load_briefs_cache(cache_path: Path) -> Dict[str, VisualBriefRecord]:
    """Loads and validates cached briefs; isolates corrupt JSON without crashing."""
    if not cache_path.exists():
        return {}
    try:
        raw = json.loads(cache_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"  [WARN] Could not parse brief cache {cache_path}: {exc}")
        return {}
    if not isinstance(raw, dict):
        return {}
    valid: Dict[str, VisualBriefRecord] = {}
    for key, val in raw.items():
        if not isinstance(key, str) or ":" not in key or not isinstance(val, dict):
            continue
        layout = key.split(":", 1)[0]
        if validate_visual_brief(val, layout):
            valid[key] = val  # type: ignore[assignment]
    return valid


def save_briefs_cache(cache_path: Path, data: Mapping[str, VisualBriefRecord]) -> None:
    """Atomically writes brief cache via temp-file rename to prevent partial writes."""
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = cache_path.with_suffix(".json.tmp")
    serialized = json.dumps(dict(data), ensure_ascii=False, indent=2)
    tmp_path.write_text(serialized, encoding="utf-8")
    os.replace(tmp_path, cache_path)


def format_pending_record(
    *,
    brief_key: str,
    exam_code: str,
    question_seq: int,
    layout: LayoutKind,
    prompt_text: str,
    options: List[str],
    transcript_ja: str,
) -> str:
    """Serializes an uncached listening question into compact single-line JSON."""
    payload = PendingBriefPayload(
        brief_key=brief_key,
        exam=exam_code,
        q=question_seq,
        layout=layout,
        prompt=prompt_text,
        options=options,
        transcript=transcript_ja[:450],
    )
    return json.dumps(asdict(payload), ensure_ascii=False)
