import { z } from 'zod';
import { insert, type Row } from '../db';
import { humanCode, normCode } from '../crypto';
import { audit, auditView, DAY, enrolment, Fail, featureOff, guardiansOf, leadsFor, makeCode, MINUTE, notFound, notify, raise, route, schoolChild, staffOf, throttle, uuid, type Ctx, type Role } from '../core';
import { aboard, joinMissing, notMarked, openIncident, unmarked } from './safety';
import { endSchool } from './family';
import { name } from './auth';

const ALL: Role[] = ['admin', 'safeguarding', 'teacher', 'transport'], OFFICE: Role[] = ['admin', 'safeguarding', 'teacher'], ADMIN: Role[] = ['admin'], BUS: Role[] = ['admin', 'transport'];
const phone = z.string().trim().regex(/^\+?[0-9 ()-]{3,20}$/, 'that phone number does not look right');
const secret = async (x: Ctx, purpose: string) => { const key = 'layk_' + humanCode(32); return { key, mac: await x.vault.mac(purpose, key) }; };

route('POST', '/schools', 'adult', 'Register a school. It cannot reach any child until the platform verifies it', z.object({ name, city: z.string().trim().min(1).max(60) }), (x) => {
  throttle(x.db, x.now, 'school:' + x.actor.id, 3, DAY);
  const id = uuid();
  x.db.tx(() => {
    insert(x.db, 'schools', { id, name: x.body.name, city: x.body.city, join_code: humanCode(8), created_at: x.now });
    insert(x.db, 'staff', { school_id: id, user_id: x.actor.id, role: 'admin', added_at: x.now });
    audit(x, 'school.registered', { school: id });
    notify(x.db, x.now, x.db.all('SELECT id FROM users WHERE platform_admin = 1').map((r) => r.id), { title: 'A school wants to be verified', body: `${x.body.name}, ${x.body.city}`, link: '/platform' });
  });
  return { id };
});
route('GET', '/schools/:schoolId', 'school-any', 'School overview', (x) => {
  const id = x.p.schoolId, s = x.db.get('SELECT id, name, city, status, join_code FROM schools WHERE id = ?', id)!, n = (sql: string, ...p: any[]) => x.db.get(sql, id, ...p)!.n as number;
  const base = { id: s.id, name: s.name, city: s.city, status: s.status, roles: x.staffRoles };
  if (s.status !== 'verified' || !x.staffRoles.some((r) => r !== 'transport')) return base;
  return { ...base, joinCode: x.staffRoles.includes('admin') ? s.join_code : undefined, counts: {
    students: n("SELECT count(*) n FROM enrolments WHERE school_id = ? AND status = 'active'"), requests: n("SELECT count(*) n FROM enrolments WHERE school_id = ? AND status = 'requested'"),
    present: n("SELECT count(*) n FROM attendance WHERE school_id = ? AND day = ? AND status != 'absent'", day(x)), absent: n("SELECT count(*) n FROM attendance WHERE school_id = ? AND day = ? AND status = 'absent'", day(x)),
    trips: n("SELECT count(*) n FROM trips t JOIN routes r ON r.id = t.route_id WHERE r.school_id = ? AND t.status = 'running'"),
    cases: x.staffRoles.includes('safeguarding') ? x.db.all("SELECT id, child_id FROM reports WHERE school_id = ? AND audience != 'family' AND status != 'resolved'", id).filter((r) => leadsFor(x.db, id, r.child_id, x.now, r.id).includes(x.actor.id)).length : null,
    emergencies: x.staffRoles.some((r) => r === 'admin' || r === 'safeguarding') ? n("SELECT count(*) n FROM incidents i JOIN enrolments e ON e.child_id = i.child_id AND e.school_id = i.school_id AND e.status = 'active' WHERE i.school_id = ? AND i.status != 'resolved'") : null,
  } };
});
/** School days follow Indian time, whatever clock the server uses. */
export const day = (x: Pick<Ctx, 'now'>) => new Date(x.now + 330 * MINUTE).toISOString().slice(0, 10);

route('GET', '/schools/:schoolId/staff', { school: ADMIN }, 'Staff and roles', (x) => x.db.all('SELECT u.id, u.name, u.email, u.totp_on mfa, group_concat(s.role) roles FROM staff s JOIN users u ON u.id = s.user_id WHERE s.school_id = ? GROUP BY u.id ORDER BY u.name', x.p.schoolId).map((r) => ({ ...r, roles: r.roles.split(',') })));
route('POST', '/schools/:schoolId/staff/invite', { school: ADMIN }, 'Invite a member of staff to one role', z.object({ role: z.enum(['admin', 'safeguarding', 'teacher', 'transport']) }), async (x) => {
  const s = x.db.get('SELECT name FROM schools WHERE id = ?', x.p.schoolId)!;
  if (x.body.role === 'safeguarding') notify(x.db, x.now, staffOf(x.db, x.p.schoolId, 'safeguarding'), { title: 'A new safeguarding lead was invited', body: `By ${x.actor.name}. They will be able to read every safeguarding case.`, link: `/school/${x.p.schoolId}/people` });
  audit(x, 'staff.invited', { school: x.p.schoolId, detail: x.body.role });
  return { code: await makeCode(x, 'invite', { kind: 'staff', schoolId: x.p.schoolId, role: x.body.role, from: x.actor.name, label: s.name }, 7 * DAY) };
});
route('DELETE', '/schools/:schoolId/staff/:userId/:role', { school: ADMIN }, 'Remove one role from a member of staff', (x) => {
  if (x.p.role === 'admin' && x.db.get("SELECT count(*) n FROM staff WHERE school_id = ? AND role = 'admin'", x.p.schoolId)!.n < 2) throw new Fail(409, 'last_admin', 'A school needs at least one administrator.');
  if (x.p.role === 'safeguarding' && x.db.get("SELECT count(*) n FROM staff WHERE school_id = ? AND role = 'safeguarding'", x.p.schoolId)!.n < 2) throw new Fail(409, 'last_lead', 'This is the only safeguarding lead. Name another first, or nobody could read what children report.');
  x.db.tx(() => {
    x.db.run('DELETE FROM staff WHERE school_id = ? AND user_id = ? AND role = ?', x.p.schoolId, x.p.userId, x.p.role);
    // Codes they made and have not used would be a way back in.
    if (x.p.role === 'admin') x.db.run("DELETE FROM codes WHERE created_by = ? AND kind = 'invite' AND used_at IS NULL AND json_extract(data, '$.schoolId') = ?", x.p.userId, x.p.schoolId);
    if (x.p.role === 'safeguarding') x.db.run('UPDATE reports SET assigned_to = NULL WHERE school_id = ? AND assigned_to = ?', x.p.schoolId, x.p.userId);
  });
  audit(x, 'staff.removed', { school: x.p.schoolId, detail: x.p.role });
});

route('GET', '/schools/:schoolId/students', { school: ALL }, 'Students the signed-in role may see', (x) => {
  const bus = !x.staffRoles.some((r) => r !== 'transport');
  return x.db.all(`SELECT e.id enrolment, e.status, e.class_name, c.id, c.name, a.status today FROM enrolments e JOIN children c ON c.id = e.child_id LEFT JOIN attendance a ON a.child_id = c.id AND a.school_id = e.school_id AND a.day = ?2
    WHERE e.school_id = ?1 AND e.status IN ('active'${x.staffRoles.includes('admin') ? ",'requested'" : ''}) ${bus ? 'AND c.id IN (SELECT rc.child_id FROM route_children rc JOIN routes r ON r.id = rc.route_id WHERE r.school_id = ?1)' : ''} ORDER BY e.status DESC, e.class_name, c.name`, x.p.schoolId, day(x));
});
route('POST', '/schools/:schoolId/enrolments/:id', { school: ADMIN }, 'Accept, decline or end a link with a child', z.object({ status: z.enum(['active', 'declined', 'ended']) }), (x) => {
  let from = 'requested';
  x.db.tx(() => {
    if (x.body.status === 'ended') { const k = x.db.get("SELECT child_id FROM enrolments WHERE id = ? AND school_id = ? AND status = 'active'", x.p.id, x.p.schoolId); if (!k) throw notFound(); endSchool(x, k.child_id); from = 'ended'; }
    const e = x.db.get('UPDATE enrolments SET status = ?, decided_at = ? WHERE id = ? AND school_id = ? AND status = ? RETURNING child_id', x.body.status, x.now, x.p.id, x.p.schoolId, from);
    if (!e) throw notFound();
    if (x.body.status !== 'ended') audit(x, 'school.link_' + x.body.status, { child: e.child_id, school: x.p.schoolId });
    const s = x.db.get('SELECT name FROM schools WHERE id = ?', x.p.schoolId)!;
    notify(x.db, x.now, guardiansOf(x.db, e.child_id), { child: e.child_id, title: `${s.name}: link ${x.body.status === 'active' ? 'accepted' : x.body.status}`, body: x.body.status === 'active' ? 'The school can now see the details you agreed to share.' : 'The school cannot see this child’s record.', link: `/children/${e.child_id}/school` });
  });
});
route('GET', '/schools/:schoolId/students/:childId', { school: ALL }, 'One student, limited to what guardians agreed to share', async (x) => {
  const c = schoolChild(x, x.p.childId), e = x.db.get("SELECT * FROM enrolments WHERE child_id = ? AND school_id = ? AND status = 'active'", c.id, x.p.schoolId)!, office = x.staffRoles.some((r) => r !== 'transport');
  auditView(x, 'student.opened', { child: c.id, school: x.p.schoolId });
  return {
    id: c.id, name: c.name, className: e.class_name, medical: office && e.share_medical && c.medical_enc ? await x.vault.dec('medical', c.medical_enc) : null, medicalShared: !!e.share_medical,
    pickup: x.db.all('SELECT id, name, relation FROM pickup_people WHERE child_id = ? AND (valid_until IS NULL OR valid_until > ?) ORDER BY name', c.id, x.now),
    attendance: office ? x.db.all('SELECT day, status FROM attendance WHERE child_id = ? AND school_id = ? ORDER BY day DESC LIMIT 30', c.id, x.p.schoolId) : [],
    guardians: x.db.all('SELECT u.name, g.relation FROM guardians g JOIN users u ON u.id = g.user_id WHERE g.family_id = ?', c.family_id),
  };
});
route('POST', '/schools/:schoolId/attendance', { school: ['admin', 'teacher'] }, 'Mark today’s attendance. Guardians hear about an absence at once', z.object({ childId: z.string(), status: z.enum(['present', 'absent', 'late']) }), (x) => {
  const c = schoolChild(x, x.body.childId), d = day(x), was = x.db.get('SELECT status FROM attendance WHERE child_id = ? AND day = ?', c.id, d)?.status;
  x.db.run('INSERT INTO attendance VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (child_id, day) DO UPDATE SET status = excluded.status, by_user = excluded.by_user, at = excluded.at, school_id = excluded.school_id', x.p.schoolId, c.id, d, x.body.status, x.actor.id, x.now);
  if (was !== x.body.status) audit(x, 'attendance.' + x.body.status, { child: c.id, school: x.p.schoolId, detail: d });
  if (was !== x.body.status && (x.body.status === 'absent' || was === 'absent')) notify(x.db, x.now, guardiansOf(x.db, c.id), { child: c.id, urgent: x.body.status === 'absent', title: x.body.status === 'absent' ? `${c.name} was marked absent` : `${c.name} is at school`, body: x.body.status === 'absent' ? 'If you did not expect this, call the school now.' : 'The absence was corrected.', link: `/children/${c.id}/school` });
});

// pickup
route('POST', '/schools/:schoolId/pickup-code', { school: ALL }, 'Check a one-time pickup code and release the child', z.object({ childId: z.string(), code: z.string().max(12) }), async (x) => {
  const c = schoolChild(x, x.body.childId);
  throttle(x.db, x.now, 'pickup:' + c.id, 5, 10 * MINUTE);
  const mac = await x.vault.mac('code:pickup', normCode(x.body.code));
  // The code is spent only if it belongs to this child, so a mix-up at the gate does not burn another family's code.
  const row = x.db.get("UPDATE codes SET used_at = ?1 WHERE code_mac = ?2 AND kind = 'pickup' AND used_at IS NULL AND expires_at > ?1 AND json_extract(data, '$.childId') = ?3 RETURNING data", x.now, mac, c.id);
  const person = row && x.db.get('SELECT name, relation FROM pickup_people WHERE id = ? AND child_id = ? AND (valid_until IS NULL OR valid_until > ?)', JSON.parse(row.data).personId, c.id, x.now);
  if (!person) throw new Fail(400, 'bad_code', 'Do not release the child. That code is wrong, already used or out of date.');
  release(x, c, 'code_matched', person.name);
  return { person: person.name, relation: person.relation };
});
route('POST', '/schools/:schoolId/pickup-id', { school: ALL }, 'Release to a listed person after checking photo ID, or refuse someone who is not listed', z.object({ childId: z.string(), personId: z.string().nullable(), claimedName: z.string().trim().max(80).default('') }), (x) => {
  const c = schoolChild(x, x.body.childId);
  if (x.body.personId) {
    const p = x.db.get('SELECT name FROM pickup_people WHERE id = ? AND child_id = ? AND (valid_until IS NULL OR valid_until > ?)', x.body.personId, c.id, x.now);
    if (!p) throw new Fail(400, 'not_listed', 'Do not release the child. That person is no longer on the family’s list.');
    release(x, c, 'id_checked', p.name); return { released: true };
  }
  if (!x.body.claimedName) throw new Fail(400, 'invalid', 'Write down the name they gave.');
  release(x, c, 'refused', x.body.claimedName);
  raise(x.db, x.now, { child: c.id, school: x.p.schoolId, rule: 'pickup_not_listed', severity: 'urgent', title: `Pickup refused for ${c.name}`, detail: `Someone who gave the name “${x.body.claimedName}” is not on your list. ${c.name} was not released.`,
    evidence: { name_given: x.body.claimedName }, dedupe: `pickup:${c.id}:${x.now}`, to: guardiansOf(x.db, c.id), link: `/children/${c.id}/alerts` });
  notify(x.db, x.now, staffOf(x.db, x.p.schoolId, 'admin', 'safeguarding').filter((u) => u !== x.actor.id), { child: c.id, urgent: true, title: `Pickup refused for ${c.name}`, body: `Someone gave the name “${x.body.claimedName}”. ${c.name} was not released.`, link: `/school/${x.p.schoolId}/reports` });
  return { released: false };
});
function release(x: Ctx, c: Row, outcome: string, person: string) {
  insert(x.db, 'releases', { id: uuid(), school_id: x.p.schoolId, child_id: c.id, outcome, person, by_user: x.actor.id, at: x.now });
  audit(x, 'pickup.' + outcome, { child: c.id, school: x.p.schoolId, detail: person });
  if (outcome !== 'refused') notify(x.db, x.now, guardiansOf(x.db, c.id), { child: c.id, title: `${c.name} was collected`, body: `By ${person}, ${outcome === 'code_matched' ? 'with your code' : 'after an ID check'}.`, link: `/children/${c.id}/school` });
}
route('GET', '/schools/:schoolId/releases', { school: OFFICE }, 'Recent pickups', (x) => x.db.all('SELECT r.id, r.outcome, r.person, r.at, c.name child, u.name staff FROM releases r JOIN children c ON c.id = r.child_id LEFT JOIN users u ON u.id = r.by_user WHERE r.school_id = ? ORDER BY r.at DESC LIMIT 60', x.p.schoolId));

// transport
route('GET', '/schools/:schoolId/transport', { school: BUS }, 'Vehicles, crew, routes and running trips', async (x) => {
  const id = x.p.schoolId, admin = x.staffRoles.includes('admin');
  return {
    vehicles: x.db.all('SELECT id, name, registration, capacity, gps_mac IS NOT NULL gps FROM vehicles WHERE school_id = ? ORDER BY name', id),
    crew: await Promise.all(x.db.all('SELECT * FROM crew WHERE school_id = ? ORDER BY name', id).map(async (c) => ({ id: c.id, name: c.name, kind: c.kind, phone: await x.vault.dec('phone', c.phone_enc), licence: admin ? c.licence : undefined }))),
    routes: x.db.all('SELECT * FROM routes WHERE school_id = ? ORDER BY departs', id).map((r) => {
      const t = x.db.get("SELECT * FROM trips WHERE route_id = ? AND status = 'running'", r.id);
      return {
        id: r.id, name: r.name, direction: r.direction, departs: r.departs, vehicleId: r.vehicle_id, driverId: r.driver_id, attendantId: r.attendant_id, stops: JSON.parse(r.stops),
        children: x.db.all(`SELECT c.id, c.name, rc.stop, (SELECT group_concat(kind) FROM trip_events te WHERE te.child_id = c.id AND te.trip_id = ?2) events FROM (SELECT child_id, stop FROM route_children WHERE route_id = ?1 UNION SELECT DISTINCT child_id, 'No longer on this route' FROM trip_events WHERE trip_id = ?2 AND child_id NOT IN (SELECT child_id FROM route_children WHERE route_id = ?1)) rc JOIN children c ON c.id = rc.child_id ORDER BY c.name`, r.id, t?.id ?? '').map((c) => ({ ...c, events: c.events ? c.events.split(',') : [] })),
        trip: t ? { id: t.id, startedAt: t.started_at, delay: t.delay_min, note: t.delay_note } : null,
      };
    }),
  };
});
route('POST', '/schools/:schoolId/vehicles', { school: ADMIN }, 'Add a vehicle', z.object({ name, registration: z.string().trim().min(4).max(15).toUpperCase(), capacity: z.int().min(1).max(80) }), (x) => { insert(x.db, 'vehicles', { id: uuid(), school_id: x.p.schoolId, ...x.body, created_at: x.now }); audit(x, 'vehicles.added', { school: x.p.schoolId, detail: x.body.registration }); });
route('POST', '/schools/:schoolId/vehicles/:id/gps-key', { school: ADMIN }, 'Make a key for this vehicle’s GPS unit. Shown once', async (x) => {
  const k = await secret(x, 'gps');
  if (!x.db.get('UPDATE vehicles SET gps_mac = ? WHERE id = ? AND school_id = ? RETURNING id', k.mac, x.p.id, x.p.schoolId)) throw notFound();
  audit(x, 'vehicle.gps_key', { school: x.p.schoolId }); return { key: k.key };
});
route('POST', '/schools/:schoolId/crew', { school: ADMIN }, 'Add a driver or attendant', z.object({ name, kind: z.enum(['driver', 'attendant']), phone, licence: z.string().trim().max(30).nullable().default(null) }), async (x) => {
  const p = await x.vault.enc('phone', x.body.phone);
  insert(x.db, 'crew', { id: uuid(), school_id: x.p.schoolId, name: x.body.name, kind: x.body.kind, phone_enc: p, licence: x.body.licence, created_at: x.now });
  audit(x, 'crew.added', { school: x.p.schoolId, detail: x.body.name });
});
const mineOrNull = (x: Ctx, table: string, id: string | null) => { if (id && !x.db.get(`SELECT 1 x FROM ${table} WHERE id = ? AND school_id = ?`, id, x.p.schoolId)) throw notFound(); return id; };
route('POST', '/schools/:schoolId/routes', { school: ADMIN }, 'Add a route', z.object({ name, direction: z.enum(['to_school', 'from_school']), departs: z.string().regex(/^\d\d:\d\d$/), vehicleId: z.string().nullable(), driverId: z.string().nullable(), attendantId: z.string().nullable(), stops: z.array(name).min(1, 'add at least one stop').max(40) }), (x) => {
  const b = x.body, id = uuid();
  insert(x.db, 'routes', { id, school_id: x.p.schoolId, name: b.name, direction: b.direction, departs: b.departs, vehicle_id: mineOrNull(x, 'vehicles', b.vehicleId), driver_id: mineOrNull(x, 'crew', b.driverId), attendant_id: mineOrNull(x, 'crew', b.attendantId), stops: JSON.stringify(b.stops), created_at: x.now });
  audit(x, 'routes.added', { school: x.p.schoolId, detail: b.name });
  return { id };
});
for (const [path, table] of [['vehicles', 'vehicles'], ['crew', 'crew'], ['routes', 'routes']] as const)
  route('DELETE', `/schools/:schoolId/${path}/:id`, { school: ADMIN }, `Remove from ${path}`, (x) => {
    if (table === 'routes' && x.db.get("SELECT 1 x FROM trips WHERE route_id = ? AND status = 'running'", x.p.id)) throw new Fail(409, 'running', 'Finish the running trip first.');
    x.db.run(`DELETE FROM ${table} WHERE id = ? AND school_id = ?`, x.p.id, x.p.schoolId); audit(x, `${path}.removed`, { school: x.p.schoolId });
  });
const ownRoute = (x: Ctx) => { const r = x.db.get('SELECT r.*, v.capacity FROM routes r LEFT JOIN vehicles v ON v.id = r.vehicle_id WHERE r.id = ? AND r.school_id = ?', x.p.routeId, x.p.schoolId); if (!r) throw notFound(); return r; };
route('POST', '/schools/:schoolId/routes/:routeId/children', { school: ADMIN }, 'Put a child on a route, or take them off', z.object({ childId: z.string(), stop: z.string().max(80).nullable() }), (x) => {
  const r = ownRoute(x), c = schoolChild(x, x.body.childId);
  if (x.body.stop === null) { x.db.run('DELETE FROM route_children WHERE route_id = ? AND child_id = ?', r.id, c.id); audit(x, 'route.child_removed', { child: c.id, school: x.p.schoolId, detail: r.name }); return; }
  if (!JSON.parse(r.stops).includes(x.body.stop)) throw new Fail(400, 'bad_stop', 'That stop is not on this route.');
  if (r.capacity && x.db.get('SELECT count(*) n FROM route_children WHERE route_id = ? AND child_id != ?', r.id, c.id)!.n >= r.capacity) throw new Fail(409, 'full', 'This vehicle has no free seat.');
  x.db.run('INSERT OR REPLACE INTO route_children VALUES (?, ?, ?)', r.id, c.id, x.body.stop);
  audit(x, 'route.child_added', { child: c.id, school: x.p.schoolId, detail: r.name });
});
const riders = (x: Ctx, routeId: string) => x.db.all('SELECT c.id, c.name FROM route_children rc JOIN children c ON c.id = rc.child_id WHERE rc.route_id = ?', routeId);
route('POST', '/schools/:schoolId/routes/:routeId/start', { school: BUS }, 'Start a trip', (x) => {
  const r = ownRoute(x);
  if (x.db.get("SELECT 1 x FROM trips WHERE route_id = ? AND status = 'running'", r.id)) throw new Fail(409, 'running', 'This trip is already running.');
  const id = uuid();
  insert(x.db, 'trips', { id, route_id: r.id, status: 'running', started_at: x.now, started_by: x.actor.id });
  for (const c of riders(x, r.id)) notify(x.db, x.now, guardiansOf(x.db, c.id), { child: c.id, title: `Bus started: ${r.name}`, body: `You will hear when ${c.name} gets on.`, link: `/children/${c.id}/school` });
  audit(x, 'trip.started', { school: x.p.schoolId, detail: r.name }); return { id };
});
const running = (x: Ctx) => { const r = ownRoute(x), t = x.db.get("SELECT * FROM trips WHERE route_id = ? AND status = 'running'", r.id); if (!t) throw new Fail(409, 'not_running', 'Start the trip first.'); return { r, t }; };
route('POST', '/schools/:schoolId/routes/:routeId/mark', { school: BUS }, 'Record that a child boarded, was absent or was dropped off', z.object({ childId: z.string(), kind: z.enum(['boarded', 'absent', 'dropped']), handedTo: z.string().trim().max(80).default('') }), (x) => {
  const { r, t } = running(x), c = [...riders(x, r.id), ...aboard(x.db, t.id)].find((k) => k.id === x.body.childId), b = x.body;
  if (!c) throw notFound();
  const did = (k: string) => !!x.db.get('SELECT 1 x FROM trip_events WHERE trip_id = ? AND child_id = ? AND kind = ?', t.id, c.id, k);
  if (did(b.kind)) return { repeat: true };
  if (b.kind === 'dropped' && !did('boarded')) throw new Fail(409, 'not_boarded', `${c.name} was never marked as boarded. Check before you go on.`);
  if (b.kind === 'dropped' && r.direction === 'from_school' && !b.handedTo) throw new Fail(400, 'handed_to', 'Say who the child was handed to.');
  if ((b.kind === 'boarded' && did('absent')) || (b.kind === 'absent' && did('boarded'))) x.db.run('DELETE FROM trip_events WHERE trip_id = ? AND child_id = ? AND kind = ?', t.id, c.id, b.kind === 'boarded' ? 'absent' : 'boarded');
  insert(x.db, 'trip_events', { id: uuid(), trip_id: t.id, child_id: c.id, kind: b.kind, handed_to: b.handedTo || null, by_user: x.actor.id, at: x.now });
  audit(x, 'trip.' + b.kind, { child: c.id, school: x.p.schoolId, detail: b.handedTo });
  const say = { boarded: [`${c.name} is on the bus`, r.name], absent: [`${c.name} did not get on the bus`, 'If you did not expect this, call the school now.'], dropped: [`${c.name} got off the bus`, b.handedTo ? `Handed to ${b.handedTo}.` : 'Dropped at school.'] }[b.kind];
  notify(x.db, x.now, guardiansOf(x.db, c.id), { child: c.id, urgent: b.kind === 'absent', title: say[0], body: say[1], link: `/children/${c.id}/school` });
});
route('POST', '/schools/:schoolId/routes/:routeId/delay', { school: BUS }, 'Tell families the bus is late', z.object({ minutes: z.int().min(0).max(240), note: z.string().max(200).default('') }), (x) => {
  // Works before the bus has started too, because that is when most delays are known.
  const r = ownRoute(x);
  x.db.run("UPDATE trips SET delay_min = ?, delay_note = ? WHERE route_id = ? AND status = 'running'", x.body.minutes, x.body.note, r.id);
  audit(x, 'trip.delay', { school: x.p.schoolId, detail: `${r.name}, ${x.body.minutes} minutes` });
  for (const c of riders(x, r.id)) notify(x.db, x.now, guardiansOf(x.db, c.id), { child: c.id, title: `${r.name} is about ${x.body.minutes} minutes late`, body: x.body.note || 'We will update you when it changes.', link: `/children/${c.id}/school` });
});
route('POST', '/schools/:schoolId/routes/:routeId/emergency', { school: BUS }, 'Raise a transport emergency for every child on board', z.object({ note: z.string().trim().min(3, 'say what happened').max(300) }), async (x) => {
  const { r, t } = running(x), box = await x.vault.enc('incident', x.body.note);
  const on = aboard(x.db, t.id), maybe = unmarked(x.db, t);
  if (!on.length && !maybe.length) throw new Fail(409, 'nobody', 'No child is on this trip.');
  audit(x, 'trip.emergency', { school: x.p.schoolId, detail: r.name });
  // Nobody has said whether these children got on, so their families must hear about it too.
  for (const c of maybe) notify(x.db, x.now, guardiansOf(x.db, c.id), { child: c.id, urgent: true, title: `Bus emergency on ${r.name}`, body: `${x.body.note} ${c.name} was not marked as on board or absent. Call the school now to check.`, link: `/children/${c.id}/school` });
  return { opened: on.map((c) => openIncident(x, c, { kind: 'transport', origin: 'school', type: 'transport', noteBox: box, ref: `trip:${t.id}:${x.now}`, schoolId: x.p.schoolId, title: `Bus emergency: ${c.name}`, body: `${r.name}: ${x.body.note}` })).length, asked: maybe.length };
});
route('POST', '/schools/:schoolId/routes/:routeId/finish', { school: BUS }, 'Finish a trip. Refused while a child is still on board', (x) => {
  const { r, t } = running(x);
  const left = aboard(x.db, t.id);
  if (left.length) throw new Fail(409, 'still_on_board', `Check the bus. Not marked as dropped off: ${left.map((l) => l.name).join(', ')}.`);
  for (const c of unmarked(x.db, t)) notMarked(x.db, x.now, { ...t, route_name: r.name, school_id: x.p.schoolId }, c);
  x.db.run("UPDATE trips SET status = 'finished', ended_at = ? WHERE id = ?", x.now, t.id); audit(x, 'trip.finished', { school: x.p.schoolId, detail: r.name });
});
route('POST', '/schools/:schoolId/missing', { school: ['admin', 'safeguarding'] }, 'Start the missing-child steps from school', z.object({ childId: z.string(), note: z.string().max(500).default('') }), async (x) => {
  const c = schoolChild(x, x.body.childId);
  const box = x.body.note ? await x.vault.enc('incident', x.body.note) : null, joined = joinMissing(x, c, box, x.p.schoolId);
  if (joined) return { id: joined, joined: true };
  return { id: openIncident(x, c, { kind: 'missing', origin: 'school', type: 'missing', noteBox: box, schoolId: x.p.schoolId, title: `${c.name} is missing from school`, body: `Raised by ${x.actor.name}. Open this now.` }) };
});
route('GET', '/schools/:schoolId/incidents', { school: ['admin', 'safeguarding'] }, 'Emergencies this school is part of', (x) => x.db.all("SELECT i.id, i.kind, i.origin, i.status, i.outcome, i.opened_at, c.name child_name FROM incidents i JOIN children c ON c.id = i.child_id JOIN enrolments e ON e.child_id = i.child_id AND e.school_id = i.school_id AND e.status = 'active' WHERE i.school_id = ? ORDER BY i.status = 'resolved', i.opened_at DESC LIMIT 100", x.p.schoolId));
route('GET', '/schools/:schoolId/history', { school: ADMIN }, 'School audit log. Safeguarding entries show that a case was touched, never whose', (x) =>
  x.db.all('SELECT a.id, a.at, a.who_name, a.action, a.detail, a.restricted, c.name child FROM audit a LEFT JOIN children c ON c.id = a.child_id WHERE a.school_id = ? AND a.id < ? ORDER BY a.id DESC LIMIT 60', x.p.schoolId, Number(x.q.before) || Number.MAX_SAFE_INTEGER)
    .map((a) => (a.restricted ? { id: a.id, at: a.at, action: a.action, who_name: 'Safeguarding', child: null, detail: '' } : a)));

// what guardians see of school life, and messages
route('GET', '/children/:childId/school-life', 'guardian', 'Attendance, pickups and bus for one child', (x) => {
  const id = x.child.id, link = enrolment(x.db, id), e = link && { school_id: link.school_id as string, name: x.db.get('SELECT name FROM schools WHERE id = ?', link.school_id)!.name };
  if (!e) return { school: null };
  return {
    school: e, attendance: x.db.all('SELECT day, status FROM attendance WHERE child_id = ? AND school_id = ? ORDER BY day DESC LIMIT 14', id, e.school_id), releases: x.db.all('SELECT outcome, person, at FROM releases WHERE child_id = ? ORDER BY at DESC LIMIT 14', id),
    buses: x.db.all("SELECT r.name, r.direction, r.departs, rc.stop, v.name vehicle, v.registration, d.name driver, t.id trip, t.delay_min, t.delay_note, t.lat, t.lng, t.fix_at FROM route_children rc JOIN routes r ON r.id = rc.route_id LEFT JOIN vehicles v ON v.id = r.vehicle_id LEFT JOIN crew d ON d.id = r.driver_id LEFT JOIN trips t ON t.route_id = r.id AND t.status = 'running' WHERE rc.child_id = ? ORDER BY r.departs", id)
      .map(({ lat, lng, ...b }) => ({ ...b, place: x.env.LIVE_LOCATION === 'on' && lat != null ? [lat, lng] : null, events: b.trip ? x.db.all('SELECT kind, handed_to, at FROM trip_events WHERE trip_id = ? AND child_id = ? ORDER BY at', b.trip, id) : [] })),
  };
});
const thread = async (x: Ctx, childId: string, schoolId: string) => Promise.all(x.db.all('SELECT id, side, author, body_enc, at FROM messages WHERE child_id = ? AND school_id = ? ORDER BY id DESC LIMIT 100', childId, schoolId).reverse().map(async (m) => ({ id: m.id, side: m.side, author: m.author, at: m.at, text: await x.vault.dec('message', m.body_enc) })));
const send = async (x: Ctx, childId: string, childName: string, schoolId: string, side: 'family' | 'school') => {
  throttle(x.db, x.now, 'msg:' + x.actor.id, 30, 10 * MINUTE);
  const box = await x.vault.enc('message', x.body.text);
  insert(x.db, 'messages', { school_id: schoolId, child_id: childId, side, author: x.actor.name, body_enc: box, at: x.now });
  audit(x, 'message.sent', { child: childId, school: schoolId });
  notify(x.db, x.now, (side === 'school' ? guardiansOf(x.db, childId) : staffOf(x.db, schoolId, 'admin', 'teacher')).filter((u) => u !== x.actor.id), { child: childId, title: `Message about ${childName}`, body: `From ${x.actor.name}`, link: side === 'school' ? `/children/${childId}/school` : `/school/${schoolId}/students/${childId}` });
};
const text = z.object({ text: z.string().trim().min(1, 'write a message').max(2000) });
const linked = (x: Ctx) => { const e = enrolment(x.db, x.child.id); if (!e) throw notFound(); return e.school_id as string; };
route('GET', '/children/:childId/messages', 'guardian', 'Messages with the school', (x) => thread(x, x.child.id, linked(x)));
route('POST', '/children/:childId/messages', 'guardian', 'Write to the school', text, (x) => send(x, x.child.id, x.child.name, linked(x), 'family'));
route('GET', '/schools/:schoolId/students/:childId/messages', { school: ['admin', 'teacher'] }, 'Messages with a family', (x) => (auditView(x, 'messages.opened', { child: schoolChild(x, x.p.childId).id, school: x.p.schoolId }), thread(x, schoolChild(x, x.p.childId).id, x.p.schoolId)));
route('POST', '/schools/:schoolId/students/:childId/messages', { school: ['admin', 'teacher'] }, 'Write to a family', text, (x) => { const c = schoolChild(x, x.p.childId); return send(x, c.id, c.name, x.p.schoolId, 'school'); });

// integrations
route('POST', '/integrations/vehicle-gps', 'machine', 'A vehicle’s GPS unit reports a position (Authorization: Bearer key)', z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }), async (x) => {
  if (x.env.LIVE_LOCATION !== 'on') throw featureOff('Live location');
  const v = x.db.get('SELECT v.id FROM vehicles v JOIN schools s ON s.id = v.school_id WHERE v.gps_mac = ? AND s.status = \'verified\'', await x.vault.mac('gps', bearer(x)));
  if (!v) throw new Fail(401, 'bad_key', 'Unknown key.');
  const t = x.db.get("UPDATE trips SET lat = ?, lng = ?, fix_at = ? WHERE status = 'running' AND route_id IN (SELECT id FROM routes WHERE vehicle_id = ?) RETURNING id", x.body.lat, x.body.lng, x.now, v.id);
  return { used: !!t };
});
const bearer = (x: Ctx) => (x.c.req.header('authorization') ?? '').replace(/^Bearer /, '');
route('POST', '/schools/:schoolId/vision-key', { school: ADMIN }, 'Make a key for an authorised camera’s analysis software. Shown once', async (x) => {
  if (x.env.VISION_EVENTS !== 'on') throw featureOff('Camera event review');
  const k = await secret(x, 'vision'); x.db.run('UPDATE schools SET vision_mac = ? WHERE id = ?', k.mac, x.p.schoolId); audit(x, 'vision.key', { school: x.p.schoolId }); return { key: k.key };
});
/** Accepts events only, never footage, from the shared engine ("engine/v1"). They carry no identity and go to safeguarding leads to check. */
route('POST', '/integrations/vision-events', 'machine', 'An authorised camera’s analysis software reports possible events (Authorization: Bearer key)',
  z.object({ contract: z.literal('engine/v1'), engineVersion: z.string().max(40), camera: z.string().trim().min(1).max(60), observedAt: z.int(), sourceSha256: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
    events: z.array(z.object({ type: z.string().max(60), confidence: z.number().min(0).max(1), startS: z.number().min(0), endS: z.number().min(0), explanation: z.string().transform((t) => t.slice(0, 400)) })).max(200) }), async (x) => {
    if (x.env.VISION_EVENTS !== 'on') throw featureOff('Camera event review');
    const s = x.db.get("SELECT id FROM schools WHERE vision_mac = ? AND status = 'verified'", await x.vault.mac('vision', bearer(x)));
    if (!s) throw new Fail(401, 'bad_key', 'Unknown key.');
    const T: Record<string, string> = { fall_suspected: 'Possible fall', physical_altercation: 'Possible physical confrontation', fire: 'Possible fire', smoke: 'Possible smoke', zone_intrusion: 'Someone entered a marked area', distress_audio: 'Possible call for help' };
    // The contract may add event types, and road events mean nothing here. Skip those, but never lose the fire alert beside them.
    const known = x.body.events.filter((e) => Object.hasOwn(T, e.type)), source = x.body.sourceSha256 ?? `${x.body.camera}:${x.body.observedAt}`;
    let raised = 0;
    for (const e of known) raised += +raise(x.db, x.now, { school: s.id, origin: 'model', rule: e.type, severity: 'attention', title: `${T[e.type]} at ${x.body.camera}`, detail: `Software thinks it may have seen this. Please check in person.${e.type === 'physical_altercation' ? ' It often misses fights and can mistake play for one, so do not rely on it.' : ''} ${e.explanation}`,
      evidence: { confidence: e.confidence, camera: x.body.camera, observed_at: x.body.observedAt, seconds: [e.startS, e.endS], source_sha256: x.body.sourceSha256, engine: x.body.engineVersion }, dedupe: `vision:${s.id}:${source}:${e.type}:${Math.round(e.startS)}`, to: staffOf(x.db, s.id, 'safeguarding'), link: `/school/${s.id}/emergency` });
    return { raised, ignored: x.body.events.length - known.length };
  });
route('GET', '/schools/:schoolId/alerts', { school: ['admin', 'safeguarding'] }, 'Alerts for the school', (x) => x.db.all('SELECT id, origin, rule, severity, title, detail, evidence, status, created_at, child_id IS NULL ours FROM alerts WHERE school_id = ?1 AND (child_id IS NULL OR child_id IN (SELECT child_id FROM enrolments WHERE school_id = ?1 AND status = \'active\')) ORDER BY created_at DESC LIMIT 100', x.p.schoolId).map((a) => ({ ...a, evidence: JSON.parse(a.evidence) })));
route('POST', '/schools/:schoolId/alerts/:id', { school: ['admin', 'safeguarding'] }, 'Mark a school alert as real or not', z.object({ status: z.enum(['confirmed', 'dismissed']) }), (x) => {
  if (!x.db.get('UPDATE alerts SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ? AND school_id = ? AND child_id IS NULL RETURNING id', x.body.status, x.actor.id, x.now, x.p.id, x.p.schoolId)) throw notFound();
});
