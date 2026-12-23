"""Child Safe Space API routes (transparent, calm, zero covert tracking)."""

import uuid
from typing import Dict

from fastapi import APIRouter, Depends, HTTPException

from ..auth import require_roles
from ..db import append_audit, get_connection, utc_now
from ..schemas import ChildSosRequest, MoodCheckinRequest, SafeguardingSubmitRequest

router = APIRouter(prefix="/api/child", tags=["child"])
child_only = require_roles(["child"])

DIGITAL_SAFETY_QUESTS = [
    {"id": "q1", "title": "Spot a Fake Link", "tip": "Never click links promising free game coins or prizes. Ask a trusted adult first."},
    {"id": "q2", "title": "Handle Online Bullies", "tip": "Do not reply to mean messages. Take a screenshot, block the sender, and tell your parent or safeguarding teacher."},
    {"id": "q3", "title": "Keep Passwords Private", "tip": "Only share your password with your parents, never with friends or strangers online."},
]


@router.get("/home")
def child_home(user: Dict = Depends(child_only)):
    cid = user["linked_child_id"]
    fid = user["family_id"]
    conn = get_connection()
    try:
        child = conn.execute("SELECT id, display_name, age_band, current_status_text, location_sharing_visible_to_child FROM children WHERE id = ? AND family_id = ?", (cid, fid)).fetchone()
        if not child:
            raise HTTPException(status_code=404, detail="Child profile not found")
        contacts = [dict(r) for r in conn.execute("SELECT name, relation, phone FROM emergency_contacts WHERE family_id = ? ORDER BY priority", (fid,)).fetchall()]
        return {
            "child": dict(child),
            "transparent_sharing_notice": "Your parents can see your Safe Zone location status. Nothing is hidden.",
            "trusted_contacts": contacts,
        }
    finally:
        conn.close()


@router.post("/sos", status_code=201)
def trigger_child_sos(body: ChildSosRequest, user: Dict = Depends(child_only)):
    cid = user["linked_child_id"]
    fid = user["family_id"]
    sid = user["school_id"]
    conn = get_connection()
    try:
        aid = f"sos_{uuid.uuid4().hex[:8]}"
        now = utc_now()
        conn.execute(
            """
            INSERT INTO alerts
                (id, family_id, school_id, child_id, alert_class, priority, title, detail, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'child_sos', 'critical_red', 'CHILD SOS PRESSED', ?, 'open', ?, ?)
            """,
            (aid, fid, sid, cid, body.note, now, now),
        )
        append_audit(conn, user["sub"], "child", "child_sos_triggered", aid, {"child_id": cid}, family_id=fid, school_id=sid)
        conn.commit()
        return {"id": aid, "alert_class": "child_sos", "priority": "critical_red", "status": "open", "helpline": "1098"}
    finally:
        conn.close()


@router.post("/report", status_code=201)
def confidential_report(body: SafeguardingSubmitRequest, user: Dict = Depends(child_only)):
    cid = user["linked_child_id"]
    fid = user["family_id"]
    sid = user["school_id"]
    conn = get_connection()
    try:
        rid = f"sg_{uuid.uuid4().hex[:8]}"
        now = utc_now()
        conn.execute(
            """
            INSERT INTO safeguarding_cases (id, family_id, school_id, child_id, submitted_by_role, category, description, status, created_at)
            VALUES (?, ?, ?, ?, 'child', ?, ?, 'open', ?)
            """,
            (rid, fid, sid, cid, body.category, body.description, now),
        )
        append_audit(conn, user["sub"], "child", "child_confidential_report", rid, {"category": body.category}, family_id=fid, school_id=sid)
        conn.commit()
        return {"id": rid, "shared_with": "Parents and designated school Safeguarding Officer only"}
    finally:
        conn.close()


@router.post("/wellbeing", status_code=201)
def mood_checkin(body: MoodCheckinRequest, user: Dict = Depends(child_only)):
    cid = user["linked_child_id"]
    fid = user["family_id"]
    conn = get_connection()
    try:
        mid = f"md_{uuid.uuid4().hex[:8]}"
        now = utc_now()
        conn.execute(
            "INSERT INTO mood_checkins (id, family_id, child_id, mood_tag, note, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (mid, fid, cid, body.mood_tag, body.note, now),
        )
        conn.commit()
        return {"id": mid, "mood_tag": body.mood_tag, "note_policy": "Voluntary non-diagnostic check-in"}
    finally:
        conn.close()


@router.get("/digital-safety")
def digital_safety():
    return {"quests": DIGITAL_SAFETY_QUESTS}
