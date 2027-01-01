# Look After Your Kids

A child safety app for families and schools. Guardians, children, caregivers, school staff and the service's administrators each get their own view, and the server decides on every request what that person may see.

It is separate from Make India Safe: its own code, database, accounts and rules. Neither product receives the other's data.

## What it does

- **Families**: child profiles, several guardians, caregivers with an end date, emergency contacts, approved pickup people, permissions, export and erasure.
- **SOS**: one press on the child's phone opens an emergency, tells guardians in the app and keeps reminding them until someone answers. A press made offline is sent when the phone reconnects.
- **Trips and safe zones**: expected arrival, off-route, long stop, lost signal and safe-zone notices, only while a trip is running and only with consent.
- **School**: verification, students, attendance, one-time pickup codes, bus boarding and hand-over, messages, missing-child steps.
- **Reports**: bullying, threats, violence and worries. The child chooses who hears them. A report sent only to school stays out of the family's lists, history and exports.
- **Everyday help**: daily care routines that learn a small child's rhythm from your notes, a room listener for a spare phone, wellbeing check-ins, online-safety lessons and a link checker.
- **Admin panel**: approve schools, write notices and guidance, switch optional modules off. It has no page or API that returns a child's record.

## Limits to know before you rely on it

- Alerts appear **inside the app**. Phone alerts for a closed app are built but switched off. No SMS, phone call or email is sent. The app shows phone numbers to tap.
- It does not contact the police or an ambulance. In India call **112**.
- Live location, file uploads on reports, camera events, phone alerts, place search and the room listener are built and tested, but switched off. See [docs/ACCESS.md](docs/ACCESS.md).
- No AI model runs in this product. Alerts come from written rules, each shown with its reason.

## Run it

Needs Node 22 or later.

```sh
cd app
npm ci
cp .dev.vars.example .dev.vars
npm run dev        # http://localhost:8787
npm test           # server rules and flows
npm run test:e2e   # real browser; first run: npx playwright install chromium
```

To sign up locally use the access code `LOCAL-ONLY`. All names in the tests are invented.

## The earlier version in this repository

`backend/` (FastAPI), `web/`, `mobile/` (Expo), `tests/` and `render.yaml` are an earlier, separate version of this product, kept as reference. They share no code or data with the app described above, which lives in `app/`. Do not use the earlier version with real families without a security review. How to run it:

```sh
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8001
```

## Documents

- [Architecture](docs/ARCHITECTURE.md)
- [Who can see what, and what is switched off](docs/ACCESS.md)
- [Privacy and what to do after a breach](docs/PRIVACY.md)
- [Deploying](docs/DEPLOY.md)
- [Engineering report](docs/REPORT.md)
- API: `/api/docs.json` on a running copy, generated from the same table that enforces access
