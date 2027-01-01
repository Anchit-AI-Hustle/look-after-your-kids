# Privacy

This describes what the software does. It is not legal advice. Have the Digital Personal Data Protection Act 2023, its Rules, POCSO reporting duties and state school-safety rules reviewed before real families use it.

**Kept to a minimum.** No date of birth, only a year. No photographs, no face or voice data, no advertising or analytics. Medical notes are optional.

**Encryption.** Medical notes, contact numbers, reports, private check-ins, messages and evidence are encrypted with AES-GCM before they reach the database. The key, `APP_KEY`, is a Worker secret. Cloudflare also encrypts the disk. Losing `APP_KEY` makes that data unreadable for good.

**Passwords** are stretched in the browser and stored as a keyed hash. Sessions end after 14 days, child devices after 180.

**How long things stay.** Positions: 7 days. Read notifications: 90 days. Trips, attendance, pickups, messages, alerts, checked links, routine logs and journeys: 1 year. The audit log: 2 years. Reports have no automatic end, because how long a safeguarding record must be kept is a legal decision. A guardian can erase a child at any time. Reports sent to a school stay with the school after that, without the family being told.

**Consent.** Each purpose is a separate choice that a guardian can withdraw at any time, and every change is recorded. The app records that an adult *says* they are the parent. It does not verify it. Verified parental consent is required by the Act before children's data is processed, and is still to be connected.

# After a suspected breach

1. **Stop it.** Set the affected switch in `app/wrangler.jsonc` to `off` and deploy. To end every session and make all codes useless, replace `APP_KEY`, but export first: encrypted fields cannot be read afterwards.
2. **Keep evidence.** Save the Worker logs and the audit table. Do not delete anything.
3. **Work out who.** The audit table records who opened which child's record, and when.
4. **Tell people.** Inform affected guardians and the Data Protection Board of India without delay. The Rules set a detailed report within 72 hours. Confirm the current wording with counsel. CERT-In also requires certain incidents to be reported within 6 hours.
5. **If a child may be in danger, call 112 first.**
6. Fix the cause, add a test that would have caught it, write down what happened.

## Phone alerts, place search and the room listener

- A phone's alert address is kept only while that phone is signed in. Alerts carry no text.
- Place searches are kept for 30 days as an answer with a scrambled label, tied to no person, so the same search is not sent twice.
- The room listener keeps its room name and start time while it runs. Its "loud sound" and "movement" notices are kept like other safety alerts. Sound and pictures never leave the phone.
