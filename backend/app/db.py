"""SQLite WAL database layer with strict family_id and school_id row-level isolation."""

import hashlib
import json
import os
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = BASE_DIR / "data" / "look_after_your_kids.db"

_DB_LOCK = threading.Lock()


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_db_path() -> str:
    return os.environ.get("LAYK_DB_PATH", str(DEFAULT_DB_PATH))


def get_connection() -> sqlite3.Connection:
    db_path = get_db_path()
    Path(db_path).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path, timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    return conn


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS families (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS schools (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    bus_gps_adapter_status TEXT NOT NULL DEFAULT 'awaiting_authorized_credentials',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL,
    family_id TEXT,
    school_id TEXT,
    linked_child_id TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (family_id) REFERENCES families(id),
    FOREIGN KEY (school_id) REFERENCES schools(id)
);

CREATE TABLE IF NOT EXISTS children (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    school_id TEXT,
    display_name TEXT NOT NULL,
    age_band TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'child_school',
    dpdp_verifiable_parental_consent INTEGER NOT NULL DEFAULT 0,
    consent_granted_at TEXT,
    consent_method TEXT,
    medical_allergy_notes TEXT NOT NULL DEFAULT '',
    current_status_text TEXT NOT NULL DEFAULT 'At Home',
    location_sharing_visible_to_child INTEGER NOT NULL DEFAULT 1,
    screen_time_agreement TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
    FOREIGN KEY (school_id) REFERENCES schools(id)
);

CREATE INDEX IF NOT EXISTS idx_children_family ON children(family_id);
CREATE INDEX IF NOT EXISTS idx_children_school ON children(school_id);

CREATE TABLE IF NOT EXISTS baby_routine_logs (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    child_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    room_temp_c REAL,
    room_humidity_pct REAL,
    logged_at TEXT NOT NULL,
    FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
    FOREIGN KEY (child_id) REFERENCES children(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS safe_zones (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    child_id TEXT NOT NULL,
    label TEXT NOT NULL,
    lat REAL NOT NULL,
    lon REAL NOT NULL,
    radius_meters REAL NOT NULL DEFAULT 200.0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
    FOREIGN KEY (child_id) REFERENCES children(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS location_pings (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    child_id TEXT NOT NULL,
    lat REAL NOT NULL,
    lon REAL NOT NULL,
    in_safe_zone INTEGER NOT NULL DEFAULT 1,
    matched_zone_label TEXT,
    visible_to_child INTEGER NOT NULL DEFAULT 1,
    recorded_at TEXT NOT NULL,
    FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
    FOREIGN KEY (child_id) REFERENCES children(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS authorized_pickups (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    school_id TEXT,
    child_id TEXT NOT NULL,
    person_name TEXT NOT NULL,
    relation TEXT NOT NULL,
    verification_pin TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
    FOREIGN KEY (child_id) REFERENCES children(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS pickup_events (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    school_id TEXT NOT NULL,
    child_id TEXT NOT NULL,
    entered_pin TEXT NOT NULL,
    matched_person TEXT,
    result TEXT NOT NULL,
    verified_by TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alerts (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    school_id TEXT,
    child_id TEXT NOT NULL,
    alert_class TEXT NOT NULL,
    priority TEXT NOT NULL,
    title TEXT NOT NULL,
    detail TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    acknowledged_by TEXT,
    resolved_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
    FOREIGN KEY (child_id) REFERENCES children(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_alerts_family ON alerts(family_id, status);

CREATE TABLE IF NOT EXISTS safeguarding_cases (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    school_id TEXT,
    child_id TEXT NOT NULL,
    submitted_by_role TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL,
    FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
    FOREIGN KEY (child_id) REFERENCES children(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS mood_checkins (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    child_id TEXT NOT NULL,
    mood_tag TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
    FOREIGN KEY (child_id) REFERENCES children(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS emergency_contacts (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    priority INTEGER NOT NULL DEFAULT 1,
    name TEXT NOT NULL,
    relation TEXT NOT NULL,
    phone TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS school_attendance (
    id TEXT PRIMARY KEY,
    school_id TEXT NOT NULL,
    child_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    recorded_by TEXT NOT NULL,
    recorded_at TEXT NOT NULL,
    FOREIGN KEY (school_id) REFERENCES schools(id),
    FOREIGN KEY (child_id) REFERENCES children(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS school_buses (
    id TEXT PRIMARY KEY,
    school_id TEXT NOT NULL,
    route_name TEXT NOT NULL,
    vehicle_reg TEXT NOT NULL,
    driver_name TEXT NOT NULL,
    attendant_name TEXT NOT NULL,
    gps_adapter_status TEXT NOT NULL DEFAULT 'awaiting_authorized_credentials',
    status TEXT NOT NULL DEFAULT 'standby',
    updated_at TEXT NOT NULL,
    FOREIGN KEY (school_id) REFERENCES schools(id)
);

CREATE TABLE IF NOT EXISTS home_room_cameras (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    name TEXT NOT NULL,
    monitored_zones TEXT NOT NULL,
    status_text TEXT NOT NULL DEFAULT 'Edge Active - Clear',
    shutter_closed INTEGER NOT NULL DEFAULT 0,
    local_edge_only INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor_id TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    family_id TEXT,
    school_id TEXT,
    action TEXT NOT NULL,
    target_id TEXT,
    detail_json TEXT NOT NULL,
    prev_hash TEXT NOT NULL,
    entry_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS parent_need_feedback (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    child_id TEXT NOT NULL,
    confirmed_need TEXT NOT NULL,
    was_helpful INTEGER NOT NULL DEFAULT 1,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
    FOREIGN KEY (child_id) REFERENCES children(id) ON DELETE CASCADE
);
"""


def append_audit(
    conn: sqlite3.Connection,
    actor_id: str,
    actor_role: str,
    action: str,
    target_id: Optional[str],
    detail: Dict[str, Any],
    family_id: Optional[str] = None,
    school_id: Optional[str] = None,
) -> str:
    row = conn.execute(
        "SELECT entry_hash FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT 1"
    ).fetchone()
    prev_hash = row["entry_hash"] if row else "0" * 64
    created_at = utc_now()
    entry_id = f"aud_{uuid.uuid4().hex[:12]}"
    detail_json = json.dumps(detail, sort_keys=True)
    payload = f"{prev_hash}|{entry_id}|{actor_id}|{actor_role}|{action}|{target_id or ''}|{detail_json}|{created_at}"
    entry_hash = hashlib.sha256(payload.encode("utf-8")).hexdigest()
    conn.execute(
        """
        INSERT INTO audit_logs
            (id, actor_id, actor_role, family_id, school_id, action, target_id, detail_json, prev_hash, entry_hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (entry_id, actor_id, actor_role, family_id, school_id, action, target_id, detail_json, prev_hash, entry_hash, created_at),
    )
    return entry_id


def init_db() -> None:
    from .auth import hash_password

    with _DB_LOCK:
        conn = get_connection()
        try:
            conn.executescript(SCHEMA_SQL)
            now = utc_now()

            if conn.execute("SELECT COUNT(*) AS c FROM families").fetchone()["c"] == 0:
                conn.execute("INSERT INTO families (id, name, created_at) VALUES ('fam_alpha', 'Alpha Test Family', ?)", (now,))
                conn.execute("INSERT INTO families (id, name, created_at) VALUES ('fam_beta', 'Beta Isolated Family', ?)", (now,))

            if conn.execute("SELECT COUNT(*) AS c FROM schools").fetchone()["c"] == 0:
                conn.execute(
                    "INSERT INTO schools (id, name, city, bus_gps_adapter_status, created_at) VALUES ('sch_green', 'Greenfield Demo School', 'Noida', 'awaiting_authorized_credentials', ?)",
                    (now,),
                )
                conn.execute(
                    "INSERT INTO schools (id, name, city, bus_gps_adapter_status, created_at) VALUES ('sch_oak', 'Oakridge Isolated School', 'Gurugram', 'awaiting_authorized_credentials', ?)",
                    (now,),
                )

            if conn.execute("SELECT COUNT(*) AS c FROM children").fetchone()["c"] == 0:
                conn.execute(
                    """
                    INSERT INTO children
                        (id, family_id, school_id, display_name, age_band, mode, dpdp_verifiable_parental_consent, consent_granted_at, consent_method, medical_allergy_notes, current_status_text, created_at)
                    VALUES ('ch_baby_01', 'fam_alpha', NULL, 'Aarav (Infant)', 'infant_0_3', 'baby_infant', 1, ?, 'parent_otp_verified_sandbox', 'None provided', 'Sleeping peacefully in nursery (local-edge mode)', ?)
                    """,
                    (now, now),
                )
                conn.execute(
                    """
                    INSERT INTO children
                        (id, family_id, school_id, display_name, age_band, mode, dpdp_verifiable_parental_consent, consent_granted_at, consent_method, medical_allergy_notes, current_status_text, created_at)
                    VALUES ('ch_kid_01', 'fam_alpha', 'sch_green', 'Ananya', '8_to_12', 'child_school', 1, ?, 'parent_otp_verified_sandbox', 'Peanut sensitivity (guardian-supplied)', 'Safe at School', ?)
                    """,
                    (now, now),
                )
                conn.execute(
                    """
                    INSERT INTO children
                        (id, family_id, school_id, display_name, age_band, mode, dpdp_verifiable_parental_consent, consent_granted_at, consent_method, medical_allergy_notes, current_status_text, created_at)
                    VALUES ('ch_beta_01', 'fam_beta', 'sch_oak', 'Rohan (Beta)', '8_to_12', 'child_school', 1, ?, 'parent_otp_verified_sandbox', '', 'At Home', ?)
                    """,
                    (now, now),
                )

            if conn.execute("SELECT COUNT(*) AS c FROM users").fetchone()["c"] == 0:
                users = [
                    ("u_par_alpha", "parent@layk.local", "Parent Alpha", "LaykParent#2026!", "parent", "fam_alpha", None, None),
                    ("u_par_beta", "parent-beta@layk.local", "Parent Beta", "LaykBeta#2026!", "parent", "fam_beta", None, None),
                    ("u_child_alpha", "child@layk.local", "Ananya (Child Mode)", "LaykChild#2026!", "child", "fam_alpha", "sch_green", "ch_kid_01"),
                    ("u_sch_admin", "school@layk.local", "Greenfield Safeguarding Officer", "LaykSchool#2026!", "safeguarding_officer", None, "sch_green", None),
                    ("u_sch_trans", "transport@layk.local", "Greenfield Transport Operator", "LaykBus#2026!", "transport_operator", None, "sch_green", None),
                    ("u_sch_oak", "oak@layk.local", "Oakridge School Admin", "LaykOak#2026!", "school_admin", None, "sch_oak", None),
                ]
                for uid, email, name, pwd, role, fid, sid, cid in users:
                    conn.execute(
                        """
                        INSERT INTO users (id, email, full_name, password_hash, role, family_id, school_id, linked_child_id, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (uid, email, name, hash_password(pwd), role, fid, sid, cid, now),
                    )

            if conn.execute("SELECT COUNT(*) AS c FROM safe_zones").fetchone()["c"] == 0:
                conn.execute(
                    "INSERT INTO safe_zones (id, family_id, child_id, label, lat, lon, radius_meters, active, created_at) VALUES ('sz_home', 'fam_alpha', 'ch_kid_01', 'Home', 28.5355, 77.3910, 250.0, 1, ?)",
                    (now,),
                )
                conn.execute(
                    "INSERT INTO safe_zones (id, family_id, child_id, label, lat, lon, radius_meters, active, created_at) VALUES ('sz_school', 'fam_alpha', 'ch_kid_01', 'Greenfield Demo School', 28.5672, 77.3210, 300.0, 1, ?)",
                    (now,),
                )

            if conn.execute("SELECT COUNT(*) AS c FROM authorized_pickups").fetchone()["c"] == 0:
                conn.execute(
                    "INSERT INTO authorized_pickups (id, family_id, school_id, child_id, person_name, relation, verification_pin, active, created_at) VALUES ('pk_01', 'fam_alpha', 'sch_green', 'ch_kid_01', 'Parent Alpha', 'Mother/Father', '482910', 1, ?)",
                    (now,),
                )

            if conn.execute("SELECT COUNT(*) AS c FROM emergency_contacts").fetchone()["c"] == 0:
                conn.execute(
                    "INSERT INTO emergency_contacts (id, family_id, priority, name, relation, phone, created_at) VALUES ('ec_01', 'fam_alpha', 1, 'Parent Alpha', 'Guardian', '+91-90000-00001', ?)",
                    (now,),
                )
                conn.execute(
                    "INSERT INTO emergency_contacts (id, family_id, priority, name, relation, phone, created_at) VALUES ('ec_02', 'fam_alpha', 2, 'Childline India', 'National Helpline', '1098', ?)",
                    (now,),
                )

            if conn.execute("SELECT COUNT(*) AS c FROM school_buses").fetchone()["c"] == 0:
                conn.execute(
                    "INSERT INTO school_buses (id, school_id, route_name, vehicle_reg, driver_name, attendant_name, gps_adapter_status, status, updated_at) VALUES ('bus_04', 'sch_green', 'Route 4 - Noida Sec 50 to School', 'UP-16-DEMO-0404', 'Verified Driver Placeholder', 'Verified Attendant Placeholder', 'awaiting_authorized_credentials', 'standby', ?)",
                    (now,),
                )

            if conn.execute("SELECT COUNT(*) AS c FROM home_room_cameras").fetchone()["c"] == 0:
                rooms = [
                    ("rm_nursery", "fam_alpha", "Baby Nursery (Crib & Acoustic Edge)", "Crib Boundary + Cry-Band Audio + Room Temp", "ROI Clear - Calm Sleep"),
                    ("rm_living", "fam_alpha", "Living Room & Balcony Door", "Balcony Latch + Sharp Corner Proximity", "Balcony Door Closed - Safe"),
                    ("rm_stairs", "fam_alpha", "Staircase & Hallway Gate", "Upper Stair Gate + Unsupervised Approach", "Stair Gate Latched - Clear"),
                    ("rm_play", "fam_alpha", "Playroom & Study Zone", "Play Area Motion + Loud Impact Audio", "Normal Play Activity"),
                ]
                for rid, fid, rname, rzones, rstat in rooms:
                    conn.execute(
                        "INSERT INTO home_room_cameras (id, family_id, name, monitored_zones, status_text, shutter_closed, local_edge_only, created_at) VALUES (?, ?, ?, ?, ?, 0, 1, ?)",
                        (rid, fid, rname, rzones, rstat, now),
                    )

            conn.commit()
        finally:
            conn.close()
