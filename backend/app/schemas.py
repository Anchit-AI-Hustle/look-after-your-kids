"""Pydantic schemas for Look After Your Kids API."""

from typing import Optional
from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    email: str
    password: str


class PhonePinSignupRequest(BaseModel):
    phone: str = Field(min_length=10, max_length=20)
    pin: str = Field(pattern=r"^\d{4}$")
    full_name: str = Field(default="Family Member", min_length=1, max_length=120)
    role: str = Field(default="parent", pattern="^(parent|child|school_admin)$")


class PhonePinLoginRequest(BaseModel):
    phone: str = Field(min_length=10, max_length=20)
    pin: str = Field(pattern=r"^\d{4}$")


class ChildCreateRequest(BaseModel):
    display_name: str = Field(min_length=1, max_length=100)
    age_band: str = Field(pattern="^(infant_0_3|under_8|8_to_12|13_to_17)$")
    mode: str = Field(pattern="^(baby_infant|child_school)$")
    dpdp_verifiable_parental_consent: bool
    consent_method: str = "parent_verified_declaration"
    medical_allergy_notes: str = ""
    school_id: Optional[str] = None


class BabyRoutineLogRequest(BaseModel):
    child_id: str
    event_type: str = Field(pattern="^(feeding|diaper|nap_start|nap_end|cry_alert|room_env)$")
    note: str = ""
    room_temp_c: Optional[float] = None
    room_humidity_pct: Optional[float] = None


class SafeZoneCreateRequest(BaseModel):
    child_id: str
    label: str
    lat: float
    lon: float
    radius_meters: float = Field(default=200.0, ge=50.0, le=5000.0)


class LocationPingRequest(BaseModel):
    child_id: str
    lat: float
    lon: float


class PickupCreateRequest(BaseModel):
    child_id: str
    person_name: str
    relation: str
    school_id: Optional[str] = None


class PickupVerifyRequest(BaseModel):
    child_id: str
    entered_pin: str = Field(min_length=4, max_length=10)


class AlertActionRequest(BaseModel):
    action: str = Field(pattern="^(acknowledge|escalate|resolve)$")
    note: str = ""


class ChildSosRequest(BaseModel):
    note: str = "Child pressed One-Touch SOS button"


class SafeguardingSubmitRequest(BaseModel):
    child_id: Optional[str] = None
    category: str = Field(pattern="^(bullying|cyberbullying|threat|unsafe_link|abuse|other)$")
    description: str = Field(min_length=5, max_length=2000)


class MoodCheckinRequest(BaseModel):
    mood_tag: str = Field(pattern="^(happy|calm|tired|worried|sad|talk_to_adult)$")
    note: str = ""


class EmergencyContactCreateRequest(BaseModel):
    priority: int = Field(default=1, ge=1, le=10)
    name: str
    relation: str
    phone: str


class AttendanceRecordRequest(BaseModel):
    child_id: str
    event_type: str = Field(pattern="^(check_in|check_out)$")


class RoomCameraCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    monitored_zones: str = Field(default="Motion + Acoustic Local-Edge Check", max_length=240)


class RoomShutterUpdateRequest(BaseModel):
    shutter_closed: bool


class RoomHazardCueRequest(BaseModel):
    detail: str = Field(min_length=3, max_length=400)
    child_id: Optional[str] = None

