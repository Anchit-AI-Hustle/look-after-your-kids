# Look After Your Kids

Family, Baby/Infant (0-3 yrs local-edge nursery), Child Safe Space, and School Admin & Transport safety platform with strict row-level isolation, DPDP Act 2023 verifiable parental consent, and Expo React Native mobile scaffold.

## Structure
- `backend/`: FastAPI + SQLite WAL + local-edge OpenCV nursery helper + external bus GPS adapter stub
- `web/`: Responsive Desktop Web + Mobile Web PWA with 3 role-gated portals (Parent, Child Safe Space, School Portal)
- `mobile/`: Expo / React Native scaffold for iOS and Android
- `docs/`: DPDP Act 2023 & local-edge privacy documentation
- `tests/`: Cross-family/cross-school isolation tests, DPDP consent tests, pickup mismatch tests, and nursery edge benchmark

## Run Locally
```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8001
```
