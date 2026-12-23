"""Authentication and RBAC for Look After Your Kids (isolated issuer & secret)."""

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Dict, List, Optional

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

bearer_scheme = HTTPBearer(auto_error=False)
_RUNTIME_SECRET = os.environ.get("LAYK_SECRET_KEY") or secrets.token_urlsafe(32)
TOKEN_TTL_SECONDS = int(os.environ.get("LAYK_TOKEN_TTL_SECONDS", "28800"))


def hash_password(password: str, salt: Optional[str] = None) -> str:
    salt_hex = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), 120_000)
    return f"pbkdf2_sha256$120000${salt_hex}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algo, iters_s, salt_hex, expected_hex = stored_hash.split("$")
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), int(iters_s))
        return hmac.compare_digest(dk.hex(), expected_hex)
    except Exception:
        return False


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(val: str) -> bytes:
    return base64.urlsafe_b64decode(val + "=" * (-len(val) % 4))


def create_access_token(
    user_id: str,
    email: str,
    role: str,
    family_id: Optional[str] = None,
    school_id: Optional[str] = None,
    linked_child_id: Optional[str] = None,
) -> str:
    payload = {
        "sub": user_id,
        "email": email,
        "role": role,
        "family_id": family_id,
        "school_id": school_id,
        "linked_child_id": linked_child_id,
        "exp": int(time.time()) + TOKEN_TTL_SECONDS,
        "iss": "look-after-your-kids",
    }
    body = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(_RUNTIME_SECRET.encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest()
    return f"{body}.{_b64url_encode(sig)}"


def decode_access_token(token: str) -> Dict:
    try:
        body, sig_b64 = token.split(".", 1)
    except ValueError:
        raise HTTPException(status_code=401, detail="Malformed bearer token")
    expected = hmac.new(_RUNTIME_SECRET.encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest()
    if not hmac.compare_digest(_b64url_encode(expected), sig_b64):
        raise HTTPException(status_code=401, detail="Invalid token signature")
    payload = json.loads(_b64url_decode(body).decode("utf-8"))
    if payload.get("iss") != "look-after-your-kids":
        raise HTTPException(status_code=401, detail="Token issuer mismatch")
    if int(payload.get("exp", 0)) < int(time.time()):
        raise HTTPException(status_code=401, detail="Token expired")
    return payload


def get_current_user(credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme)) -> Dict:
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")
    return decode_access_token(credentials.credentials)


def require_roles(allowed_roles: List[str]):
    allowed = set(allowed_roles)

    def _checker(user: Dict = Depends(get_current_user)) -> Dict:
        if user.get("role") not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{user.get('role')}' is forbidden from this resource",
            )
        return user

    return _checker
