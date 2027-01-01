import { z } from 'zod';
import { insert, type Row } from '../db';
import { audit, auditView, caregiver, caregiversOf, consentOn, DAY, enrolment, Fail, featureOff, guardiansOf, HOUR, incidentEvent, incidentStaff, isGuardian, leadsFor, MINUTE, notFound, notify, prefsOf, raise, route, staffOf, throttle, uuid, type Ctx } from '../core';
import { insideZone, metres, metresToPath, type Pt } from '../geo';
import { contacts } from './family';
import { name } from './auth';

const lat = z.number().min(-90).max(90), lng = z.number().min(-180).max(180);
const pt = z.tuple([lat, lng]);
export const STEPS = ['called_child', 'called_contacts', 'checked_school', 'checked_last_place', 'called_112', 'police_told', 'note'] as const;

const SAID: Record<string, string> = { lost: 'I am lost', hurt: 'I am hurt', unsafe: 'I feel unsafe', followed: 'Someone is following me' };
const everyone = (x: Pick<Ctx, 'db' | 'now'>, i: Row) => [...guardiansOf(x.db, i.child_id), ...caregiversOf(x.db, i.child_id, x.now), ...incidentStaff(x.db, i)];
/** Indian time, for sentences people read. */
const clock = (t: number) => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

export function openIncident(x: Ctx, child: Row, o: { kind: 'sos' | 'missing' | 'transport'; origin: 'child' | 'guardian' | 'school'; type: string; noteBox?: string | null; ref?: string; at?: Pt | null; schoolId?: string | null; pressedAt?: number | null; title: string; body: string }) {
  const p = prefsOf(child), id = uuid();
  x.db.tx(() => {
    insert(x.db, 'incidents', { id, child_id: child.id, school_id: o.schoolId ?? null, client_ref: o.ref ?? null, kind: o.kind, origin: o.origin, type: o.type, note_enc: o.noteBox ?? null,
      lat: o.at?.[0] ?? null, lng: o.at?.[1] ?? null, pressed_at: o.pressedAt ?? null, opened_at: x.now, escalate_at: x.now + p.escalateMin * MINUTE });
    incidentEvent(x.db, x.now, id, x.actor.name, 'opened');
    const to = [...guardiansOf(x.db, child.id), ...caregiversOf(x.db, child.id, x.now), ...(o.schoolId ? staffOf(x.db, o.schoolId, 'admin', 'safeguarding') : [])].filter((u) => u !== x.actor.id);
    notify(x.db, x.now, to, { child: child.id, urgent: true, title: o.title, body: o.body, link: `/incidents/${id}` });
    incidentEvent(x.db, x.now, id, 'System', 'notified', `${new Set(to).size} people told inside the app`);
    audit(x, `incident.${o.kind}`, { child: child.id, school: o.schoolId, detail: o.type });
  });
  return id;
}

route('POST', '/child/sos', 'child', 'Ask for help now. Safe to send twice: the same press never opens two emergencies',
  z.object({ ref: z.string().min(8).max(60), type: z.enum(['help', 'lost', 'hurt', 'unsafe', 'followed']).default('help'), note: z.string().max(300).default(''), at: pt.nullable().default(null), pressedAt: z.int().optional(), childId: z.string().optional() }), async (x) => {
    // A press kept on a phone that was later connected as another child must not be sent under the wrong name.
    if (x.body.childId && x.body.childId !== x.actor.id) throw new Fail(409, 'other_child', 'This was pressed when the phone belonged to someone else here.');
    const box = x.body.note ? await x.vault.enc('incident', x.body.note) : null;
    const at = x.env.LIVE_LOCATION === 'on' && consentOn(x.db, x.actor.id, 'location') ? x.body.at : null;
    // Everything is read after the last await, so two requests arriving together cannot both see "nothing open".
    const mine = x.db.get('SELECT id FROM incidents WHERE child_id = ?1 AND client_ref = ?2 UNION SELECT i.id FROM incident_events e JOIN incidents i ON i.id = e.incident_id WHERE i.child_id = ?1 AND e.ref = ?2', x.actor.id, x.body.ref);
    if (mine) return { id: mine.id, repeat: true };
    const t = x.body.pressedAt, late = t && t < x.now - 2 * MINUTE && t > x.now - 7 * DAY ? t : null, lateSay = late ? ` Pressed at ${clock(late)}, but their phone had no connection until now.` : '';
    const open = x.db.get("SELECT id, child_id, school_id, status FROM incidents WHERE child_id = ? AND kind = 'sos' AND origin = 'child' AND status != 'resolved'", x.actor.id);
    if (open) {
      // A new press always starts the reminders again, even when someone had said they were dealing with it: this may be a new danger.
      const said = x.body.type !== 'help', again = open.status === 'acknowledged';
      insert(x.db, 'incident_events', { incident_id: open.id, who: x.actor.name, action: said ? 'said' : 'pressed_again', note: said ? x.body.type : null, note_enc: box, ref: x.body.ref, at: late ?? x.now });
      x.db.run("UPDATE incidents SET status = 'open', level = 0, ack_by = NULL, ack_at = NULL, escalate_at = ? WHERE id = ?", x.now + prefsOf(x.child).escalateMin * MINUTE, open.id);
      if (again) incidentEvent(x.db, x.now, open.id, 'System', 'reopened', 'Opened again because the child pressed again. Someone needs to answer.');
      if (said) x.db.run('UPDATE incidents SET type = ? WHERE id = ?', x.body.type, open.id);
      if (at) x.db.run('UPDATE incidents SET lat = ?, lng = ? WHERE id = ?', at[0], at[1], open.id);
      notify(x.db, x.now, everyone(x, open), { child: x.actor.id, urgent: true, title: said ? `${x.actor.name}: ${SAID[x.body.type]}` : `${x.actor.name} pressed SOS again`, body: `Open this now and call them.${lateSay}`, link: `/incidents/${open.id}` });
      return { id: open.id, repeat: true };
    }
    const e = enrolment(x.db, x.actor.id);
    const id = openIncident(x, x.child, { kind: 'sos', origin: 'child', type: x.body.type, noteBox: box, ref: x.body.ref, at, pressedAt: late, schoolId: prefsOf(x.child).sosNotifySchool ? e?.school_id : null,
      title: `SOS from ${x.actor.name}`, body: `${x.actor.name} pressed the SOS button. Open this now and call them.${lateSay}` });
    return { id };
  });
route('POST', '/child/sos/:id/ok', 'child', 'The child says they are OK. A grown-up still has to check and close it', (x) => {
  const i = x.db.get("SELECT id FROM incidents WHERE id = ? AND child_id = ? AND status != 'resolved'", x.p.id, x.actor.id);
  if (!i) throw notFound();
  incidentEvent(x.db, x.now, i.id, x.actor.name, 'says_ok');
  notify(x.db, x.now, guardiansOf(x.db, x.actor.id), { child: x.actor.id, urgent: true, title: `${x.actor.name} says they are OK`, body: 'Please speak to them before you close this.', link: `/incidents/${i.id}` });
});
route('GET', '/child/home', 'child', 'Everything the child’s own screen shows', async (x) => {
  const id = x.actor.id, p = prefsOf(x.child), i = x.db.get("SELECT i.id, i.status, u.name ack_name FROM incidents i LEFT JOIN users u ON u.id = i.ack_by WHERE i.child_id = ? AND i.kind = 'sos' AND i.status != 'resolved'", id);
  const e = x.db.get("SELECT s.name, e.share_medical FROM enrolments e JOIN schools s ON s.id = e.school_id WHERE e.child_id = ? AND e.status = 'active' AND s.status = 'verified'", id);
  return {
    id, name: x.actor.name, age: new Date(x.now).getFullYear() - x.child.birth_year, sos: i ?? null, school: e?.name ?? null, wellbeing: wellbeingOn(x),
    contacts: p.childSeesContacts ? await contacts(x, id) : [], location: { on: x.env.LIVE_LOCATION === 'on' && consentOn(x.db, id, 'location') },
    journey: x.db.get("SELECT id, name, started_at, expected_at FROM journeys WHERE child_id = ? AND status = 'active'", id) ?? null,
    screens: { minutes: p.dailyScreenMinutes, offAt: p.screensOffAt, links: p.filterLevel },
    lessons: x.db.all('SELECT lesson FROM lessons_done WHERE child_id = ?', id).map((r) => r.lesson),
    devices: x.db.all("SELECT id, label, created_at, seen_at FROM sessions WHERE child_id = ? AND kind = 'child' AND expires_at > ? ORDER BY seen_at DESC", id, x.now).map((s) => ({ label: s.label, since: s.created_at, used: s.seen_at, thisOne: s.id === x.actor.sid })),
    whoCanSee: [
      ...x.db.all('SELECT u.name, g.relation FROM guardians g JOIN users u ON u.id = g.user_id WHERE g.family_id = ?', x.child.family_id).map((r) => ({ name: r.name, as: r.relation, sees: 'Your SOS, trips, alerts, contacts, medical note, links you checked, lessons, and anything you choose to share' })),
      ...x.db.all('SELECT u.name, k.relation, k.see_location FROM caregivers k JOIN users u ON u.id = k.user_id WHERE k.child_id = ? AND (k.expires_at IS NULL OR k.expires_at > ?)', id, x.now).map((r) => ({ name: r.name, as: r.relation, sees: `Your SOS, trips${r.see_location ? ' and where you are on them' : ''}, emergency contacts, medical note and daily care` })),
      ...(e ? [{ name: e.name, as: 'school', sees: `Your name, class, attendance, school bus, who may collect you, messages with your family${e.share_medical ? ', your medical note' : ''}${p.sosNotifySchool ? ', and your SOS' : ''}, and any emergency they are asked to help with` }] : []),
    ],
  };
});

/** If this child is already being looked for, everyone works on the same emergency instead of being turned away. */
export function joinMissing(x: Ctx, child: Row, noteBox: string | null, schoolId: string | null | undefined) {
  const i = x.db.get("SELECT * FROM incidents WHERE child_id = ? AND kind = 'missing' AND status != 'resolved'", child.id);
  if (!i) return;
  x.db.tx(() => {
    insert(x.db, 'incident_events', { incident_id: i.id, who: x.actor.name, action: 'joined', note: null, note_enc: noteBox, at: x.now });
    if (schoolId && !i.school_id) x.db.run('UPDATE incidents SET school_id = ? WHERE id = ?', schoolId, i.id);
    notify(x.db, x.now, everyone(x, { ...i, school_id: i.school_id ?? schoolId }).filter((u) => u !== x.actor.id), { child: child.id, urgent: true, title: `${child.name} is missing`, body: `${x.actor.name} is also looking. Open this now.`, link: `/incidents/${i.id}` });
  });
  return i.id as string;
}
route('POST', '/children/:childId/missing', 'guardian', 'Start the missing-child steps', z.object({ note: z.string().max(500).default(''), tellSchool: z.boolean().default(true) }), async (x) => {
  const box = x.body.note ? await x.vault.enc('incident', x.body.note) : null, joined = joinMissing(x, x.child, box, x.body.tellSchool ? enrolment(x.db, x.child.id)?.school_id : null);
  if (joined) return { id: joined, joined: true };
  return { id: openIncident(x, x.child, { kind: 'missing', origin: 'guardian', type: 'missing', noteBox: box, schoolId: x.body.tellSchool ? enrolment(x.db, x.child.id)?.school_id : null,
    title: `${x.child.name} is missing`, body: `${x.actor.name} cannot reach ${x.child.name}. If there is danger, call 112.` }) };
});

route('GET', '/incidents', 'adult', 'Emergencies you may see', (x) => x.db.all(`SELECT i.id, i.kind, i.origin, i.type, i.status, i.outcome, i.opened_at, i.resolved_at, c.name child_name FROM incidents i JOIN children c ON c.id = i.child_id WHERE
    c.family_id IN (SELECT family_id FROM guardians WHERE user_id = ?1) OR i.child_id IN (SELECT child_id FROM caregivers WHERE user_id = ?1 AND (expires_at IS NULL OR expires_at > ?2))
    ORDER BY i.status = 'resolved', i.opened_at DESC LIMIT 100`, x.actor.id, x.now));
route('GET', '/incidents/:id', 'incident', 'One emergency with its timeline and call list', async (x) => {
  if (x.actor.kind === 'adult') auditView(x, 'incident.opened', { child: x.incident.child_id, school: x.incident.school_id });
  const i = x.incident, u = x.actor.kind === 'adult' ? x.actor.id : '';
  const family = x.actor.kind === 'adult' && (isGuardian(x.db, u, i.child_id) || !!caregiver(x.db, u, i.child_id, x.now));
  const loc = x.actor.kind === 'adult' && (isGuardian(x.db, u, i.child_id) || caregiver(x.db, u, i.child_id, x.now)?.see_location === 1 || (!family && i.school_id));
  return {
    id: i.id, kind: i.kind, origin: i.origin, type: i.type, status: i.status, level: i.level, childId: i.child_id, childName: i.child_name, outcome: i.outcome,
    openedAt: i.opened_at, pressedAt: i.pressed_at, ackAt: i.ack_at, resolvedAt: i.resolved_at, escalateAt: i.status === 'open' ? i.escalate_at : null, note: i.note_enc ? await x.vault.dec('incident', i.note_enc) : '',
    ackName: i.ack_by ? x.db.get('SELECT name FROM users WHERE id = ?', i.ack_by)?.name : null, place: loc && i.lat != null ? [i.lat, i.lng] : null, accuracy: loc && i.lat != null ? i.accuracy : null,
    contacts: x.actor.kind === 'adult' ? await contacts(x, i.child_id) : [], events: await Promise.all(x.db.all('SELECT id, who, action, note, note_enc, at FROM incident_events WHERE incident_id = ? ORDER BY id', i.id).map(async ({ note_enc, ...e }) => ({ ...e, more: note_enc ? await x.vault.dec('incident', note_enc) : null }))),
  };
});
/** Someone said they had it, but never closed it. Ask again, so an emergency is not forgotten half way. */
const CHECK_BACK = 30 * MINUTE;
const adultOnly = (x: Ctx) => { if (x.actor.kind !== 'adult') throw new Fail(403, 'adult_only', 'Ask a grown-up to do this.'); };
route('POST', '/incidents/:id/ack', 'incident', 'Say you are dealing with it. This stops the escalation', (x) => {
  adultOnly(x);
  const done = x.db.get("UPDATE incidents SET status = 'acknowledged', ack_by = ?, ack_at = ?, escalate_at = ? WHERE id = ? AND status = 'open' RETURNING child_id", x.actor.id, x.now, x.now + CHECK_BACK, x.p.id);
  if (!done) return { ok: true, already: true };
  incidentEvent(x.db, x.now, x.p.id, x.actor.name, 'acknowledged');
  audit(x, 'incident.acknowledged', { child: done.child_id, school: x.incident.school_id });
  notify(x.db, x.now, everyone(x, x.incident).filter((u) => u !== x.actor.id), { child: done.child_id, title: `${x.actor.name} is dealing with it`, body: `${x.incident.child_name}: emergency acknowledged.`, link: `/incidents/${x.p.id}` });
});
route('POST', '/incidents/:id/step', 'incident', 'Record something you did', z.object({ step: z.enum(STEPS), note: z.string().max(500).default('') }), (x) => {
  adultOnly(x);
  if (x.incident.status === 'resolved') throw new Fail(409, 'closed', 'This emergency is already closed.');
  incidentEvent(x.db, x.now, x.p.id, x.actor.name, x.body.step, x.body.note);
});
route('POST', '/incidents/:id/resolve', 'incident', 'Close an emergency once the child is confirmed safe', z.object({ outcome: z.enum(['safe', 'false_alarm', 'with_services']), note: z.string().max(500).default('') }), (x) => {
  adultOnly(x);
  if (x.incident.status === 'open') throw new Fail(409, 'ack_first', 'Say you are dealing with it first.');
  const done = x.db.get("UPDATE incidents SET status = 'resolved', resolved_at = ?, outcome = ?, escalate_at = NULL WHERE id = ? AND status = 'acknowledged' RETURNING child_id", x.now, x.body.outcome, x.p.id);
  if (!done) throw new Fail(409, 'closed', 'This emergency is already closed.');
  incidentEvent(x.db, x.now, x.p.id, x.actor.name, 'resolved', [x.body.outcome, x.body.note].filter(Boolean).join(': '));
  audit(x, 'incident.resolved', { child: done.child_id, school: x.incident.school_id, detail: x.body.outcome });
  notify(x.db, x.now, everyone(x, x.incident).filter((u) => u !== x.actor.id),
    { child: done.child_id, title: 'Emergency closed', body: `${x.actor.name} closed it for ${x.incident.child_name}.`, link: `/incidents/${x.p.id}` });
});

// alerts from written rules
route('GET', '/children/:childId/alerts', 'guardian', 'Safety alerts raised by written rules', (x) => x.db.all('SELECT id, origin, rule, severity, title, detail, evidence, status, created_at FROM alerts WHERE child_id = ? ORDER BY created_at DESC LIMIT 100', x.child.id).map((a) => ({ ...a, evidence: JSON.parse(a.evidence) })));
route('POST', '/children/:childId/alerts/:id', 'guardian', 'Mark an alert as real or not', z.object({ status: z.enum(['confirmed', 'dismissed']) }), (x) => {
  if (!x.db.get('UPDATE alerts SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ? AND child_id = ? RETURNING id', x.body.status, x.actor.id, x.now, x.p.id, x.child.id)) throw notFound();
});

// safe zones and journeys
const locationReady = (x: Ctx, childId: string) => {
  if (x.env.LIVE_LOCATION !== 'on') throw featureOff('Live location');
  if (!consentOn(x.db, childId, 'location')) throw new Fail(403, 'no_consent', 'A guardian has not agreed to location sharing for this child.');
};
route('GET', '/children/:childId/zones', 'guardian', 'Safe zones', (x) => x.db.all('SELECT id, name, lat, lng, radius_m, on_enter, on_exit, inside FROM zones WHERE child_id = ? ORDER BY name', x.child.id));
route('POST', '/children/:childId/zones', 'guardian', 'Add a safe zone', z.object({ name, lat, lng, radius: z.int().min(75, 'make the zone at least 75 m, because phone location is not exact').max(5000), onEnter: z.boolean(), onExit: z.boolean() }), (x) => {
  const b = x.body, id = uuid();
  insert(x.db, 'zones', { id, child_id: x.child.id, name: b.name, lat: b.lat, lng: b.lng, radius_m: b.radius, on_enter: b.onEnter ? 1 : 0, on_exit: b.onExit ? 1 : 0, created_at: x.now });
  audit(x, 'zone.added', { child: x.child.id, detail: b.name }); return { id };
});
route('DELETE', '/children/:childId/zones/:id', 'guardian', 'Remove a safe zone', (x) => { x.db.run('DELETE FROM zones WHERE id = ? AND child_id = ?', x.p.id, x.child.id); });
route('GET', '/children/:childId/journeys', 'carer', 'Trips, with positions only for people allowed to see them', (x) => {
  const loc = isGuardian(x.db, x.actor.id, x.child.id) || caregiver(x.db, x.actor.id, x.child.id, x.now)?.see_location === 1;
  return x.db.all('SELECT j.*, z.name zone_name, z.lat zlat, z.lng zlng FROM journeys j LEFT JOIN zones z ON z.id = j.zone_id WHERE j.child_id = ? ORDER BY j.started_at DESC LIMIT 30', x.child.id).map((j) => ({
    id: j.id, name: j.name, status: j.status, overdue: !!j.overdue, startedAt: j.started_at, expectedAt: j.expected_at, endedAt: j.ended_at, to: j.zone_name,
    ...(loc ? { place: j.lat == null ? null : [j.lat, j.lng], fixAt: j.fix_at, dest: j.zlat == null ? null : [j.zlat, j.zlng], path: JSON.parse(j.path),
      trail: j.status === 'active' ? x.db.all('SELECT lat, lng FROM locations WHERE journey_id = ? ORDER BY at DESC LIMIT 200', j.id).map((l) => [l.lat, l.lng]) : [] } : {}),
  }));
});
const newJourney = z.object({ name, zoneId: z.string().nullable().default(null), minutes: z.int().min(1).max(600), path: z.array(pt).max(200).default([]) });
const startJourney = (x: Ctx, childId: string) => {
  const b = x.body;
  if (b.zoneId && !x.db.get('SELECT 1 x FROM zones WHERE id = ? AND child_id = ?', b.zoneId, childId)) throw notFound();
  if (x.db.get("SELECT 1 x FROM journeys WHERE child_id = ? AND status = 'active'", childId)) throw new Fail(409, 'active', 'A trip is already under way.');
  const id = uuid();
  x.db.run('UPDATE zones SET inside = NULL WHERE child_id = ?', childId); // where they were on the last trip says nothing about this one
  insert(x.db, 'journeys', { id, child_id: childId, name: b.name, zone_id: b.zoneId, path: JSON.stringify(b.path), status: 'active', started_at: x.now, expected_at: x.now + b.minutes * MINUTE });
  audit(x, 'journey.started', { child: childId, detail: b.name });
  notify(x.db, x.now, guardiansOf(x.db, childId).filter((u) => u !== x.actor.id), { child: childId, title: `Trip started: ${b.name}`, body: `Expected to take ${b.minutes} minutes.`, link: `/children/${childId}/journeys` });
  return { id };
};
export function arrive(x: Pick<Ctx, 'db' | 'now'>, j: Row, how: string) {
  if (!x.db.get("UPDATE journeys SET status = 'arrived', ended_at = ? WHERE id = ? AND status = 'active' RETURNING id", x.now, j.id)) return;
  notify(x.db, x.now, guardiansOf(x.db, j.child_id), { child: j.child_id, title: `Arrived: ${j.name}`, body: how, link: `/children/${j.child_id}/journeys` });
}
route('POST', '/children/:childId/journeys', 'guardian', 'Start a trip with an expected arrival time', newJourney, (x) => startJourney(x, x.child.id));
route('POST', '/children/:childId/journeys/:id/end', 'guardian', 'End a trip', z.object({ arrived: z.boolean() }), (x) => {
  const j = x.db.get("SELECT * FROM journeys WHERE id = ? AND child_id = ? AND status = 'active'", x.p.id, x.child.id);
  if (!j) throw notFound();
  if (x.body.arrived) arrive(x, j, `${x.actor.name} confirmed it.`); else x.db.run("UPDATE journeys SET status = 'cancelled', ended_at = ? WHERE id = ?", x.now, j.id);
});
route('POST', '/child/journeys', 'child', 'The child starts a trip', newJourney, (x) => startJourney(x, x.actor.id));
route('POST', '/child/journeys/:id/arrived', 'child', 'The child says they arrived', (x) => {
  const j = x.db.get("SELECT * FROM journeys WHERE id = ? AND child_id = ? AND status = 'active'", x.p.id, x.actor.id);
  if (!j) throw notFound();
  arrive(x, j, `${x.actor.name} tapped “I’m here”.`);
});

const OFF_PATH = 300, STILL = 60;
route('POST', '/child/location', 'child', 'One position from the child’s own device, only while a trip or SOS is on', z.object({ at: pt, accuracy: z.number().min(0).max(100000) }), (x) => {
  locationReady(x, x.actor.id);
  const { db, now } = x, id = x.actor.id, [la, ln] = x.body.at, here: Pt = [la, ln], acc = x.body.accuracy;
  const j = db.get("SELECT * FROM journeys WHERE child_id = ? AND status = 'active'", id), sos = db.get("SELECT id FROM incidents WHERE child_id = ? AND kind = 'sos' AND status != 'resolved'", id);
  if (!j && !sos) throw new Fail(409, 'no_trip', 'Location is only used during a trip or an SOS.');
  throttle(db, now, 'loc:' + id, 20, MINUTE);
  const to = guardiansOf(db, id), link = `/children/${id}/journeys`;
  db.tx(() => {
    insert(db, 'locations', { child_id: id, journey_id: j?.id ?? null, lat: la, lng: ln, accuracy: acc, at: now });
    if (sos) db.run('UPDATE incidents SET lat = ?, lng = ?, accuracy = ? WHERE id = ?', la, ln, acc, sos.id);
    for (const zn of db.all('SELECT * FROM zones WHERE child_id = ?', id)) {
      const was = zn.inside as number | null, is = insideZone(here, acc, zn as any);
      if (is === null || (was !== null && !!was === is)) continue;
      db.run('UPDATE zones SET inside = ? WHERE id = ?', is ? 1 : 0, zn.id);
      if (was !== null && (is ? zn.on_enter : zn.on_exit)) raise(db, now, { child: id, rule: is ? 'zone_enter' : 'zone_exit', severity: is ? 'info' : 'attention', title: `${x.actor.name} ${is ? 'reached' : 'left'} ${zn.name}`,
        detail: `Position accurate to about ${Math.round(acc)} m.`, evidence: { zone: zn.name, accuracy_m: Math.round(acc) }, dedupe: `zone:${zn.id}:${is}:${Math.floor(now / (10 * MINUTE))}`, to, link });
      if (is && j && j.zone_id === zn.id) arrive(x, j, `Reached ${zn.name}.`);
    }
    if (!j) return;
    const moved = j.moved_lat == null || metres(here, [j.moved_lat, j.moved_lng]) > Math.max(STILL, acc);
    db.run('UPDATE journeys SET lat = ?, lng = ?, fix_at = ?, moved_at = ?, moved_lat = ?, moved_lng = ? WHERE id = ?', la, ln, now, moved ? now : j.moved_at, moved ? la : j.moved_lat, moved ? ln : j.moved_lng, j.id);
    const path = JSON.parse(j.path) as Pt[], off = path.length > 1 ? metresToPath(here, path) : 0;
    if (off - acc > OFF_PATH) raise(db, now, { child: id, rule: 'off_route', severity: 'urgent', title: `${x.actor.name} is off the usual way`, detail: `About ${Math.round(off / 10) * 10} m from the path you set for “${j.name}”. There may be a simple reason, so call first.`,
      evidence: { metres_off: Math.round(off), limit: OFF_PATH, accuracy_m: Math.round(acc) }, dedupe: `off:${j.id}`, to, link });
  });
});

/** Runs on a timer and must be safe to run at any moment, any number of times. One bad row never stops the rest. */
export function sweep(db: Db0, now: number, liveLocation: boolean) {
  const each = (what: string, rows: Row[], fn: (r: Row) => void) => { for (const r of rows) try { db.tx(() => fn(r)); } catch (e) { console.error(JSON.stringify({ level: 'error', path: 'sweep/' + what, message: String(e) })); } };
  each('incident', db.all("SELECT i.*, c.name child_name, c.prefs FROM incidents i JOIN children c ON c.id = i.child_id WHERE i.status = 'open' AND (i.escalate_at IS NULL OR i.escalate_at <= ?)", now), (i) => {
    // The first five at the family's own pace, then every 10 minutes, then hourly. It never goes quiet while nobody has answered.
    const level = i.level + 1, wait = level < 5 ? prefsOf(i).escalateMin * MINUTE : level < 40 ? 10 * MINUTE : HOUR;
    db.run('UPDATE incidents SET level = ?, escalate_at = ? WHERE id = ?', level, now + wait, i.id);
    notify(db, now, everyone({ db, now }, i), { child: i.child_id, urgent: true, title: `Nobody has answered: ${i.child_name}`, body: level >= 2 ? 'Call them, then the emergency contacts. If you cannot reach anyone, call 112.' : 'Open this and say you are dealing with it.', link: `/incidents/${i.id}` });
    incidentEvent(db, now, i.id, 'System', 'escalated', `Reminder ${level}. Nobody outside the app is contacted automatically, so use the call list.`);
  });
  each('open-long', db.all("SELECT i.*, c.name child_name, u.name ack_name FROM incidents i JOIN children c ON c.id = i.child_id LEFT JOIN users u ON u.id = i.ack_by WHERE i.status = 'acknowledged' AND (i.escalate_at IS NULL OR i.escalate_at <= ?)", now), (i) => {
    db.run('UPDATE incidents SET escalate_at = ? WHERE id = ?', now + (now - i.opened_at > 6 * HOUR ? 6 * HOUR : CHECK_BACK), i.id);
    notify(db, now, everyone({ db, now }, i), { child: i.child_id, urgent: true, title: `Still open: ${i.child_name}`, body: `${i.ack_name ?? 'Someone'} said they were dealing with it, and it has not been closed. Check that ${i.child_name} is safe.`, link: `/incidents/${i.id}` });
    incidentEvent(db, now, i.id, 'System', 'asked_again', 'Asked everyone whether this is really over.');
  });
  each('danger-report', db.all("SELECT * FROM reports WHERE danger_now = 1 AND status = 'new' AND remind_at <= ?", now), (r) => {
    const n = r.reminders + 1;
    db.run('UPDATE reports SET reminders = ?, remind_at = ? WHERE id = ?', n, now + (n < 12 ? 10 * MINUTE : HOUR), r.id);
    notify(db, now, [...(r.school_id && r.audience !== 'family' ? leadsFor(db, r.school_id, r.child_id, now, r.id) : []), ...(r.audience !== 'school' && r.child_id ? guardiansOf(db, r.child_id) : [])],
      { child: r.audience === 'school' ? null : r.child_id, urgent: true, title: 'Nobody has answered a report of danger now', body: 'Open it, and say you are working on it. If a child may be in danger, call 112.', link: `/reports/${r.id}` });
  });
  each('journey', db.all("SELECT j.*, c.name child_name FROM journeys j JOIN children c ON c.id = j.child_id WHERE j.status = 'active'"), (j) => {
    const to = guardiansOf(db, j.child_id), link = `/children/${j.child_id}/journeys`, late = Math.round((now - j.expected_at) / MINUTE);
    if (late >= 5 && !j.overdue) { db.run('UPDATE journeys SET overdue = 1 WHERE id = ?', j.id); raise(db, now, { child: j.child_id, rule: 'overdue', severity: 'urgent', title: `${j.child_name} has not arrived`, detail: `“${j.name}” should have ended ${late} minutes ago.`, evidence: { minutes_late: late }, dedupe: `late:${j.id}`, to, link }); }
    if (late >= 12 * 60) {
      db.run("UPDATE journeys SET status = 'cancelled', ended_at = ? WHERE id = ?", now, j.id);
      notify(db, now, to, { child: j.child_id, urgent: true, title: `Trip closed without an arrival: ${j.name}`, body: `Nobody marked that ${j.child_name} arrived. If you do not know where they are, start the missing-child steps.`, link });
      return;
    }
    if (liveLocation && j.fix_at) {
      if (now - j.fix_at > 10 * MINUTE) raise(db, now, { child: j.child_id, rule: 'signal_lost', severity: 'attention', title: `No position from ${j.child_name}’s phone`, detail: 'Nothing for 10 minutes. The battery or signal may have gone.', evidence: { last_fix: j.fix_at }, dedupe: `quiet:${j.id}:${j.fix_at}`, to, link });
      else if (now - j.moved_at > 10 * MINUTE) raise(db, now, { child: j.child_id, rule: 'long_stop', severity: 'attention', title: `${j.child_name} has stopped for a while`, detail: 'In the same place for 10 minutes during the trip.', evidence: { since: j.moved_at }, dedupe: `stop:${j.id}:${j.moved_at}`, to, link });
    }
  });
  each('room', db.all('SELECT r.*, c.name FROM room_watch r JOIN children c ON c.id = r.child_id WHERE r.seen_at <= ?', now - 3 * MINUTE), (r) => {
    db.run('DELETE FROM room_watch WHERE child_id = ?', r.child_id);
    notify(db, now, [...guardiansOf(db, r.child_id), ...caregiversOf(db, r.child_id, now)], { child: r.child_id, urgent: true, title: `The room listener stopped: ${r.room}`, body: `The spare phone near ${r.name} has gone quiet. Please look in, then start it again.`, link: `/children/${r.child_id}` });
  });
  each('bus', db.all("SELECT t.*, r.name route_name, r.school_id FROM trips t JOIN routes r ON r.id = t.route_id JOIN schools s ON s.id = r.school_id WHERE t.status = 'running' AND s.status = 'verified'"), (t) => {
    if (now - t.started_at >= 30 * MINUTE) for (const c of unmarked(db, t)) notMarked(db, now, t, c);
    if (now - t.started_at >= 3 * HOUR) {
      const detail = 'It started over 3 hours ago and has not been finished. Call the school or the bus.', evidence = { started_at: t.started_at };
      raise(db, now, { school: t.school_id, rule: 'bus_long', severity: 'urgent', title: `${t.route_name} is still running`, detail, evidence, dedupe: `buslong:${t.id}`, to: staffOf(db, t.school_id, 'admin', 'transport'), link: `/school/${t.school_id}/transport` });
      for (const c of aboard(db, t.id)) raise(db, now, { child: c.id, rule: 'bus_long', severity: 'urgent', title: `${c.name} is still marked as on the bus`, detail, evidence, dedupe: `buslong:${t.id}:${c.id}`, to: guardiansOf(db, c.id), link: `/children/${c.id}/school` });
    }
  });
  each('bus-late', dueRoutes(db, now).filter((r) => r.due <= now && r.due > now - 2 * HOUR), (r) => {
    raise(db, now, { school: r.school_id, rule: 'bus_not_started', severity: 'attention', title: `${r.name} has not started`, detail: `It should have left at ${r.departs}. If it is late, tell families. If there is no school today, ignore this.`, evidence: { departs: r.departs }, dedupe: `buslate:${r.id}:${r.due}`, to: staffOf(db, r.school_id, 'admin', 'transport'), link: `/school/${r.school_id}/transport` });
  });
  each('quiet-phone', db.all("SELECT s.id, s.label, s.child_id, s.expires_at, c.name FROM sessions s JOIN children c ON c.id = s.child_id WHERE s.kind = 'child' AND s.warned_at IS NULL AND s.expires_at < ? AND s.expires_at > ?", now + 21 * DAY, now), (s) => {
    db.run('UPDATE sessions SET warned_at = ? WHERE id = ?', now, s.id);
    notify(db, now, guardiansOf(db, s.child_id), { child: s.child_id, urgent: true, title: `Open the app on ${s.name}’s phone`, body: `${s.label} has not opened it for months. The SOS button there stops working on ${new Date(s.expires_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' })} unless it is used.`, link: `/children/${s.child_id}/permissions` });
  });
  const old = (what: string, sql: string, ...p: number[]) => each(what, [{}], () => db.run(sql, ...p)), YEAR = 365 * DAY;
  // Retention. The same periods are written in docs/PRIVACY.md. Reports have no automatic end: how long a school must keep them is a legal decision.
  old('locations', 'DELETE FROM locations WHERE at < ?', now - 7 * DAY);
  old('journeys', "UPDATE journeys SET lat = NULL, lng = NULL, moved_lat = NULL, moved_lng = NULL, fix_at = NULL WHERE status != 'active' AND ended_at < ? AND lat IS NOT NULL", now - 7 * DAY);
  old('incidents', "UPDATE incidents SET lat = NULL, lng = NULL, accuracy = NULL WHERE status = 'resolved' AND resolved_at < ? AND lat IS NOT NULL", now - 7 * DAY);
  old('notifications', 'DELETE FROM notifications WHERE created_at < ? AND read_at IS NOT NULL', now - 90 * DAY);
  old('caregivers', 'DELETE FROM notifications WHERE EXISTS (SELECT 1 FROM caregivers k WHERE k.user_id = notifications.user_id AND k.child_id = notifications.child_id AND k.expires_at <= ?) AND NOT EXISTS (SELECT 1 FROM guardians g JOIN children c ON c.family_id = g.family_id WHERE g.user_id = notifications.user_id AND c.id = notifications.child_id)', now);
  old('journeys-year', "DELETE FROM journeys WHERE status != 'active' AND ended_at < ?", now - YEAR);
  old('trips', "DELETE FROM trips WHERE status = 'finished' AND ended_at < ?", now - YEAR);
  old('attendance', 'DELETE FROM attendance WHERE at < ?', now - YEAR);
  old('releases', 'DELETE FROM releases WHERE at < ?', now - YEAR);
  old('messages', 'DELETE FROM messages WHERE at < ?', now - YEAR);
  old('alerts', "DELETE FROM alerts WHERE created_at < ?", now - YEAR);
  old('links', 'DELETE FROM link_reports WHERE at < ?', now - YEAR);
  old('care', 'DELETE FROM care_logs WHERE at < ?', now - YEAR);
  old('audit', 'DELETE FROM audit WHERE at < ?', now - 2 * YEAR);
  old('attempts', 'DELETE FROM attempts WHERE at < ?', now - DAY); // the longest limit counts over a day
  old('places', 'DELETE FROM places WHERE at < ?', now - 30 * DAY);
  old('codes', 'DELETE FROM codes WHERE expires_at < ? OR used_at IS NOT NULL', now);
  old('sessions', 'DELETE FROM sessions WHERE expires_at < ?', now);
}
/** Children on the bus right now, whatever has happened to their place on the route or their link to the school since. */
export const aboard = (db: Db0, tripId: string) => db.all("SELECT c.* FROM children c JOIN trip_events e ON e.child_id = c.id WHERE e.trip_id = ?1 AND e.kind = 'boarded' AND c.id NOT IN (SELECT child_id FROM trip_events WHERE trip_id = ?1 AND kind = 'dropped')", tripId);
/** Children expected on this trip whom nobody has marked at all. */
export const unmarked = (db: Db0, t: Row) => db.all('SELECT c.* FROM route_children rc JOIN children c ON c.id = rc.child_id WHERE rc.route_id = ?1 AND c.id NOT IN (SELECT child_id FROM trip_events WHERE trip_id = ?2)', t.route_id, t.id);
export const notMarked = (db: Db0, now: number, t: Row, c: Row) => raise(db, now, { child: c.id, school: t.school_id, rule: 'bus_not_marked', severity: 'urgent', title: `Nobody marked ${c.name} on ${t.route_name}`, detail: 'The bus started, and nobody recorded whether they got on. Check with them or call the school.', evidence: { route: t.route_name }, dedupe: `unmarked:${t.id}:${c.id}`, to: guardiansOf(db, c.id), link: `/children/${c.id}/school` });
/** Monday to Friday, routes with children on them that have no trip yet today, with the time (15 minutes after leaving time, Indian clock) when someone should ask why. */
function dueRoutes(db: Db0, now: number, ahead = 0): (Row & { due: number })[] {
  const IST = 330 * MINUTE, midnight = Math.floor((now + IST) / DAY) * DAY - IST + ahead * DAY, weekday = new Date(midnight + IST).getUTCDay();
  if (weekday === 0 || weekday === 6) return [];
  return db.all("SELECT r.id, r.name, r.school_id, r.departs, r.created_at FROM routes r JOIN schools s ON s.id = r.school_id WHERE s.status = 'verified' AND EXISTS (SELECT 1 FROM route_children rc WHERE rc.route_id = r.id) AND NOT EXISTS (SELECT 1 FROM trips t WHERE t.route_id = r.id AND t.started_at >= ?)", midnight)
    .map((r) => { const [h, m] = r.departs.split(':').map(Number); return { ...r, due: midnight + (h * 60 + m + 15) * MINUTE } as Row & { due: number }; }).filter((r) => r.created_at < r.due - 15 * MINUTE);
}
type Db0 = Ctx['db'];
/** When the timer must next fire, so an idle service sleeps instead of polling. */
export function nextWake(db: Db0, now: number) {
  const soonest = (sql: string) => db.get<{ t: number | null }>(sql)!.t ?? Infinity;
  const live = db.get("SELECT 1 x FROM journeys WHERE status = 'active'") ? MINUTE : db.get("SELECT 1 x FROM trips WHERE status = 'running'") ? 5 * MINUTE : Infinity;
  const buses = [...dueRoutes(db, now), ...dueRoutes(db, now, 1)].map((r) => r.due).filter((t) => t > now);
  return Math.max(now + 1000, Math.min(soonest("SELECT min(escalate_at) t FROM incidents WHERE status != 'resolved'"), soonest("SELECT min(remind_at) t FROM reports WHERE danger_now = 1 AND status = 'new'"), soonest('SELECT min(seen_at) t FROM room_watch') + 3 * MINUTE, now + live, ...buses, now + 6 * HOUR));
}
/** Off if the family switched it off, or took back their agreement to it. */
export const wellbeingOn = (x: Ctx) => prefsOf(x.child).wellbeing && x.db.get("SELECT granted FROM consents WHERE child_id = ? AND purpose = 'wellbeing' ORDER BY at DESC, rowid DESC LIMIT 1", x.child.id)?.granted !== 0;
