# Look After Your Kids - DPDP Act 2023 & Local-Edge Privacy Architecture

## Hard Data Isolation
- Independent repository: `Anchit-AI-Hustle/look-after-your-kids`
- Independent database: SQLite WAL locally (`backend/data/look_after_your_kids.db`), PostgreSQL in production
- Independent auth tokens (`iss = "look-after-your-kids"`)
- Zero access for government agencies or public CCTV apps.

## DPDP Act 2023 Section 9 Safeguards
- Verifiable parental consent is mandatory (`400 Bad Request` if false) when creating any child profile.
- Transparent location sharing notice is visible to the child; no covert tracking.
- Data export endpoint (`/api/parent/export`) supports parent data portability requests.

## Local-Edge Nursery Mode (0-3 yrs)
- Video/audio analysis runs strictly on the home edge device (`local_edge_only`).
- Raw nursery video and audio are never uploaded to cloud servers.
- Feeding/diaper/nap nudges are explicitly labeled as non-medical routine guidance.

## Safeguarding & School Isolation
- Cross-family access returns `403 Forbidden`.
- Cross-school access returns `403 Forbidden`.
- `transport_operator` receives `403 Forbidden` on `/api/school/safeguarding`.
- Unverified pickup gate PIN mismatches automatically block handover and raise a critical alert to parents.
