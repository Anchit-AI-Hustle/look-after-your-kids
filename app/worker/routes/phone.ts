import { z } from 'zod';
import { audit, caregiversOf, Fail, featureOff, guardiansOf, MINUTE, raise, route, throttle, type Ctx } from '../core';
import { keepPhone, pushAddress, pushKey, ring } from '../push';

// ---- phone alerts when the app is closed ------------------------------------------------------------------------
const alertsOn = (x: Ctx) => { if (x.env.PHONE_ALERTS !== 'on') throw featureOff('Phone alerts'); };
route('GET', '/account/push', 'adult', 'Are phone alerts on for this device, and the key a browser needs to turn them on', async (x) => {
  if (x.env.PHONE_ALERTS !== 'on') return { on: false, key: null };
  return { on: !!x.db.get('SELECT 1 x FROM push_subs WHERE session_id = ?', x.actor.sid), key: await pushKey(x.db, x.vault) };
});
route('POST', '/account/push', 'adult', 'Turn on phone alerts for this device', z.object({ endpoint: z.string().max(1000).refine(pushAddress, 'This browser’s alert service is not one we know.') }), (x) => { alertsOn(x); keepPhone(x.db, x.now, x.actor.id, x.actor.sid, x.body.endpoint); });
route('DELETE', '/account/push', 'adult', 'Turn off phone alerts for this device', (x) => { x.db.run('DELETE FROM push_subs WHERE session_id = ?', x.actor.sid); });
route('POST', '/account/push/test', 'adult', 'Send a test alert to this device', async (x) => {
  alertsOn(x); throttle(x.db, x.now, 'pushtest:' + x.actor.id, 5, 10 * MINUTE);
  if (!await ring(x, [x.actor.id], x.actor.sid)) throw new Fail(409, 'not_sent', 'The alert did not go out. Turn phone alerts off and on again on this device.');
});

// ---- finding a place by name --------------------------------------------------------------------------------------
// OpenStreetMap's free search allows one request a second for the whole service, asks apps to keep answers, and forbids search-as-you-type.
route('GET', '/children/:childId/places', 'guardian', 'Find a place in India by name, for a safe zone', async (x) => {
  if (x.env.PLACE_SEARCH !== 'on') throw featureOff('Place search');
  const q = (x.q.q ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (q.length < 3 || q.length > 100) throw new Fail(400, 'invalid', 'Type at least 3 letters of a place, road or landmark.');
  const id = await x.vault.mac('place', q), kept = x.db.get('SELECT found FROM places WHERE q_mac = ?', id);
  if (kept) return JSON.parse(kept.found);
  throttle(x.db, x.now, 'places:' + x.actor.id, 20, 10 * MINUTE);
  if (x.db.get("SELECT 1 x FROM attempts WHERE bucket = 'places' AND at > ?", x.now - 1100)) throw new Fail(429, 'slow_down', 'The map search is busy. Try again in a second.');
  x.db.run("INSERT INTO attempts VALUES ('places', ?)", x.now);
  const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ q, format: 'jsonv2', limit: '5', countrycodes: 'in', 'accept-language': 'en' });
  const rows: any = await x.net(url, { headers: { 'User-Agent': 'LookAfterYourKids/1.0 (safe-zone place search)' }, signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!Array.isArray(rows)) throw new Fail(409, 'map_down', 'The map search is not answering. Tap the map instead, or try again in a minute.');
  const found = rows.map((r) => ({ name: String(r.display_name).slice(0, 200), lat: Number(r.lat), lng: Number(r.lon) })).filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));
  x.db.run('INSERT OR REPLACE INTO places VALUES (?, ?, ?)', id, JSON.stringify(found), x.now);
  return found;
});

// ---- room listener: a spare phone near a small child. Sound and picture never leave that phone; only "it was loud" does ----
const roomOn = (x: Ctx) => { if (x.env.ROOM_MONITOR !== 'on') throw featureOff('The room listener'); };
const watching = (x: Ctx) => x.db.get('SELECT room, movement, by_name, started_at, seen_at FROM room_watch WHERE child_id = ?', x.child.id);
route('GET', '/children/:childId/room', 'carer', 'Is a room listener running', (x) => watching(x) ?? { room: null });
route('POST', '/children/:childId/room/start', 'carer', 'Start the room listener on this device', z.object({ room: z.string().trim().min(1).max(40), movement: z.boolean() }), (x) => {
  roomOn(x); x.db.run('INSERT OR REPLACE INTO room_watch VALUES (?, ?, ?, ?, ?, ?)', x.child.id, x.body.room, x.body.movement ? 1 : 0, x.actor.name, x.now, x.now); audit(x, 'room.started', { child: x.child.id, detail: x.body.room });
});
route('POST', '/children/:childId/room/beat', 'carer', 'The room listener is still running', (x) => { roomOn(x); const r = watching(x); if (r) x.db.run('UPDATE room_watch SET seen_at = ? WHERE child_id = ?', x.now, x.child.id); return { running: !!r }; });
route('POST', '/children/:childId/room/cue', 'carer', 'The room listener noticed a loud sound or a movement', z.object({ kind: z.enum(['sound', 'movement']) }), (x) => {
  roomOn(x); const r = watching(x), loud = x.body.kind === 'sound';
  if (!r) throw new Fail(409, 'not_running', 'The room listener is not running.');
  raise(x.db, x.now, { child: x.child.id, rule: 'room_' + x.body.kind, severity: 'urgent', title: `${loud ? 'Loud sound' : 'Movement'}: ${r.room}`, detail: `The spare phone noticed ${loud ? 'a loud sound for a few seconds' : 'something moving'}. It cannot tell what it was, so please look in.`, evidence: { room: r.room, kind: x.body.kind },
    dedupe: `room:${x.child.id}:${x.body.kind}:${Math.floor(x.now / (5 * MINUTE))}`, to: [...guardiansOf(x.db, x.child.id), ...caregiversOf(x.db, x.child.id, x.now)], link: `/children/${x.child.id}` });
});
route('POST', '/children/:childId/room/stop', 'carer', 'Stop the room listener', (x) => { if (watching(x)) { x.db.run('DELETE FROM room_watch WHERE child_id = ?', x.child.id); audit(x, 'room.stopped', { child: x.child.id }); } });
