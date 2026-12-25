import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextWake, sweep } from '../worker/app';
import { keyOf, World, type Client } from './helpers';

/** One test for each fault the independent review found, so none of them can come back. */
let w: World;
beforeEach(async () => { w = await World.make(); });
const titles = async (c: Client) => (await c.notes()).map((n: any) => n.title as string);
const count = async (c: Client, start: string) => (await titles(c)).filter((t: string) => t.startsWith(start)).length;
const sos = (c: Client, ref: string, more = {}) => c.ok('POST', '/child/sos', { ref, ...more });
const linked = async (name = 'Sunrise') => { const s = await w.school(name), f = await w.family('Asha', 'Aarav'); await w.enrol(f, s); return { s, f, base: `/schools/${s.schoolId}` }; };
const bus = async (l: Awaited<ReturnType<typeof linked>>, direction = 'from_school') => {
  const { id } = await l.s.admin.ok('POST', `${l.base}/routes`, { name: 'Route 1', direction, departs: '15:00', vehicleId: null, driverId: null, attendantId: null, stops: ['Gate'] });
  await l.s.admin.ok('POST', `${l.base}/routes/${id}/children`, { childId: l.f.childId, stop: 'Gate' });
  return `${l.base}/routes/${id}`;
};

describe('an SOS is never lost', () => {
  it('a new press after someone answered starts the reminders again and keeps the note', async () => {
    const f = await w.family('Asha', 'Aarav'), { id } = await sos(f.child, 'press-0001'); await f.parent.ok('POST', `/incidents/${id}/ack`); w.wait(20);
    await sos(f.child, 'press-0002', { type: 'hurt', note: 'Behind the shop' });
    const i = await f.parent.ok('GET', `/incidents/${id}`); expect(i).toMatchObject({ status: 'open', level: 0, ackName: null }); expect(i.events.find((e: any) => e.action === 'said').more).toBe('Behind the shop');
    w.wait(3); expect(await count(f.parent, 'Nobody has answered')).toBe(1);
  });
  it('the same press repeated after an answer does not open it again', async () => {
    const f = await w.family('Asha', 'Aarav'), { id } = await sos(f.child, 'press-0001'); await sos(f.child, 'press-0002'); await f.parent.ok('POST', `/incidents/${id}/ack`);
    for (const r of ['press-0001', 'press-0002']) expect((await sos(f.child, r)).repeat).toBe(true); expect((await f.parent.ok('GET', `/incidents/${id}`)).status).toBe('acknowledged');
  });
  it('two presses arriving together open one emergency', async () => {
    const f = await w.family('Asha', 'Aarav'); await Promise.all([1, 2, 3].map((n) => sos(f.child, 'press-000' + n, { note: 'x' }))); expect(await f.parent.ok('GET', '/incidents')).toHaveLength(1);
  });
  it('reminders never stop while nobody answers', async () => {
    const f = await w.family('Asha', 'Aarav'); await sos(f.child, 'press-0001'); for (let i = 0; i < 60; i++) w.wait(5); const early = await count(f.parent, 'Nobody has answered');
    for (let i = 0; i < 48; i++) w.wait(60); expect(early).toBeGreaterThan(20); expect(w.db.get("SELECT count(*) n FROM notifications WHERE title LIKE 'Nobody%'")!.n).toBeGreaterThan(early + 40); expect(w.nextWake() - w.now).toBeLessThanOrEqual(60 * 60000);
  });
  it('asks again when someone answered and never closed it', async () => {
    const f = await w.family('Asha', 'Aarav'), { id } = await sos(f.child, 'press-0001'); await f.parent.ok('POST', `/incidents/${id}/ack`); w.wait(31); expect(await titles(f.parent)).toContain('Still open: Aarav');
  });
  it('says when a press was made if it arrived late, and refuses one from another child’s time on the phone', async () => {
    const f = await w.family('Asha', 'Aarav'), g = await w.family('Bina', 'Bela'); await sos(f.child, 'press-0001', { pressedAt: w.now - 14 * 60000, childId: f.childId });
    expect((await f.parent.notes())[0].body).toMatch(/Pressed at 9:16\sam/); expect((await f.child.fails(409, 'POST', '/child/sos', { ref: 'press-0009', childId: g.childId })).code).toBe('other_child');
  });
  it('a phone in use never expires, and guardians hear before an unused one does', async () => {
    const f = await w.family('Asha', 'Aarav'); for (let i = 0; i < 14; i++) { w.now += 30 * 86400000; const r = await f.child.call('GET', '/child/home'); expect(r.status).toBe(200); expect(r.headers.get('set-cookie')).toContain('Max-Age=15552000'); }
    const p = w.client(); await p.ok('POST', '/auth/login', { email: f.parent.email, key: keyOf('Asha') });
    w.wait(165 * 24 * 60); await w.client().ok('GET', '/me'); const late = w.client(); await late.ok('POST', '/auth/login', { email: f.parent.email, key: keyOf('Asha') });
    expect(await titles(late)).toContain('Open the app on Aarav’s phone'); w.wait(60); expect(await count(late, 'Open the app')).toBe(1);
  });
  it('one bad row does not stop everyone else’s reminders', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {}), f = await w.family('Asha', 'Aarav'), g = await w.family('Bina', 'Bela'); await sos(f.child, 'press-0001'); await sos(g.child, 'press-0002');
    w.db.run("UPDATE children SET prefs = 'broken' WHERE id = ?", f.childId); w.wait(3); expect(await count(g.parent, 'Nobody has answered')).toBe(1); expect(quiet).toHaveBeenCalled(); quiet.mockRestore();
  });
  it('a report of danger now is repeated until a lead works on it', async () => {
    const { s, f } = await linked(), { id } = await f.child.ok('POST', '/child/reports', { category: 'threat', audience: 'school', dangerNow: true, text: 'He is here' }); expect(w.nextWake()).toBe(w.now + 5 * 60000);
    w.wait(6); w.wait(11); expect(await count(s.lead, 'Nobody has answered a report')).toBe(2); expect(await count(f.parent, 'Nobody has answered a report')).toBe(0); expect(await count(s.admin, 'Nobody has answered a report')).toBe(0);
    await s.lead.ok('PUT', `/reports/${id}`, { status: 'in_progress' }); w.wait(60); expect(await count(s.lead, 'Nobody has answered a report')).toBe(2);
  });
});

describe('confidential means confidential', () => {
  it('a safeguarding lead never reads a school-only report by their own child, even after erasing the record', async () => {
    const { s, f, base } = await linked(), dual = f.parent; await dual.ok('POST', '/invites/accept', { code: (await s.admin.ok('POST', `${base}/staff/invite`, { role: 'safeguarding' })).code });
    const { id } = await f.child.ok('POST', '/child/reports', { category: 'violence', audience: 'school', text: 'It is at home' });
    const blind = async () => { await dual.fails(404, 'GET', `/reports/${id}`); expect(await dual.ok('GET', `${base}/reports`)).toEqual([]); expect((await dual.ok('GET', base)).counts.cases).toBe(0); expect((await titles(dual)).filter((t: string) => /safeguarding report|report was|case/i.test(t))).toEqual([]); };
    await blind(); expect((await s.lead.ok('GET', `/reports/${id}`)).leads.map((l: any) => l.id)).toEqual([s.lead.id]); await s.lead.fails(400, 'PUT', `/reports/${id}`, { assignedTo: dual.id });
    await dual.ok('DELETE', `/children/${f.childId}`, { confirmName: 'Aarav' }); await blind(); await s.lead.ok('GET', `/reports/${id}`);
  });
  it('tells the child when the only lead is also family, instead of sending it', async () => {
    const admin = await w.adult('Head'), schoolId = (await admin.ok('POST', '/schools', { name: 'Small', city: 'Pune' })).id; w.db.run("UPDATE schools SET status = 'verified'");
    const f = await w.family('Asha', 'Aarav'); await f.parent.ok('POST', '/invites/accept', { code: (await admin.ok('POST', `/schools/${schoolId}/staff/invite`, { role: 'safeguarding' })).code });
    await w.enrol(f, { admin, schoolId, code: (await admin.ok('GET', `/schools/${schoolId}`)).joinCode }); expect((await f.child.fails(409, 'POST', '/child/reports', { category: 'other', audience: 'school', text: 'help me' })).message).toContain('did not send');
  });
  it('sends nothing to a suspended school, and tells its families', async () => {
    const { s, f } = await linked(), boss = await w.adult('Boss'); await boss.ok('POST', '/platform/claim', { code: 'admin-secret' }); w.db.run('UPDATE users SET totp_on = 1 WHERE id = ?', boss.id);
    await boss.ok('POST', `/platform/schools/${s.schoolId}`, { status: 'suspended', checked: 'closed down' }); expect(await titles(f.parent)).toContain('Sunrise is paused here');
    await f.child.fails(400, 'POST', '/child/reports', { category: 'other', audience: 'school', text: 'help me' }); await f.parent.fails(404, 'POST', `/children/${f.childId}/messages`, { text: 'hello' });
    const { id } = await f.parent.ok('POST', `/children/${f.childId}/missing`, {}); expect(w.db.get('SELECT school_id FROM incidents WHERE id = ?', id)!.school_id).toBeNull();
  });
  it('a second phone connected as the child shows no private check-ins, and the child sees that it exists', async () => {
    const f = await w.family('Asha', 'Aarav'); await f.child.ok('POST', '/child/checkins', { mood: 'low', note: 'private', share: false });
    const spy = w.client(); await spy.ok('POST', '/pair', { code: (await f.parent.ok('POST', `/children/${f.childId}/pair`)).code }); expect(await spy.ok('GET', '/child/checkins')).toEqual([]); expect(await f.child.ok('GET', '/child/checkins')).toHaveLength(1);
    expect((await f.child.ok('GET', '/child/home')).devices.map((d: any) => d.thisOne).sort()).toEqual([false, true]);
  });
  it('removing a guardian asks about phones they connected, and can disconnect them', async () => {
    const f = await w.family('Asha', 'Aarav'), dad = await w.join('Rohan', (await f.parent.ok('POST', `/families/${f.familyId}/invite`, { relation: 'father' })).code), spy = w.client(); await spy.ok('POST', '/pair', { code: (await dad.ok('POST', `/children/${f.childId}/pair`)).code });
    const path = `/families/${f.familyId}/guardians/${dad.id}`; expect((await f.parent.fails(409, 'DELETE', path)).code).toBe('phones'); await f.parent.ok('DELETE', path + '?phones=disconnect'); await spy.fails(401, 'GET', '/child/home'); await f.child.ok('GET', '/child/home');
  });
  it('a removed administrator cannot come back with their own invitation', async () => {
    const { s, base } = await linked(), second = await w.join('Second', (await s.admin.ok('POST', `${base}/staff/invite`, { role: 'admin' })).code), { code } = await second.ok('POST', `${base}/staff/invite`, { role: 'admin' });
    await s.admin.ok('DELETE', `${base}/staff/${second.id}/admin`); await second.fails(400, 'POST', '/invites/accept', { code });
  });
  it('an administrator cannot add themselves to an existing safeguarding team, and the last lead stays', async () => {
    const { s, base } = await linked(); await s.admin.fails(403, 'POST', '/invites/accept', { code: (await s.admin.ok('POST', `${base}/staff/invite`, { role: 'safeguarding' })).code });
    expect((await s.admin.fails(409, 'DELETE', `${base}/staff/${s.lead.id}/safeguarding`)).code).toBe('last_lead');
  });
  it('a school loses emergencies and messages about a child the moment the link ends', async () => {
    const { s, f, base } = await linked(), { id } = await f.parent.ok('POST', `/children/${f.childId}/missing`, {}); await f.parent.ok('POST', `/children/${f.childId}/messages`, { text: 'hello' }); await s.admin.ok('GET', `/incidents/${id}`);
    await f.parent.ok('DELETE', `/children/${f.childId}/school`); await s.admin.fails(404, 'GET', `/incidents/${id}`); expect((await s.admin.ok('GET', '/pulse')).urgent).toEqual([]); expect(await s.admin.ok('GET', `${base}/incidents`)).toEqual([]);
    expect(JSON.stringify(await s.admin.notes())).not.toContain('Aarav');
  });
  it('someone who left keeps no report they once filed', async () => {
    const { s, f, base } = await linked(), dad = await w.join('Rohan', (await f.parent.ok('POST', `/families/${f.familyId}/invite`, { relation: 'father' })).code), a = await dad.ok('POST', `/children/${f.childId}/reports`, { category: 'other', audience: 'school', text: 'worried' }), b = await s.teacher.ok('POST', `${base}/reports`, { childId: f.childId, category: 'other', audience: 'school', text: 'worried' });
    await dad.ok('GET', `/reports/${a.id}`); await s.teacher.ok('GET', `/reports/${b.id}`); await f.parent.ok('DELETE', `/families/${f.familyId}/guardians/${dad.id}`); await s.admin.ok('DELETE', `${base}/staff/${s.teacher.id}/teacher`);
    await dad.fails(404, 'GET', `/reports/${a.id}`); await s.teacher.fails(404, 'GET', `/reports/${b.id}`);
  });
  it('with two guardians only the family’s owner can erase a child, and the other is told', async () => {
    const f = await w.family('Asha', 'Aarav'), dad = await w.join('Rohan', (await f.parent.ok('POST', `/families/${f.familyId}/invite`, { relation: 'father' })).code); await dad.fails(403, 'DELETE', `/children/${f.childId}`, { confirmName: 'Aarav' });
    await f.parent.ok('DELETE', `/children/${f.childId}`, { confirmName: 'Aarav' }); expect(await titles(dad)).toContain('Aarav’s record was erased');
  });
  it('a family can be handed over, and then its first owner can leave', async () => {
    const f = await w.family('Asha', 'Aarav'), dad = await w.join('Rohan', (await f.parent.ok('POST', `/families/${f.familyId}/invite`, { relation: 'father' })).code); await dad.fails(403, 'POST', `/families/${f.familyId}/owner`, { userId: dad.id });
    await f.parent.ok('POST', `/families/${f.familyId}/owner`, { userId: dad.id }); await dad.ok('DELETE', `/families/${f.familyId}/guardians/${f.parent.id}?phones=keep`); await f.parent.fails(404, 'GET', `/children/${f.childId}`);
  });
});

describe('the bus', () => {
  it('a child whose school link ends mid-trip can still be marked off', async () => {
    const l = await linked(), r = await bus(l); await l.s.bus.ok('POST', `${r}/start`); await l.s.bus.ok('POST', `${r}/mark`, { childId: l.f.childId, kind: 'boarded' }); await l.f.parent.ok('DELETE', `/children/${l.f.childId}/school`);
    expect((await l.s.bus.ok('GET', `${l.base}/transport`)).routes[0].children).toHaveLength(1); await l.s.bus.fails(409, 'POST', `${r}/finish`); await l.s.bus.ok('POST', `${r}/mark`, { childId: l.f.childId, kind: 'dropped', handedTo: 'Asha' }); await l.s.bus.ok('POST', `${r}/finish`);
  });
  it('a child nobody marked raises an alert, once', async () => {
    const l = await linked(), r = await bus(l); await l.s.bus.ok('POST', `${r}/start`); w.wait(31); w.wait(5); await l.s.bus.ok('POST', `${r}/finish`); expect(await count(l.f.parent, 'Nobody marked Aarav')).toBe(1);
  });
  it('a bus emergency before anyone is marked still reaches the family', async () => {
    const l = await linked(), r = await bus(l); await l.s.bus.ok('POST', `${r}/start`); expect(await l.s.bus.ok('POST', `${r}/emergency`, { note: 'Accident near the bridge' })).toEqual({ opened: 0, asked: 1 }); expect(await titles(l.f.parent)).toContain('Bus emergency on Route 1');
  });
  it('asks staff about a bus that never left, on school days only, and warns about one that never ends', async () => {
    const l = await linked(), r = await bus(l); expect(w.nextWake()).toBeLessThanOrEqual(w.now + 6 * 3600000); w.wait(5 * 60 + 40); expect(w.nextWake()).toBe(w.now + 5 * 60000); w.wait(6); w.wait(6); expect(await count(l.s.bus, 'Route 1 has not started')).toBe(1); expect(await count(l.f.parent, 'Route 1 has not')).toBe(0);
    await l.s.bus.ok('POST', `${r}/delay`, { minutes: 30 }); expect(await titles(l.f.parent)).toContain('Route 1 is about 30 minutes late');
    await l.s.bus.ok('POST', `${r}/start`); await l.s.bus.ok('POST', `${r}/mark`, { childId: l.f.childId, kind: 'boarded' }); w.wait(181); expect(await titles(l.f.parent)).toContain('Aarav is still marked as on the bus');
    const sat = await World.make(); sat.now = Date.UTC(2027, 0, 16, 10, 0); sweep(sat.db, sat.now, true); expect(nextWake(sat.db, sat.now)).toBe(sat.now + 6 * 3600000);
  });
  it('a refused pickup reaches staff with a page they can open', async () => {
    const l = await linked(); await l.s.teacher.ok('POST', `${l.base}/pickup-id`, { childId: l.f.childId, personId: null, claimedName: 'Mr X' }); expect((await l.s.lead.notes()).find((n: any) => n.title.startsWith('Pickup refused')).link).toBe(`/school/${l.s.schoolId}/reports`); expect((await l.s.lead.ok('GET', `${l.base}/alerts`))[0].ours).toBe(0);
  });
});

describe('smaller faults', () => {
  it('last trip’s position does not raise an alarm on the next one', async () => {
    const f = await w.family('Asha', 'Aarav'); await f.parent.ok('PUT', `/children/${f.childId}/consents/location`, { granted: true }); await f.parent.ok('POST', `/children/${f.childId}/zones`, { name: 'School', lat: 18.54, lng: 73.85, radius: 150, onEnter: true, onExit: true });
    const go = async (at: number[]) => { const { id } = await f.child.ok('POST', '/child/journeys', { name: 'Walk', minutes: 20 }); await f.child.ok('POST', '/child/location', { at, accuracy: 10 }); await f.child.ok('POST', `/child/journeys/${id}/arrived`); };
    await go([18.54, 73.85]); await go([18.52, 73.85]); expect((await f.parent.ok('GET', `/children/${f.childId}/alerts`)).map((a: any) => a.rule)).not.toContain('zone_exit');
  });
  it('two people saving different things at once both keep theirs', async () => {
    const f = await w.family('Asha', 'Aarav'); await Promise.all([f.parent.ok('PUT', `/children/${f.childId}`, { medical: 'Peanuts' }), f.parent.ok('PUT', `/children/${f.childId}`, { prefs: { escalateMin: 5 } }), f.parent.ok('PUT', `/children/${f.childId}`, { name: 'Aarav K' })]);
    expect(await f.parent.ok('GET', `/children/${f.childId}`)).toMatchObject({ name: 'Aarav K', medical: 'Peanuts', prefs: { escalateMin: 5 } });
  });
  it('a strange Origin header is refused, not an error', async () => { const f = await w.family('Asha', 'Aarav'); for (const origin of ['null', '%%', 'https://evil.example']) await f.child.fails(403, 'POST', '/child/sos', { ref: 'press-0001' }, { origin }); });
  it('daily limits hold for the day', async () => { const a = await w.adult('Asha'); for (let i = 0; i < 3; i++) await a.ok('POST', '/schools', { name: 'S' + i, city: 'Pune' }); w.wait(120); await a.fails(429, 'POST', '/schools', { name: 'S4', city: 'Pune' }); });
  it('a trip nobody ended is closed, and the family is told', async () => { const f = await w.family('Asha', 'Aarav'); await f.child.ok('POST', '/child/journeys', { name: 'Walk', minutes: 10 }); w.wait(13 * 60); expect(await titles(f.parent)).toContain('Trip closed without an arrival: Walk'); await f.child.ok('POST', '/child/journeys', { name: 'Again', minutes: 10 }); });
  it('taking back agreement to check-ins or to the school switches them off', async () => {
    const { f, s } = await linked(); await f.parent.ok('PUT', `/children/${f.childId}/consents/wellbeing`, { granted: false }); await f.child.fails(403, 'POST', '/child/checkins', { mood: 'low', share: false }); expect((await f.child.ok('GET', '/child/home')).wellbeing).toBe(false);
    await f.parent.ok('PUT', `/children/${f.childId}/consents/school`, { granted: false }); expect(await s.admin.ok('GET', `/schools/${s.schoolId}/students`)).toEqual([]);
  });
  it('views and changes that matter are in the history', async () => {
    const { f, s, base } = await linked(), aunt = await w.join('Meera', (await f.parent.ok('POST', `/children/${f.childId}/caregivers`, { relation: 'aunt' })).code), { id } = await sos(f.child, 'press-0001');
    await aunt.ok('GET', `/children/${f.childId}`); await aunt.ok('GET', `/incidents/${id}`); await aunt.ok('GET', `/incidents/${id}`); await s.teacher.ok('POST', `${base}/attendance`, { childId: f.childId, status: 'late' }); await s.teacher.ok('POST', `${base}/students/${f.childId}/messages`, { text: 'hi' });
    const h = await f.parent.ok('GET', `/children/${f.childId}/history`); for (const a of ['caregiver.invited', 'child.opened', 'incident.opened', 'attendance.late', 'message.sent']) expect(h.map((x: any) => x.action)).toContain(a); expect(h.filter((x: any) => x.action === 'incident.opened')).toHaveLength(1);
  });
  it('password change signs out other devices; an account is not deleted while a child depends on it', async () => {
    const f = await w.family('Asha', 'Aarav'), other = w.client(); await other.ok('POST', '/auth/login', { email: f.parent.email, key: keyOf('Asha') }); await f.parent.fails(400, 'POST', '/account/password', { key: keyOf('no'), newKey: keyOf('new') }); await f.parent.ok('POST', '/account/password', { key: keyOf('Asha'), newKey: keyOf('new') });
    await other.fails(401, 'GET', '/pulse'); await f.parent.ok('GET', '/pulse'); await f.parent.fails(409, 'POST', '/account/delete', { key: keyOf('new') });
    await f.parent.ok('DELETE', `/children/${f.childId}`, { confirmName: 'Aarav' }); await f.parent.ok('POST', '/account/delete', { key: keyOf('new') }); expect(w.db.all('SELECT id FROM users')).toEqual([]);
  });
});
