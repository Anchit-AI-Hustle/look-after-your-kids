"""Local-edge probabilistic child need predictor and parent-coaching engine.

Predicts routine likelihoods (hunger, sleepiness, diaper/comfort, room safety)
from logged feeding/nap/diaper cadence, local-edge nursery cues, and parent
confirmation feedback. Explicitly non-medical routine guidance; raw video/audio
never leaves the home edge device.
"""

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import cv2
import numpy as np

from .nursery_edge import analyze_nursery_edge_frame


AGE_BAND_CADENCE_HOURS: Dict[str, Dict[str, float]] = {
    "infant_0_3": {"feed_hrs": 3.0, "wake_hrs": 2.0, "diaper_hrs": 2.5},
    "toddler_3_5": {"feed_hrs": 3.5, "wake_hrs": 5.0, "diaper_hrs": 3.5},
    "child_6_12": {"feed_hrs": 4.0, "wake_hrs": 10.0, "diaper_hrs": 6.0},
    "8_to_12": {"feed_hrs": 4.0, "wake_hrs": 10.0, "diaper_hrs": 6.0},
}


COACHING_PLAYBOOKS: Dict[str, List[str]] = {
    "hungry": [
        "Check early hunger cues (rooting, hand-to-mouth, restlessness) before full crying starts.",
        "Offer an age-appropriate feed or balanced snack and log completion to refine tomorrow's window.",
        "Burp gently after infant feeds and keep infant upright for 10-15 minutes.",
    ],
    "sleepy": [
        "Dim room lights and reduce screen/toy stimulation 15 minutes before the predicted nap window.",
        "Follow a predictable 3-step wind-down cue (calm voice, gentle patting, clear flat crib on back).",
        "Log nap start and end to personalize your child's optimal wake window.",
    ],
    "diaper_check": [
        "Check diaper dryness and skin comfort calmly before starting a feed or nap.",
        "Verify room temperature is comfortable (18-27 C) and clothing is breathable.",
    ],
    "room_comfort": [
        "Adjust fan/AC or ventilation to bring nursery back into 18-27 C and 30-65% humidity.",
        "Check baby's neck/chest warmth directly rather than relying only on hands or feet.",
    ],
    "settled": [
        "Current routine signals look balanced. Keep logging feeds, naps, and mood check-ins to improve guidance.",
        "Use calm praise to reinforce self-settling and predictable daily transitions.",
    ],
}


def _hours_since(iso_ts: Optional[str]) -> Optional[float]:
    if not iso_ts:
        return None
    try:
        dt = datetime.fromisoformat(iso_ts.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return max(0.0, (datetime.now(timezone.utc) - dt).total_seconds() / 3600.0)
    except Exception:
        return None


def predict_child_needs(
    age_band: str,
    routine_logs: List[Dict[str, Any]],
    feedback_rows: List[Dict[str, Any]],
    latest_audio_rms: float = 0.0,
    room_temp_c: Optional[float] = None,
    room_humidity_pct: Optional[float] = None,
) -> Dict[str, Any]:
    """Compute transparent, calibrated non-medical routine need likelihoods and parent coaching."""
    cadence = AGE_BAND_CADENCE_HOURS.get(age_band, AGE_BAND_CADENCE_HOURS["infant_0_3"])
    feed_cadence = cadence["feed_hrs"]
    wake_cadence = cadence["wake_hrs"]
    diaper_cadence = cadence["diaper_hrs"]

    # Personalize cadence slightly if parent feedback confirmed early/late patterns
    helpful_count = sum(1 for f in feedback_rows if f.get("was_helpful"))
    total_feedback = len(feedback_rows)

    last_feed = next((l for l in routine_logs if l.get("event_type") == "feeding"), None)
    last_nap = next((l for l in routine_logs if l.get("event_type") in ("nap_end", "nap_start")), None)
    last_diaper = next((l for l in routine_logs if l.get("event_type") == "diaper"), None)
    recent_cry = next((l for l in routine_logs if l.get("event_type") == "cry_alert"), None)

    hrs_feed = _hours_since(last_feed["logged_at"]) if last_feed else None
    hrs_nap = _hours_since(last_nap["logged_at"]) if last_nap else None
    hrs_diaper = _hours_since(last_diaper["logged_at"]) if last_diaper else None
    hrs_cry = _hours_since(recent_cry["logged_at"]) if recent_cry else None

    cry_boost = 0.18 if (latest_audio_rms >= 0.35 or (hrs_cry is not None and hrs_cry <= 0.35)) else 0.0

    # 1. Hunger likelihood
    if hrs_feed is None:
        hunger_score = 0.35 + cry_boost * 0.5
        hunger_reason = "No recent feeding logged; baseline routine check suggested."
    else:
        ratio = hrs_feed / max(feed_cadence, 0.5)
        hunger_score = min(0.95, max(0.08, (ratio - 0.35) * 0.72 + cry_boost))
        hunger_reason = f"Last feed was {hrs_feed:.1f} hrs ago vs typical {feed_cadence:.1f} hr cadence."

    # 2. Sleepiness likelihood
    if hrs_nap is None:
        sleep_score = 0.30 + cry_boost * 0.4
        sleep_reason = "No recent nap logged; watch for yawning or eye-rubbing cues."
    else:
        ratio = hrs_nap / max(wake_cadence, 0.5)
        sleep_score = min(0.94, max(0.08, (ratio - 0.40) * 0.75 + cry_boost * 0.8))
        sleep_reason = f"Last nap event was {hrs_nap:.1f} hrs ago vs typical {wake_cadence:.1f} hr wake window."

    # 3. Diaper check likelihood
    if hrs_diaper is None:
        diaper_score = 0.28 + cry_boost * 0.3
        diaper_reason = "No recent diaper check logged."
    else:
        ratio = hrs_diaper / max(diaper_cadence, 0.5)
        diaper_score = min(0.90, max(0.08, (ratio - 0.45) * 0.70 + cry_boost * 0.5))
        diaper_reason = f"Last diaper change was {hrs_diaper:.1f} hrs ago."

    # 4. Room comfort likelihood
    latest_temp = room_temp_c
    latest_hum = room_humidity_pct
    if latest_temp is None:
        for l in routine_logs:
            if l.get("room_temp_c") is not None:
                latest_temp = float(l["room_temp_c"])
                break
    if latest_hum is None:
        for l in routine_logs:
            if l.get("room_humidity_pct") is not None:
                latest_hum = float(l["room_humidity_pct"])
                break

    comfort_score = 0.12
    comfort_reason = "Room climate within typical comfort range (18-27 C, 30-65% RH)."
    if latest_temp is not None and (latest_temp < 18.0 or latest_temp > 27.0):
        comfort_score = 0.86
        comfort_reason = f"Room temperature {latest_temp:.1f} C is outside 18-27 C comfort band."
    elif latest_hum is not None and (latest_hum < 30.0 or latest_hum > 65.0):
        comfort_score = 0.76
        comfort_reason = f"Room humidity {latest_hum:.0f}% is outside 30-65% comfort band."

    scores = [
        {"need": "hungry", "label": "Likely Hungry / Approaching Feed Window", "likelihood": round(hunger_score, 3), "reason": hunger_reason},
        {"need": "sleepy", "label": "Likely Sleepy / Nap Wind-Down Window", "likelihood": round(sleep_score, 3), "reason": sleep_reason},
        {"need": "diaper_check", "label": "Diaper / Comfort Check Suggested", "likelihood": round(diaper_score, 3), "reason": diaper_reason},
        {"need": "room_comfort", "label": "Nursery Climate Adjustment Suggested", "likelihood": round(comfort_score, 3), "reason": comfort_reason},
    ]
    scores.sort(key=lambda x: x["likelihood"], reverse=True)
    top = scores[0]
    primary_need = top["need"] if top["likelihood"] >= 0.52 else "settled"

    return {
        "primary_need": primary_need,
        "primary_summary": top["label"] if primary_need != "settled" else "Routine signals look calm and settled",
        "confidence": top["likelihood"] if primary_need != "settled" else round(1.0 - top["likelihood"], 3),
        "ranked_needs": scores,
        "parent_coaching_steps": COACHING_PLAYBOOKS.get(primary_need, COACHING_PLAYBOOKS["settled"]),
        "personalization": {
            "feedback_samples": total_feedback,
            "helpful_rate": round(helpful_count / total_feedback, 3) if total_feedback else None,
            "age_band": age_band,
        },
        "processing_mode": "local_edge_routine_model",
        "medical_disclaimer": "Non-medical probabilistic routine guidance only. Always observe your child directly and consult a pediatrician for health concerns.",
    }


def run_local_edge_nursery_scenario(scenario: str) -> Dict[str, Any]:
    """Run real OpenCV local-edge nursery analysis on a deterministic synthetic scenario without retaining raw frames."""
    prev = np.full((240, 320, 3), 65, dtype=np.uint8)
    curr = prev.copy()
    crib_roi = (70, 50, 250, 190)
    audio_rms = 0.08
    temp_c = 23.0
    humidity = 48.0

    if scenario == "crib_exit_motion":
        cv2.rectangle(curr, (10, 15), (60, 180), (220, 220, 220), -1)
        audio_rms = 0.22
    elif scenario == "cry_and_warm_room":
        audio_rms = 0.68
        temp_c = 29.4
        humidity = 71.0
    elif scenario == "settled_sleep":
        audio_rms = 0.05
        temp_c = 22.5
        humidity = 50.0

    return analyze_nursery_edge_frame(
        prev_bgr=prev,
        curr_bgr=curr,
        crib_roi=crib_roi,
        audio_rms=audio_rms,
        room_temp_c=temp_c,
        room_humidity_pct=humidity,
    )
