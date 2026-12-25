# Architecture

One Cloudflare Worker serves the web app and passes `/api/*` to a single Durable Object, `Store`, which holds the whole SQLite database.

| Part | Where |
| --- | --- |
| Web app (React) | `app/src/` |
| Entry point, database object, timer | `app/worker/index.ts` |
| Access rules, router, shared writes | `app/worker/core.ts` |
| Tables | `app/worker/schema.ts` |
| Routes | `app/worker/routes/` |
| Offline shell | `app/public/sw.js` |

**Why one object.** Every write goes through one place, so "acknowledge once" and "a code works once" need no locking, and the object's own timer runs the escalations. The cost is a ceiling: it handles one request at a time. If the service outgrows it, split by family and by school. Those are already the boundaries in the data.

**Routes and rules.** Each route is declared with a policy (`guardian`, `carer`, `child`, `report`, `{ school: [...] }` and so on). The type system refuses a route without one. The same table produces `/api/docs.json` and drives `app/test/access.test.ts`, which calls every route as every kind of person.

**Time-based rules.** The timer runs `sweep`: SOS reminders, late arrivals, long stops, lost signal, expiry of old positions. It is planned again after every write.

**Database changes.** Add a new list at the end of `migrations` in `app/worker/schema.ts`. Never edit one that has shipped.

**Camera events.** `POST /api/integrations/vision-events` accepts events in the shared engine's `engine/v1` shape, signed with a key that belongs to one school. It takes no pictures or video. An event becomes an alert for staff to check. It never names a child or accuses anyone.
