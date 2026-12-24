"""FastAPI entrypoint for Look After Your Kids."""

import os
import time
from collections import defaultdict, deque
from pathlib import Path
from typing import Deque, Dict

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from .db import init_db
from .routers import auth, child, parent, school

app = FastAPI(
    title="Look After Your Kids API",
    version="1.0.0",
    description="Family, baby/infant local-edge nursery, child safe space, and school transport safety platform with DPDP Act 2023 consent and strict row-level isolation.",
)

allowed_origins = [
    o.strip()
    for o in os.environ.get(
        "LAYK_CORS_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000,http://localhost:8001,http://127.0.0.1:8001,https://look-after-your-kids.anchit-tandon.com",
    ).split(",")
    if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

_RATE_BUCKETS: Dict[str, Deque[float]] = defaultdict(deque)
_RATE_LIMIT = int(os.environ.get("LAYK_RATE_LIMIT_PER_MIN", "180"))


@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    if request.url.path != "/health":
        ip = request.client.host if request.client else "local"
        now = time.time()
        bucket = _RATE_BUCKETS[ip]
        while bucket and now - bucket[0] > 60.0:
            bucket.popleft()
        if len(bucket) >= _RATE_LIMIT:
            return JSONResponse(status_code=429, content={"detail": "Rate limit exceeded"})
        bucket.append(now)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


@app.on_event("startup")
def on_startup() -> None:
    init_db()


@app.get("/health")
@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "service": "look-after-your-kids",
        "version": "1.0.0",
        "bus_gps_adapter_status": "awaiting_authorized_credentials",
        "nursery_edge_mode": "local_edge_only_raw_video_never_uploaded",
    }


app.include_router(auth.router)
app.include_router(parent.router)
app.include_router(child.router)
app.include_router(school.router)

web_dir = Path(__file__).resolve().parent.parent.parent / "web"
if web_dir.exists():
    app.mount("/", StaticFiles(directory=str(web_dir), html=True), name="web")
