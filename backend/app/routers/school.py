"""School Admin & Transport Portal API routes (strictly scoped to school_id)."""

import uuid
from typing import Dict

from fastapi import APIRouter, Depends, HTTPException

from ..auth import require_roles
from ..db import append_audit, get_connection, utc_now
from ..schemas import AttendanceRecordRequest, PickupVerifyRequest

router = APIRouter(prefix="/api/school", tags=["school"])

school_staff = require_roles(["school_admin", "safeguarding_officer", "transport_operator"])
safeguarding_only = require_roles(["school_admin", "safeguarding_officer"])


@router.get("/overview")
def school_overview(user: Dict = Depends(school_staff)):
    sid = user["school_id"]
    conn = get_connection()
    try:
        students = conn.execute("SELECT COUNT(*) AS c FROM children WHERE school_id = ?", (sid,)).fetchone()["c"]
        buses = conn.execute("SELECT COUNT(*) AS c FROM school_buses WHERE school_id = ?", (sid,)).fetchone()["c"]
        mismatches = conn.execute(
            "SELECT COUNT(*) AS c FROM pickup_events WHERE school_id = ? AND result = 'mismatch_blocked'",
            (sid,),
        ).fetchone()["c"]
        return {
            "school_id": sid,
            "enrolled_students": students,
            "buses_registered": buses,
            "pickup_mismatches": mismatches,
            "bus_gps_adapter_status": "awaiting_authorized_credentials",
        }
    finally:
        conn.close()


@router.get("/students")
def list_students(user: Dict = Depends(school_staff)):
    sid = user["school_id"]
    conn = get_connection()
    try:
        rows = [
            dict(r)
            for r in conn.execute(
                "SELECT id, display_name, age_band, medical_allergy_notes, current_status_text FROM children WHERE school_id = ?",
                (sid,),
            ).fetchall()
        ]
        return {"students": rows}
    finally:
        conn.close()


@router.post("/attendance", status_code=201)
def record_attendance(body: AttendanceRecordRequest, user: Dict = Depends(school_staff)):
    sid = user["school_id"]
    conn = get_connection()
    try:
        child = conn.execute("SELECT * FROM children WHERE id = ?", (body.child_id,)).fetchone()
        if not child:
            raise HTTPException(status_code=404, detail="Student not found")
        if child["school_id"] != sid:
            raise HTTPException(status_code=403, detail="Cross-school access is strictly forbidden")
        aid = f"att_{uuid.uuid4().hex[:8]}"
        now = utc_now()
        conn.execute(
            "INSERT INTO school_attendance (id, school_id, child_id, event_type, recorded_by, recorded_at) VALUES (?, ?, ?, ?, ?, ?)",
            (aid, sid, body.child_id, body.event_type, user["sub"], now),
        )
        new_status = "Safe at School" if body.event_type == "check_in" else "Checked Out from School"
        conn.execute("UPDATE children SET current_status_text = ? WHERE id = ?", (new_status, body.child_id))
        conn.commit()
        return {"id": aid, "status": new_status}
    finally:
        conn.close()


@router.post("/pickup-gate/verify")
def verify_pickup_pin(body: PickupVerifyRequest, user: Dict = Depends(school_staff)):
    sid = user["school_id"]
    conn = get_connection()
    try:
        child = conn.execute("SELECT * FROM children WHERE id = ?", (body.child_id,)).fetchone()
        if not child:
            raise HTTPException(status_code=404, detail="Student not found")
        if child["school_id"] != sid:
            raise HTTPException(status_code=403, detail="Cross-school pickup verification is forbidden")

        match = conn.execute(
            "SELECT * FROM authorized_pickups WHERE child_id = ? AND verification_pin = ? AND active = 1",
            (body.child_id, body.entered_pin.strip()),
        ).fetchone()
        now = utc_now()
        eid = f"pke_{uuid.uuid4().hex[:8]}"
        if match:
            conn.execute(
                "INSERT INTO pickup_events (id, family_id, school_id, child_id, entered_pin, matched_person, result, verified_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 'approved', ?, ?)",
                (eid, child["family_id"], sid, body.child_id, body.entered_pin.strip(), match["person_name"], user["sub"], now),
            )
            append_audit(conn, user["sub"], user["role"], "pickup_approved", eid, {"person": match["person_name"]}, family_id=child["family_id"], school_id=sid)
            conn.commit()
            return {"approved": True, "matched_person": match["person_name"], "relation": match["relation"]}

        # Mismatch: block handover & send critical alert to parent
        conn.execute(
            "INSERT INTO pickup_events (id, family_id, school_id, child_id, entered_pin, matched_person, result, verified_by, created_at) VALUES (?, ?, ?, ?, ?, NULL, 'mismatch_blocked', ?, ?)",
            (eid, child["family_id"], sid, body.child_id, body.entered_pin.strip(), user["sub"], now),
        )
        aid = f"alt_{uuid.uuid4().hex[:8]}"
        conn.execute(
            """
            INSERT INTO alerts
                (id, family_id, school_id, child_id, alert_class, priority, title, detail, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'ai_sensor_risk', 'critical_red', 'Unverified Pickup Attempt Blocked', 'A gate PIN mismatch occurred and handover was blocked.', 'open', ?, ?)
            """,
            (aid, child["family_id"], sid, body.child_id, now, now),
        )
        append_audit(conn, user["sub"], user["role"], "pickup_mismatch_blocked", eid, {"child_id": body.child_id}, family_id=child["family_id"], school_id=sid)
        conn.commit()
        return {"approved": False, "result": "mismatch_blocked", "parent_alert_id": aid}
    finally:
        conn.close()


@router.get("/transport")
def school_transport(user: Dict = Depends(school_staff)):
    conn = get_connection()
    try:
        buses = [dict(r) for r in conn.execute("SELECT * FROM school_buses WHERE school_id = ?", (user["school_id"],)).fetchall()]
        return {"buses": buses, "gps_adapter_status": "awaiting_authorized_credentials"}
    finally:
        conn.close()


@router.get("/safeguarding")
def school_safeguarding_queue(user: Dict = Depends(safeguarding_only)):
    """Strictly restricted to school_admin / safeguarding_officer. transport_operator receives 403."""
    conn = get_connection()
    try:
        rows = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM safeguarding_cases WHERE school_id = ? ORDER BY created_at DESC",
                (user["school_id"],),
            ).fetchall()
        ]
        return {"cases": rows}
    finally:
        conn.close()


@router.get("/audit")
def school_audit(user: Dict = Depends(safeguarding_only)):
    conn = get_connection()
    try:
        rows = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM audit_logs WHERE school_id = ? ORDER BY created_at DESC LIMIT 50",
                (user["school_id"],),
            ).fetchall()
        ]
        return {"audit_logs": rows}
    finally:
        conn.close()
