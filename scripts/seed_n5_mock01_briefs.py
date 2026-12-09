#!/usr/bin/env python3
"""
scripts/seed_n5_mock01_briefs.py
Seeds validated Senior Item-Writing Researcher (作題担当研究員) pedagogical
diagram briefs for all 13 AI visual items in JLPT-N5-MOCK-01 into
data/listening_visual_briefs_v12.json using atomic cache writes.
"""

from pathlib import Path
import sys
from typing import Dict

try:
    from jlpt_brief_store import (
        VisualBriefRecord,
        load_briefs_cache,
        save_briefs_cache,
        validate_visual_brief,
    )
except ImportError:
    from scripts.jlpt_brief_store import (
        VisualBriefRecord,
        load_briefs_cache,
        save_briefs_cache,
        validate_visual_brief,
    )

BRIEFS_CACHE_PATH = Path("data/listening_visual_briefs_v12.json")

N5_MOCK01_BRIEFS: Dict[str, VisualBriefRecord] = {
    "four_panel:987cf8ac": {
        "model": "curated-researcher-v12",
        "archetype": "still_life",
        "translations": [
            "ballpoint pen and dictionary",
            "ballpoint pen and rubber eraser",
            "wooden pencil and dictionary",
            "wooden pencil and rubber eraser",
        ],
        "panels": [
            "a click ballpoint pen with pocket clip next to a thick closed hardcover dictionary book",
            "a click ballpoint pen with pocket clip next to a small rectangular block eraser",
            "a sharpened wooden pencil next to a thick closed hardcover dictionary book",
            "a sharpened wooden pencil next to a small rectangular block eraser",
        ],
    },
    "four_panel:42451d29": {
        "model": "curated-researcher-v12",
        "archetype": "action_scene",
        "translations": [
            "buying bottled drinks",
            "washing dishes",
            "lining up chairs",
            "cleaning the room",
        ],
        "panels": [
            "a simplified young man picking up two plain drink bottles from a simple shop shelf",
            "a simplified young man washing a round plate under a faucet at a kitchen sink",
            "a simplified young man lining up three simple wooden chairs neatly in a row",
            "a simplified young man sweeping a bare floor with a long wooden broom",
        ],
    },
    "four_panel:90eb2343": {
        "model": "curated-researcher-v12",
        "archetype": "still_life",
        "translations": [
            "eggs and bread",
            "bread and sugar",
            "eggs and milk",
            "milk and sugar",
        ],
        "panels": [
            "an open tray of oval eggs next to a sliced loaf of bread",
            "a sliced loaf of bread next to a round glass sugar bowl with a small spoon",
            "an open tray of oval eggs next to a tall gable-top milk carton",
            "a tall gable-top milk carton next to a round glass sugar bowl with a small spoon",
        ],
    },
    "four_panel:e4ebcd7f": {
        "model": "curated-researcher-v12",
        "archetype": "still_life",
        "translations": [
            "paper",
            "glass bottles",
            "food waste",
            "newspapers",
        ],
        "panels": [
            "a neat flat stack of plain blank loose paper sheets",
            "three empty tall glass bottles standing upright side by side",
            "a small open kitchen compost bin holding a banana peel and apple cores",
            "a thick bundle of folded newspapers tied neatly with string in a cross",
        ],
    },
    "four_panel:e43a4a6e": {
        "model": "curated-researcher-v12",
        "archetype": "action_scene",
        "translations": [
            "the train stopped",
            "woke up late",
            "took the wrong road",
            "the bus was late",
        ],
        "panels": [
            "a simplified commuter man standing beside a stopped train with closed doors on a plain platform",
            "a simplified young man sitting up startled in bed under a blanket beside a ringing alarm clock",
            "a simplified young man standing at a plain street corner looking puzzled at a blank unfolded map",
            "a simplified commuter man looking at his wristwatch while waiting alone beside a plain bus stop pole",
        ],
    },
    "four_panel:eb49d5d0": {
        "model": "curated-researcher-v12",
        "archetype": "still_life",
        "translations": [
            "meat",
            "vegetables",
            "fish",
            "bread",
        ],
        "panels": [
            "a cooked meat steak resting on a plain round dinner plate",
            "a round bowl filled with fresh leafy vegetable salad and tomato slices",
            "a whole grilled fish with tail and fin resting on a plain rectangular plate",
            "two thick slices of bread and a small bread roll on a plain round plate",
        ],
    },
    "four_panel:21789ad0": {
        "model": "curated-researcher-v12",
        "archetype": "still_life",
        "translations": [
            "white shirt size L",
            "blue shirt size L",
            "blue shirt size M",
            "white shirt size M",
        ],
        "panels": [
            "a folded pure white unshaded short-sleeve collared button shirt lying flat",
            "a folded solid dark grey shaded short-sleeve collared button shirt lying flat",
            "a folded solid dark grey shaded short-sleeve collared button shirt lying flat",
            "a folded pure white unshaded short-sleeve collared button shirt lying flat",
        ],
    },
    "four_panel:a23fc7b6": {
        "model": "curated-researcher-v12",
        "archetype": "action_scene",
        "translations": [
            "went on a trip with family",
            "went to child's school",
            "was sick herself",
            "child had a fever",
        ],
        "panels": [
            "a simplified mother father and small child walking together pulling wheeled travel suitcases",
            "a simplified mother walking with a small child carrying a backpack toward a plain school gate",
            "a simplified adult woman resting alone in bed under a blanket with a cold towel on her forehead",
            "a simplified mother kneeling beside a small child resting in bed with a cold towel on the child's forehead",
        ],
    },
    "single_speaker_arrow:cd53193a": {
        "model": "curated-researcher-v12",
        "archetype": "verbal_expression",
        "situation_en": "Leaving a friend's home after eating dinner",
        "active_speaker_role": "departing guest",
        "speaker_side": "left",
        "speaker_posture": "standing",
        "scene_prompt": (
            "a simplified departing guest standing by an open house front doorway wearing shoes "
            "and bowing politely, while a simplified host friend sits kneeling inside the hallway seeing them off"
        ),
    },
    "single_speaker_arrow:85ca8a64": {
        "model": "curated-researcher-v12",
        "archetype": "verbal_expression",
        "situation_en": "Leaving the office earlier than a colleague who is still working",
        "active_speaker_role": "departing office worker",
        "speaker_side": "left",
        "speaker_posture": "standing",
        "scene_prompt": (
            "a simplified office worker holding a briefcase standing by a plain office doorway turning to bow politely, "
            "while a simplified coworker sits at a desk typing on a desktop computer"
        ),
    },
    "single_speaker_arrow:bb671164": {
        "model": "curated-researcher-v12",
        "archetype": "verbal_expression",
        "situation_en": "Could not hear the teacher's explanation clearly in class",
        "active_speaker_role": "seated student",
        "speaker_side": "left",
        "speaker_posture": "seated",
        "scene_prompt": (
            "a simplified student seated at a plain classroom desk raising one hand politely with a puzzled look, "
            "while a simplified teacher stands facing the student holding an open book"
        ),
    },
    "single_speaker_arrow:77472cfd": {
        "model": "curated-researcher-v12",
        "archetype": "verbal_expression",
        "situation_en": "Saying goodbye when leaving a friend who has a cold",
        "active_speaker_role": "visiting friend",
        "speaker_side": "left",
        "speaker_posture": "standing",
        "scene_prompt": (
            "a simplified visiting friend holding a small bag standing by an open bedroom doorway waving gently goodbye, "
            "while a simplified sick friend sits resting in bed wrapped in a blanket wearing a face mask"
        ),
    },
    "single_speaker_arrow:a2b85879": {
        "model": "curated-researcher-v12",
        "archetype": "verbal_expression",
        "situation_en": "Asking a friend to borrow their pen",
        "active_speaker_role": "student asking to borrow a pen",
        "speaker_side": "left",
        "speaker_posture": "seated",
        "scene_prompt": (
            "two simplified students seated side by side at a plain study desk, "
            "the student on the left gesturing politely toward a pen lying beside the right student's notebook"
        ),
    },
}


def main() -> None:
    cache = load_briefs_cache(BRIEFS_CACHE_PATH)
    for key, brief in N5_MOCK01_BRIEFS.items():
        layout = key.split(":", 1)[0]
        if not validate_visual_brief(brief, layout):
            sys.exit(f"ERROR: Invalid brief schema for {key}")
        cache[key] = brief

    save_briefs_cache(BRIEFS_CACHE_PATH, cache)
    print(f"SEEDED: {len(N5_MOCK01_BRIEFS)} validated briefs for JLPT-N5-MOCK-01 (total cached: {len(cache)}).")


if __name__ == "__main__":
    main()
