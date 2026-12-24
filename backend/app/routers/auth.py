"""Authentication routes for Look After Your Kids."""

import re
import time
import uuid
from typing import Dict, List

from fastapi import APIRouter, Depends, HTTPException, status

from ..auth import create_access_token, get_current_user, hash_password, verify_password
from ..db import append_audit, get_connection, utc_now
from ..schemas import LoginRequest, PhonePinLoginRequest, PhonePinSignupRequest

router = APIRouter(prefix="/api/auth", tags=["auth"])

# Simple in-memory brute-force protection for 4-digit PIN attempts (5 failures -> 60s cooldown)
_FAILED_PIN_ATTEMPTS: Dict[str, List[float]] = {}
_PIN_MAX_ATTEMPTS = 5
_PIN_WINDOW_SEC = 60.0


def _check_pin_rate_limit(phone: str) -> None:
    now = time.time()
    recent = [t for t in _FAILED_PIN_ATTEMPTS.get(phone, []) if now - t < _PIN_WINDOW_SEC]
    _FAILED_PIN_ATTEMPTS[phone] = recent
    if len(recent) >= _PIN_MAX_ATTEMPTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many incorrect PIN attempts. Please wait 60 seconds and try again.",
        )


def _record_pin_failure(phone: str) -> None:
    _FAILED_PIN_ATTEMPTS.setdefault(phone, []).append(time.time())


def _clear_pin_failures(phone: str) -> None:
    _FAILED_PIN_ATTEMPTS.pop(phone, None)


def _normalize_phone(raw: str) -> str:
    digits = re.sub(r"\D+", "", raw or "")
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) != 10:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Enter a valid 10-digit mobile number",
        )
    return digits


@router.post("/phone-signup", status_code=201)
def phone_signup(body: PhonePinSignupRequest):
    phone = _normalize_phone(body.phone)
    synth_email = f"phone_{phone}@phone.local"
    conn = get_connection()
    try:
        existing = conn.execute("SELECT id FROM users WHERE lower(email) = lower(?)", (synth_email,)).fetchone()
        if existing:
            raise HTTPException(
                status_code=409,
                detail="This mobile number is already registered. Please sign in with your 4-digit PIN.",
            )
        uid = f"usr_{uuid.uuid4().hex[:10]}"
        full_name = body.full_name.strip() or f"User {phone[-4:]}"
        family_id = None
        school_id = None
        linked_child_id = None
        now = utc_now()
        if body.role == "parent":
            family_id = f"fam_{uuid.uuid4().hex[:8]}"
            conn.execute(
                "INSERT INTO families (id, name, created_at) VALUES (?, ?, ?)",
                (family_id, f"{full_name} Family", now),
            )
        elif body.role == "child":
            fam_row = conn.execute("SELECT id FROM families ORDER BY created_at ASC LIMIT 1").fetchone()
            if fam_row:
                family_id = fam_row["id"]
            else:
                family_id = f"fam_{uuid.uuid4().hex[:8]}"
                conn.execute(
                    "INSERT INTO families (id, name, created_at) VALUES (?, ?, ?)",
                    (family_id, f"{full_name} Family", now),
                )
            child_row = conn.execute("SELECT id, school_id FROM children WHERE family_id = ? LIMIT 1", (family_id,)).fetchone()
            linked_child_id = child_row["id"] if child_row else None
            school_id = child_row["school_id"] if child_row else None
        elif body.role in ("school_admin", "safeguarding_officer", "transport_operator"):
            sch_row = conn.execute("SELECT id FROM schools ORDER BY created_at ASC LIMIT 1").fetchone()
            if sch_row:
                school_id = sch_row["id"]
            else:
                school_id = f"sch_{uuid.uuid4().hex[:8]}"
                conn.execute(
                    "INSERT INTO schools (id, name, city, bus_gps_adapter_status, created_at) VALUES (?, ?, ?, 'awaiting_authorized_credentials', ?)",
                    (school_id, f"{full_name} School", "Noida", now),
                )

        conn.execute(
            """
            INSERT INTO users (id, email, full_name, password_hash, role, family_id, school_id, linked_child_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (uid, synth_email, full_name, hash_password(body.pin), body.role, family_id, school_id, linked_child_id, now),
        )
        append_audit(
            conn,
            uid,
            body.role,
            "phone_signup",
            uid,
            {"phone_last4": phone[-4:], "role": body.role},
            family_id=family_id,
            school_id=school_id,
        )
        conn.commit()
        token = create_access_token(
            user_id=uid,
            email=synth_email,
            role=body.role,
            family_id=family_id,
            school_id=school_id,
            linked_child_id=linked_child_id,
        )
        return {
            "access_token": token,
            "token_type": "bearer",
            "user": {
                "id": uid,
                "phone": phone,
                "email": synth_email,
                "full_name": full_name,
                "role": body.role,
                "family_id": family_id,
                "school_id": school_id,
                "linked_child_id": linked_child_id,
            },
        }
    finally:
        conn.close()


@router.post("/phone-login")
def phone_login(body: PhonePinLoginRequest):
    phone = _normalize_phone(body.phone)
    _check_pin_rate_limit(phone)
    synth_email = f"phone_{phone}@phone.local"
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM users WHERE lower(email) = lower(?)", (synth_email,)).fetchone()
        if not row:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="USER_NOT_FOUND")
        if not verify_password(body.pin, row["password_hash"]):
            _record_pin_failure(phone)
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Incorrect 4-digit PIN for this mobile number.")
        _clear_pin_failures(phone)
        token = create_access_token(
            user_id=row["id"],
            email=row["email"],
            role=row["role"],
            family_id=row["family_id"],
            school_id=row["school_id"],
            linked_child_id=row["linked_child_id"],
        )
        append_audit(
            conn,
            row["id"],
            row["role"],
            "phone_login",
            row["id"],
            {"phone_last4": phone[-4:]},
            family_id=row["family_id"],
            school_id=row["school_id"],
        )
        conn.commit()
        return {
            "access_token": token,
            "token_type": "bearer",
            "user": {
                "id": row["id"],
                "phone": phone,
                "email": row["email"],
                "full_name": row["full_name"],
                "role": row["role"],
                "family_id": row["family_id"],
                "school_id": row["school_id"],
                "linked_child_id": row["linked_child_id"],
            },
        }
    finally:
        conn.close()


@router.post("/login")
def login(body: LoginRequest):
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT * FROM users WHERE lower(email) = lower(?)",
            (body.email.strip(),),
        ).fetchone()
        if not row or not verify_password(body.password, row["password_hash"]):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
        token = create_access_token(
            user_id=row["id"],
            email=row["email"],
            role=row["role"],
            family_id=row["family_id"],
            school_id=row["school_id"],
            linked_child_id=row["linked_child_id"],
        )
        append_audit(
            conn,
            row["id"],
            row["role"],
            "login",
            row["id"],
            {"email": row["email"]},
            family_id=row["family_id"],
            school_id=row["school_id"],
        )
        conn.commit()
        return {
            "access_token": token,
            "token_type": "bearer",
            "user": {
                "id": row["id"],
                "email": row["email"],
                "full_name": row["full_name"],
                "role": row["role"],
                "family_id": row["family_id"],
                "school_id": row["school_id"],
                "linked_child_id": row["linked_child_id"],
            },
        }
    finally:
        conn.close()


@router.get("/me")
def me(user=Depends(get_current_user)):
    return user
