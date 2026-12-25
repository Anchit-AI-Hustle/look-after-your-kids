"""Parent & Guardian portal API routes (row-level isolated to family_id)."""

import uuid
from datetime import datetime, timezone
from typing import Dict

from fastapi import APIRouter, Depends, HTTPException

from pydantic import BaseModel, Field

from ..adapters import EXTERNAL_ADAPTERS
from ..auth import require_roles
from ..child_need_predictor import predict_child_needs, run_local_edge_nursery_scenario
from ..db import append_audit, get_connection, utc_now
from ..schemas import (
    AlertActionRequest,
    BabyRoutineLogRequest,
    ChildCreateRequest,
    EmergencyContactCreateRequest,
    LocationPingRequest,
    PickupCreateRequest,
    RoomCameraCreateRequest,
    RoomHazardCueRequest,
    RoomShutterUpdateRequest,
    SafeZoneCreateRequest,
    SafeguardingSubmitRequest,
)
from ..security import generate_pickup_pin, haversine_meters

router = APIRouter(prefix="/api/parent", tags=["parent"])
parent_only = require_roles(["parent"])


def _verify_child_in_family(conn, child_id: str, family_id: str):
    row = conn.execute("SELECT * FROM children WHERE id = ?", (child_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Child not found")
    if row["family_id"] != family_id:
        raise HTTPException(status_code=403, detail="Cross-family access is strictly forbidden")
    return row


@router.get("/overview")
def overview(user: Dict = Depends(parent_only)):
    fid = user["family_id"]
    conn = get_connection()
    try:
        children = [dict(r) for r in conn.execute("SELECT * FROM children WHERE family_id = ? ORDER BY created_at", (fid,)).fetchall()]
        open_alerts = [dict(r) for r in conn.execute("SELECT * FROM alerts WHERE family_id = ? AND status != 'resolved' ORDER BY created_at DESC", (fid,)).fetchall()]
        return {
            "children": children,
            "active_alerts": open_alerts,
            "sos_count": sum(1 for a in open_alerts if a["alert_class"] == "child_sos"),
            "ai_risk_count": sum(1 for a in open_alerts if a["alert_class"] == "ai_sensor_risk"),
            "adapters": EXTERNAL_ADAPTERS,
        }
    finally:
        conn.close()


@router.get("/children")
def list_children(user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        rows = [dict(r) for r in conn.execute("SELECT * FROM children WHERE family_id = ? ORDER BY created_at", (user["family_id"],)).fetchall()]
        return {"children": rows}
    finally:
        conn.close()


@router.get("/children/{child_id}")
def get_child(child_id: str, user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        row = _verify_child_in_family(conn, child_id, user["family_id"])
        return dict(row)
    finally:
        conn.close()


@router.post("/children", status_code=201)
def add_child(body: ChildCreateRequest, user: Dict = Depends(parent_only)):
    if not body.dpdp_verifiable_parental_consent:
        raise HTTPException(
            status_code=400,
            detail="Verifiable parental consent (DPDP Act 2023 Section 9) is mandatory before creating a child profile",
        )
    conn = get_connection()
    try:
        cid = f"ch_{uuid.uuid4().hex[:8]}"
        now = utc_now()
        conn.execute(
            """
            INSERT INTO children
                (id, family_id, school_id, display_name, age_band, mode, dpdp_verifiable_parental_consent,
                 consent_granted_at, consent_method, medical_allergy_notes, current_status_text, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
            """,
            (
                cid,
                user["family_id"],
                body.school_id,
                body.display_name,
                body.age_band,
                body.mode,
                now,
                body.consent_method,
                body.medical_allergy_notes,
                "Sleeping peacefully in nursery" if body.mode == "baby_infant" else "At Home",
                now,
            ),
        )
        append_audit(conn, user["sub"], user["role"], "add_child_dpdp_consent", cid, {"age_band": body.age_band, "mode": body.mode}, family_id=user["family_id"])
        conn.commit()
        return {"id": cid, "dpdp_verifiable_parental_consent": True, "consent_granted_at": now}
    finally:
        conn.close()


@router.get("/baby/{child_id}")
def baby_nursery_hub(child_id: str, user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        child = _verify_child_in_family(conn, child_id, user["family_id"])
        logs = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM baby_routine_logs WHERE family_id = ? AND child_id = ? ORDER BY logged_at DESC LIMIT 20",
                (user["family_id"], child_id),
            ).fetchall()
        ]
        # Calm, probabilistic non-medical routine guidance
        last_feed = next((l for l in logs if l["event_type"] == "feeding"), None)
        nudge = "Log feeding, diaper, and nap events to enable routine window nudges (non-medical guidance)."
        if last_feed:
            try:
                elapsed_hrs = (datetime.now(timezone.utc) - datetime.fromisoformat(last_feed["logged_at"])).total_seconds() / 3600.0
                if elapsed_hrs >= 3.0:
                    nudge = f"Last logged feed was {elapsed_hrs:.1f} hrs ago: likely approaching next feeding window (non-medical routine nudge)."
                else:
                    nudge = f"Last logged feed was {elapsed_hrs:.1f} hrs ago: routine window looks settled."
            except Exception:
                pass
        return {
            "child": dict(child),
            "nursery_edge_status": "local_edge_only_raw_video_never_uploaded",
            "routine_logs": logs,
            "routine_nudge": nudge,
            "disclaimer": "Non-medical routine guidance only. Consult a pediatrician for health concerns.",
        }
    finally:
        conn.close()


@router.post("/baby/logs", status_code=201)
def log_baby_event(body: BabyRoutineLogRequest, user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        _verify_child_in_family(conn, body.child_id, user["family_id"])
        lid = f"bl_{uuid.uuid4().hex[:8]}"
        now = utc_now()
        conn.execute(
            """
            INSERT INTO baby_routine_logs
                (id, family_id, child_id, event_type, note, room_temp_c, room_humidity_pct, logged_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (lid, user["family_id"], body.child_id, body.event_type, body.note, body.room_temp_c, body.room_humidity_pct, now),
        )
        # Emit amber AI/sensor risk alert (never conflated with Child SOS) if cry/temp anomaly
        if body.event_type == "cry_alert" or (body.room_temp_c is not None and (body.room_temp_c < 18 or body.room_temp_c > 27)):
            aid = f"alt_{uuid.uuid4().hex[:8]}"
            conn.execute(
                """
                INSERT INTO alerts
                    (id, family_id, child_id, alert_class, priority, title, detail, status, created_at, updated_at)
                VALUES (?, ?, ?, 'ai_sensor_risk', 'amber', ?, ?, 'open', ?, ?)
                """,
                (
                    aid,
                    user["family_id"],
                    body.child_id,
                    "Nursery Local-Edge Alert",
                    body.note or f"Event: {body.event_type}",
                    now,
                    now,
                ),
            )
        conn.commit()
        return {"id": lid, "logged_at": now}
    finally:
        conn.close()


class NeedFeedbackRequest(BaseModel):
    confirmed_need: str = Field(pattern="^(hungry|sleepy|diaper_check|room_comfort|settled|false_alarm)$")
    was_helpful: bool = True
    note: str = Field(default="", max_length=240)


class EdgeSimulateRequest(BaseModel):
    scenario: str = Field(default="cry_and_warm_room", pattern="^(crib_exit_motion|cry_and_warm_room|settled_sleep)$")


@router.get("/baby/{child_id}/need-assessment")
def get_child_need_assessment(child_id: str, user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        child = _verify_child_in_family(conn, child_id, user["family_id"])
        logs = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM baby_routine_logs WHERE family_id = ? AND child_id = ? ORDER BY logged_at DESC LIMIT 30",
                (user["family_id"], child_id),
            ).fetchall()
        ]
        fb = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM parent_need_feedback WHERE family_id = ? AND child_id = ? ORDER BY created_at DESC LIMIT 30",
                (user["family_id"], child_id),
            ).fetchall()
        ]
        return predict_child_needs(age_band=child["age_band"], routine_logs=logs, feedback_rows=fb)
    finally:
        conn.close()


@router.post("/baby/{child_id}/edge-simulate")
def simulate_local_edge_nursery(child_id: str, body: EdgeSimulateRequest, user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        child = _verify_child_in_family(conn, child_id, user["family_id"])
        edge_result = run_local_edge_nursery_scenario(body.scenario)
        logs = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM baby_routine_logs WHERE family_id = ? AND child_id = ? ORDER BY logged_at DESC LIMIT 30",
                (user["family_id"], child_id),
            ).fetchall()
        ]
        fb = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM parent_need_feedback WHERE family_id = ? AND child_id = ? ORDER BY created_at DESC LIMIT 30",
                (user["family_id"], child_id),
            ).fetchall()
        ]
        audio_rms = 0.68 if body.scenario == "cry_and_warm_room" else (0.22 if body.scenario == "crib_exit_motion" else 0.05)
        temp_c = 29.4 if body.scenario == "cry_and_warm_room" else 23.0
        hum = 71.0 if body.scenario == "cry_and_warm_room" else 48.0
        assessment = predict_child_needs(
            age_band=child["age_band"],
            routine_logs=logs,
            feedback_rows=fb,
            latest_audio_rms=audio_rms,
            room_temp_c=temp_c,
            room_humidity_pct=hum,
        )
        return {"scenario": body.scenario, "edge_result": edge_result, "need_assessment": assessment}
    finally:
        conn.close()


@router.post("/baby/{child_id}/need-feedback", status_code=201)
def record_parent_need_feedback(child_id: str, body: NeedFeedbackRequest, user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        _verify_child_in_family(conn, child_id, user["family_id"])
        fid = f"fb_{uuid.uuid4().hex[:10]}"
        now = utc_now()
        conn.execute(
            """
            INSERT INTO parent_need_feedback (id, family_id, child_id, confirmed_need, was_helpful, note, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (fid, user["family_id"], child_id, body.confirmed_need, 1 if body.was_helpful else 0, body.note, now),
        )
        append_audit(
            conn,
            user["sub"],
            user["role"],
            "record_need_feedback",
            child_id,
            {"confirmed_need": body.confirmed_need, "was_helpful": body.was_helpful},
            family_id=user["family_id"],
        )
        conn.commit()
        return {"id": fid, "confirmed_need": body.confirmed_need, "was_helpful": body.was_helpful, "created_at": now}
    finally:
        conn.close()


@router.get("/safe-zones")
def list_safe_zones(user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        zones = [dict(r) for r in conn.execute("SELECT * FROM safe_zones WHERE family_id = ? ORDER BY created_at", (user["family_id"],)).fetchall()]
        pings = [dict(r) for r in conn.execute("SELECT * FROM location_pings WHERE family_id = ? ORDER BY recorded_at DESC LIMIT 20", (user["family_id"],)).fetchall()]
        return {"safe_zones": zones, "recent_pings": pings}
    finally:
        conn.close()


@router.post("/safe-zones", status_code=201)
def create_safe_zone(body: SafeZoneCreateRequest, user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        _verify_child_in_family(conn, body.child_id, user["family_id"])
        zid = f"sz_{uuid.uuid4().hex[:8]}"
        now = utc_now()
        conn.execute(
            "INSERT INTO safe_zones (id, family_id, child_id, label, lat, lon, radius_meters, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)",
            (zid, user["family_id"], body.child_id, body.label, body.lat, body.lon, body.radius_meters, now),
        )
        conn.commit()
        return {"id": zid, "label": body.label, "radius_meters": body.radius_meters}
    finally:
        conn.close()


@router.post("/location/ping", status_code=201)
def record_location_ping(body: LocationPingRequest, user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        child = _verify_child_in_family(conn, body.child_id, user["family_id"])
        zones = conn.execute(
            "SELECT * FROM safe_zones WHERE family_id = ? AND child_id = ? AND active = 1",
            (user["family_id"], body.child_id),
        ).fetchall()
        matched_label = None
        for z in zones:
            if haversine_meters(body.lat, body.lon, z["lat"], z["lon"]) <= z["radius_meters"]:
                matched_label = z["label"]
                break
        in_zone = matched_label is not None
        now = utc_now()
        pid = f"lp_{uuid.uuid4().hex[:8]}"
        conn.execute(
            """
            INSERT INTO location_pings
                (id, family_id, child_id, lat, lon, in_safe_zone, matched_zone_label, visible_to_child, recorded_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (pid, user["family_id"], body.child_id, body.lat, body.lon, 1 if in_zone else 0, matched_label, child["location_sharing_visible_to_child"], now),
        )
        if not in_zone and len(zones) > 0:
            aid = f"alt_{uuid.uuid4().hex[:8]}"
            conn.execute(
                """
                INSERT INTO alerts
                    (id, family_id, school_id, child_id, alert_class, priority, title, detail, status, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'ai_sensor_risk', 'amber', 'Outside Safe Zone', 'Latest authorized ping is outside configured safe zones.', 'open', ?, ?)
                """,
                (aid, user["family_id"], child["school_id"], body.child_id, now, now),
            )
        conn.commit()
        return {"id": pid, "in_safe_zone": in_zone, "matched_zone_label": matched_label, "visible_to_child": bool(child["location_sharing_visible_to_child"])}
    finally:
        conn.close()


@router.get("/pickups")
def list_pickups(user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        rows = [dict(r) for r in conn.execute("SELECT * FROM authorized_pickups WHERE family_id = ? ORDER BY created_at DESC", (user["family_id"],)).fetchall()]
        events = [dict(r) for r in conn.execute("SELECT * FROM pickup_events WHERE family_id = ? ORDER BY created_at DESC LIMIT 20", (user["family_id"],)).fetchall()]
        return {"authorized_pickups": rows, "pickup_events": events}
    finally:
        conn.close()


@router.post("/pickups", status_code=201)
def create_pickup(body: PickupCreateRequest, user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        child = _verify_child_in_family(conn, body.child_id, user["family_id"])
        pid = f"pk_{uuid.uuid4().hex[:8]}"
        pin = generate_pickup_pin()
        now = utc_now()
        conn.execute(
            """
            INSERT INTO authorized_pickups (id, family_id, school_id, child_id, person_name, relation, verification_pin, active, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
            """,
            (pid, user["family_id"], body.school_id or child["school_id"], body.child_id, body.person_name, body.relation, pin, now),
        )
        append_audit(conn, user["sub"], user["role"], "create_authorized_pickup", pid, {"person_name": body.person_name}, family_id=user["family_id"])
        conn.commit()
        return {"id": pid, "person_name": body.person_name, "verification_pin": pin}
    finally:
        conn.close()


@router.get("/alerts")
def list_alerts(user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        rows = [dict(r) for r in conn.execute("SELECT * FROM alerts WHERE family_id = ? ORDER BY created_at DESC", (user["family_id"],)).fetchall()]
        return {
            "child_sos_alerts": [a for a in rows if a["alert_class"] == "child_sos"],
            "ai_sensor_risk_alerts": [a for a in rows if a["alert_class"] == "ai_sensor_risk"],
        }
    finally:
        conn.close()


@router.post("/alerts/{alert_id}/action")
def act_on_alert(alert_id: str, body: AlertActionRequest, user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM alerts WHERE id = ?", (alert_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Alert not found")
        if row["family_id"] != user["family_id"]:
            raise HTTPException(status_code=403, detail="Cross-family alert access forbidden")
        now = utc_now()
        status_map = {"acknowledge": "acknowledged", "escalate": "escalated", "resolve": "resolved"}
        new_status = status_map[body.action]
        conn.execute(
            "UPDATE alerts SET status = ?, acknowledged_by = COALESCE(acknowledged_by, ?), resolved_by = ?, updated_at = ? WHERE id = ?",
            (new_status, user["sub"], user["sub"] if body.action == "resolve" else row["resolved_by"], now, alert_id),
        )
        append_audit(conn, user["sub"], user["role"], f"alert_{body.action}", alert_id, {"note": body.note}, family_id=user["family_id"])
        conn.commit()
        return {"id": alert_id, "status": new_status}
    finally:
        conn.close()


@router.get("/safeguarding")
def list_safeguarding(user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        rows = [dict(r) for r in conn.execute("SELECT * FROM safeguarding_cases WHERE family_id = ? ORDER BY created_at DESC", (user["family_id"],)).fetchall()]
        return {"cases": rows}
    finally:
        conn.close()


@router.post("/safeguarding", status_code=201)
def submit_safeguarding(body: SafeguardingSubmitRequest, user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        if not body.child_id:
            raise HTTPException(status_code=400, detail="child_id is required")
        child = _verify_child_in_family(conn, body.child_id, user["family_id"])
        sid = f"sg_{uuid.uuid4().hex[:8]}"
        now = utc_now()
        conn.execute(
            """
            INSERT INTO safeguarding_cases (id, family_id, school_id, child_id, submitted_by_role, category, description, status, created_at)
            VALUES (?, ?, ?, ?, 'parent', ?, ?, 'open', ?)
            """,
            (sid, user["family_id"], child["school_id"], body.child_id, body.category, body.description, now),
        )
        append_audit(conn, user["sub"], user["role"], "submit_safeguarding_case", sid, {"category": body.category}, family_id=user["family_id"], school_id=child["school_id"])
        conn.commit()
        return {"id": sid, "status": "open"}
    finally:
        conn.close()


@router.get("/wellbeing")
def list_wellbeing(user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        rows = [dict(r) for r in conn.execute("SELECT * FROM mood_checkins WHERE family_id = ? ORDER BY created_at DESC LIMIT 30", (user["family_id"],)).fetchall()]
        return {"checkins": rows, "note": "Voluntary non-diagnostic mood check-ins only."}
    finally:
        conn.close()


@router.get("/contacts")
def list_contacts(user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        rows = [dict(r) for r in conn.execute("SELECT * FROM emergency_contacts WHERE family_id = ? ORDER BY priority, created_at", (user["family_id"],)).fetchall()]
        return {"contacts": rows}
    finally:
        conn.close()


@router.post("/contacts", status_code=201)
def add_contact(body: EmergencyContactCreateRequest, user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        cid = f"ec_{uuid.uuid4().hex[:8]}"
        now = utc_now()
        conn.execute(
            "INSERT INTO emergency_contacts (id, family_id, priority, name, relation, phone, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (cid, user["family_id"], body.priority, body.name, body.relation, body.phone, now),
        )
        conn.commit()
        return {"id": cid}
    finally:
        conn.close()


@router.get("/transport")
def transport_status(user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        school_ids = [r["school_id"] for r in conn.execute("SELECT DISTINCT school_id FROM children WHERE family_id = ? AND school_id IS NOT NULL", (user["family_id"],)).fetchall()]
        buses = []
        if school_ids:
            q = ",".join("?" for _ in school_ids)
            buses = [dict(r) for r in conn.execute(f"SELECT * FROM school_buses WHERE school_id IN ({q})", school_ids).fetchall()]
        return {"buses": buses, "gps_adapter_status": "awaiting_authorized_credentials"}
    finally:
        conn.close()


@router.get("/history")
def audit_history(user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        rows = [dict(r) for r in conn.execute("SELECT * FROM audit_logs WHERE family_id = ? ORDER BY created_at DESC LIMIT 50", (user["family_id"],)).fetchall()]
        return {"audit_logs": rows}
    finally:
        conn.close()


@router.get("/rooms")
def list_room_cameras(user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        rows = [dict(r) for r in conn.execute("SELECT * FROM home_room_cameras WHERE family_id = ? ORDER BY created_at", (user["family_id"],)).fetchall()]
        return {"rooms": rows, "processing_mode": "local_edge_only_0kb_cloud_upload"}
    finally:
        conn.close()


@router.post("/rooms", status_code=201)
def add_room_camera(body: RoomCameraCreateRequest, user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        rid = f"rm_{uuid.uuid4().hex[:8]}"
        now = utc_now()
        conn.execute(
            "INSERT INTO home_room_cameras (id, family_id, name, monitored_zones, status_text, shutter_closed, local_edge_only, created_at) VALUES (?, ?, ?, ?, 'Edge Active - Clear', 0, 1, ?)",
            (rid, user["family_id"], body.name.strip(), body.monitored_zones.strip(), now),
        )
        append_audit(conn, user["sub"], user["role"], "add_room_camera", rid, {"name": body.name}, family_id=user["family_id"])
        conn.commit()
        return {"id": rid, "name": body.name.strip(), "local_edge_only": True}
    finally:
        conn.close()


@router.put("/rooms/{room_id}/shutter")
def update_room_shutter(room_id: str, body: RoomShutterUpdateRequest, user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM home_room_cameras WHERE id = ?", (room_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Room camera not found")
        if row["family_id"] != user["family_id"]:
            raise HTTPException(status_code=403, detail="Cross-family room camera access forbidden")
        conn.execute("UPDATE home_room_cameras SET shutter_closed = ? WHERE id = ?", (1 if body.shutter_closed else 0, room_id))
        append_audit(conn, user["sub"], user["role"], "toggle_room_shutter", room_id, {"shutter_closed": body.shutter_closed}, family_id=user["family_id"])
        conn.commit()
        return {"id": room_id, "shutter_closed": body.shutter_closed}
    finally:
        conn.close()


@router.post("/rooms/{room_id}/hazard-cue", status_code=201)
def emit_room_hazard_cue(room_id: str, body: RoomHazardCueRequest, user: Dict = Depends(parent_only)):
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM home_room_cameras WHERE id = ?", (room_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Room camera not found")
        if row["family_id"] != user["family_id"]:
            raise HTTPException(status_code=403, detail="Cross-family room camera access forbidden")
        child_id = body.child_id
        if not child_id:
            ch = conn.execute("SELECT id FROM children WHERE family_id = ? ORDER BY created_at LIMIT 1", (user["family_id"],)).fetchone()
            if not ch:
                raise HTTPException(status_code=400, detail="Create a child profile first")
            child_id = ch["id"]
        else:
            _verify_child_in_family(conn, child_id, user["family_id"])
        aid = f"alt_{uuid.uuid4().hex[:8]}"
        now = utc_now()
        conn.execute(
            "INSERT INTO alerts (id, family_id, child_id, alert_class, priority, title, detail, status, created_at, updated_at) VALUES (?, ?, ?, 'ai_sensor_risk', 'amber', ?, ?, 'open', ?, ?)",
            (aid, user["family_id"], child_id, f"Room Edge Cue: {row['name']}", body.detail, now, now),
        )
        append_audit(conn, user["sub"], user["role"], "room_edge_hazard_cue", aid, {"room_id": room_id}, family_id=user["family_id"])
        conn.commit()
        return {"alert_id": aid, "alert_class": "ai_sensor_risk", "priority": "amber"}
    finally:
        conn.close()


@router.get("/export")
def dpdp_export(user: Dict = Depends(parent_only)):
    fid = user["family_id"]
    conn = get_connection()
    try:
        return {
            "family_id": fid,
            "children": [dict(r) for r in conn.execute("SELECT * FROM children WHERE family_id = ?", (fid,)).fetchall()],
            "room_cameras": [dict(r) for r in conn.execute("SELECT * FROM home_room_cameras WHERE family_id = ?", (fid,)).fetchall()],
            "alerts": [dict(r) for r in conn.execute("SELECT * FROM alerts WHERE family_id = ?", (fid,)).fetchall()],
            "safe_zones": [dict(r) for r in conn.execute("SELECT * FROM safe_zones WHERE family_id = ?", (fid,)).fetchall()],
            "contacts": [dict(r) for r in conn.execute("SELECT * FROM emergency_contacts WHERE family_id = ?", (fid,)).fetchall()],
        }
    finally:
        conn.close()
