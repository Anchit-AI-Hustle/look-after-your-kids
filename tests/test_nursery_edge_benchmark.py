"""Local-edge baby/infant nursery monitor synthetic benchmark."""

import sys
import unittest
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from app.nursery_edge import analyze_nursery_edge_frame


class TestNurseryEdgeBenchmark(unittest.TestCase):
    def test_local_edge_nursery_cues(self):
        h, w = 240, 320
        base = np.full((h, w, 3), 50, dtype=np.uint8)
        moved = base.copy()
        cv2.rectangle(moved, (20, 20), (80, 100), (220, 220, 220), -1)  # Outside crib ROI

        out_pos = analyze_nursery_edge_frame(
            base, moved, crib_roi=(100, 80, 260, 200), audio_rms=0.62, room_temp_c=29.5
        )
        self.assertFalse(out_pos["raw_media_uploaded"])
        cue_types = {c["cue_type"] for c in out_pos["cues"]}
        self.assertIn("crying_audio_cue", cue_types)
        self.assertIn("crib_boundary_motion", cue_types)
        self.assertIn("room_temperature_warning", cue_types)

        out_neg = analyze_nursery_edge_frame(
            base, base, crib_roi=(100, 80, 260, 200), audio_rms=0.05, room_temp_c=22.5, room_humidity_pct=48.0
        )
        self.assertEqual(len(out_neg["cues"]), 0)
        print(
            f"[LAYK_NURSERY_BENCHMARK] pos_latency_ms={out_pos['latency_ms']:.2f} "
            f"neg_latency_ms={out_neg['latency_ms']:.2f} pos_cues={len(out_pos['cues'])} neg_cues={len(out_neg['cues'])}"
        )


if __name__ == "__main__":
    unittest.main()
