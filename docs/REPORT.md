# Engineering report

Look After Your Kids, 25 December 2026. Every result below was run on the code in this repository. All people in the tests are invented.

Labels: **COMPLETED AND VERIFIED**, **IMPLEMENTED BUT NOT FULLY VALIDATED**, **PARTIALLY IMPLEMENTED**, **BLOCKED**.

"Verified" here means verified in the real Workers runtime on a test machine. **This version is not live yet**, so nothing below has been verified in production.

| # | Item | Status |
| --- | --- | --- |
| 1 | Repository | `github.com/Anchit-AI-Hustle/look-after-your-kids`, public |
| 2 | Production URL | **BLOCKED.** `look-after-your-kids.anchit-tandon.com` serves the earlier version. This one waits for the owner's choice and a Cloudflare login |
| 3 | Modules | See the table below |
| 4 | Backend | **COMPLETED AND VERIFIED.** 129 routes, each with a declared access rule |
| 5 | Database | **COMPLETED AND VERIFIED** locally. SQLite in a Durable Object, 3 migrations. No restore from backup has been rehearsed |
| 6 | AI models | None. Alerts come from written rules that show their reason |
| 7 | AI evaluation | None done here, because no model runs here. The shared engine's own figures, not measured on children, are in `ARCHITECTURE.md` |
| 8 | Integrations | Camera events: **IMPLEMENTED BUT NOT FULLY VALIDATED**, tested with made-up events in the shared engine's format, off. Bus GPS: **BLOCKED**, needs a provider. SMS, calls, email, push: not built |
| 9 | Security | **IMPLEMENTED BUT NOT FULLY VALIDATED.** Every route is called as every kind of person in the tests. No outside penetration test |
| 10 | Privacy | **PARTIALLY IMPLEMENTED.** Encryption, consent, retention, export and erasure work. Verified parental consent and a legal review are missing |
| 11 | Tests | **COMPLETED AND VERIFIED.** Results below |
| 12 | CI | `.github/workflows/app.yml` runs on every pull request. The pull request shows its result |
| 13 | Deployment check | **BLOCKED** with item 2 |
| 14 | Commit | The commit that contains this file |
| 15 | Blockers | See the end |

## Modules

| Module | Status | Limit |
| --- | --- | --- |
| Accounts, two-step sign-in, recovery, invitations | COMPLETED AND VERIFIED | Email address cannot be changed or confirmed |
| Families, children, guardians, caregivers, contacts, pickup people | COMPLETED AND VERIFIED | |
| Child SOS | IMPLEMENTED BUT NOT FULLY VALIDATED | Reminders appear in the app only. Not tried on real phones |
| Trips, safe zones, live location | IMPLEMENTED BUT NOT FULLY VALIDATED | Off until approved. Tested with simulated positions. A web app cannot follow a phone whose screen is off |
| Parent dashboard, 16 modules | COMPLETED AND VERIFIED | |
| School dashboard, 12 modules | COMPLETED AND VERIFIED | |
| School transport | PARTIALLY IMPLEMENTED | Boarding, hand-over, delays and emergencies work. No live bus position |
| Bullying and abuse reports, safeguarding cases | COMPLETED AND VERIFIED | File uploads built, off until approved |
| Safety alerts | COMPLETED AND VERIFIED | Written rules, not AI |
| Digital safety | PARTIALLY IMPLEMENTED | Lessons, link checker, screen plan. The link checker uses patterns, not a threat list. No device screen-time data |
| Wellbeing check-ins and care routines | COMPLETED AND VERIFIED | Never infers a feeling |
| Admin panel | COMPLETED AND VERIFIED | Reaches no child's or family's record |

## Test results

| Check | Result |
| --- | --- |
| Rules, permissions, database and API flows (`npm test`) | 806 of 806 pass |
| Real browser flows (`npm run test:e2e`) | 15 of 15 pass |
| Screens at 390, 820 and 1440 px | 159 checked: no automatic WCAG 2.2 AA fault, no sideways scroll, no small tap target, no unexpected console error |
| Speed, local runtime, 6 requests at a time | `/api/pulse` p50 52 ms, p95 60 ms. `/api/me` p50 51 ms, p95 62 ms. 300 requests each, no errors |
| First page on a slow connection (1.6 Mbit/s, 150 ms delay) | 1.3 s |

Production speed is not measured. A person using a screen reader has not tried it.

An independent review found 34 faults before release. The server-side fixes are tested in `app/test/review.test.ts`; the ones in the child's app are covered in `app/e2e/app.spec.ts`.

## Before real families use it

1. The owner chooses which version runs on the domain, and signs in to Cloudflare for the deploy.
2. A legal review: Digital Personal Data Protection Act 2023, POCSO reporting duties, how long safeguarding records are kept.
3. Verified parental consent. Today an adult only states that they are the parent.
4. A way to reach people outside the app. Without SMS, calls or push, an SOS is missed if nobody opens the app.
5. Trials on real, low-cost Android phones and iPhones, on weak signal.
