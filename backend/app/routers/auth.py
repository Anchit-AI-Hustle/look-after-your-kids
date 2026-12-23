"""Authentication routes for Look After Your Kids."""

from fastapi import APIRouter, Depends, HTTPException, status

from ..auth import create_access_token, get_current_user, verify_password
from ..db import append_audit, get_connection
from ..schemas import LoginRequest

router = APIRouter(prefix="/api/auth", tags=["auth"])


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
