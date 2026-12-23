"""Local-edge baby/infant nursery monitor processing helpers.

Raw video and audio stay strictly on the home edge device; only structured
non-medical cue metadata (cry cue / crib-boundary motion / room temp alert)
is emitted when a threshold is crossed.
"""

import time
from typing import Dict, List, Optional, Tuple

import cv2
import numpy as np


def analyze_nursery_edge_frame(
    prev_bgr: np.ndarray,
    curr_bgr: np.ndarray,
    crib_roi: Tuple[int, int, int, int],
    audio_rms: float = 0.0,
    room_temp_c: Optional[float] = None,
    room_humidity_pct: Optional[float] = None,
) -> Dict[str, object]:
    """Process one local-edge frame + audio RMS energy without retaining raw media."""
    t0 = time.perf_counter()
    x1, y1, x2, y2 = crib_roi
    prev_gray = cv2.cvtColor(prev_bgr, cv2.COLOR_BGR2GRAY)
    curr_gray = cv2.cvtColor(curr_bgr, cv2.COLOR_BGR2GRAY)
    diff = cv2.absdiff(prev_gray, curr_gray)
    _, mask = cv2.threshold(diff, 25, 255, cv2.THRESH_BINARY)

    h, w = mask.shape
    roi_mask = np.zeros_like(mask)
    roi_mask[max(0, y1):min(h, y2), max(0, x1):min(w, x2)] = 255
    outside_mask = cv2.bitwise_and(mask, cv2.bitwise_not(roi_mask))
    outside_motion_ratio = float(np.count_nonzero(outside_mask)) / float(max(outside_mask.size, 1))

    cues: List[Dict[str, object]] = []
    if audio_rms >= 0.35:
        cues.append({
            "cue_type": "crying_audio_cue",
            "label": "Elevated nursery audio energy detected (check baby; non-medical alert)",
            "score": round(min(0.99, audio_rms), 3),
        })
    if outside_motion_ratio >= 0.02:
        cues.append({
            "cue_type": "crib_boundary_motion",
            "label": "Motion detected outside configured crib boundary ROI",
            "score": round(min(0.99, outside_motion_ratio * 10.0), 3),
        })
    if room_temp_c is not None and (room_temp_c < 18.0 or room_temp_c > 27.0):
        cues.append({
            "cue_type": "room_temperature_warning",
            "label": f"Room temperature {room_temp_c:.1f} C outside typical comfort range (18-27 C)",
            "score": 0.8,
        })
    if room_humidity_pct is not None and (room_humidity_pct < 30.0 or room_humidity_pct > 65.0):
        cues.append({
            "cue_type": "room_humidity_warning",
            "label": f"Room humidity {room_humidity_pct:.0f}% outside typical comfort range (30-65%)",
            "score": 0.75,
        })

    latency_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "processing_mode": "local_edge_only",
        "raw_media_uploaded": False,
        "latency_ms": round(latency_ms, 2),
        "outside_motion_ratio": round(outside_motion_ratio, 4),
        "cues": cues,
        "medical_disclaimer": "Non-medical routine guidance only. Always check your infant directly.",
    }
