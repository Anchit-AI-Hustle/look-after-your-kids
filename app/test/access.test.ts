import { beforeAll, describe, expect, it } from 'vitest';
import { registry } from '../worker/app';
import { World, type Client } from './helpers';

/**
 * Walks every route the server has, as every kind of stranger. A new route is covered the moment it is registered.
 * Bodies are deliberately empty: access is decided before the body is read, so a stranger must get 401/403/404, never 400.
 */
type Fam = Awaited<ReturnType<World['family']>>; type Sch = Awaited<ReturnType<World['school']>>;
let w: World, a: Fam, b: Fam, s1: Sch, s2: Sch, caregiverOfB: Client, incident: string, report: string, secretReport: string, secretCode: string;
const nobody = () => w.client();
const fill = (path: string) => path.replace(':childId', a.childId).replace(':familyId', a.familyId).replace(':schoolId', s1.schoolId).replace(/:(userId|routeId|purpose|lesson|role|eid|code)/g, 'x')
  .replace(':id', path.startsWith('/reports') ? secretReport : path.startsWith('/incidents') ? incident : 'x');
const refused = [401, 403, 404];

beforeAll(async () => {
  w = await World.make();
  a = await w.family('Asha', 'Aarav'); b = await w.family('Bina', 'Bela');
  s1 = await w.school('Sunrise'); s2 = await w.school('Moonlight');
  await w.enrol(a, s1); await w.enrol(b, s2);
  caregiverOfB = await w.join('Carl', (await b.parent.ok('POST', `/children/${b.childId}/caregivers`, { relation: 'uncle' })).code);
  await a.parent.ok('PUT', `/children/${a.childId}`, { prefs: { sosNotifySchool: true } });
  incident = (await a.child.ok('POST', '/child/sos', { ref: 'press-0001' })).id;
  report = (await a.child.ok('POST', '/child/reports', { category: 'bullying', audience: 'both', text: 'They took my bag' })).id;
  ({ id: secretReport, code: secretCode } = await a.child.ok('POST', '/child/reports', { category: 'other', audience: 'school', text: 'I am scared at home' }));
});

describe('every route refuses strangers', () => {
  const guarded = registry.filter((r) => r.policy !== 'open' && r.policy !== 'machine');
  it('covers a realistic number of routes', () => expect(guarded.length).toBeGreaterThan(90));
  it.each(guarded.map((r) => [r.method, r.path] as const))('signed out: %s %s', async (m, p) => { expect((await nobody().call(m, fill(p), m === 'GET' ? undefined : {})).status).toBe(401); });
  const scoped = guarded.filter((r) => r.policy !== 'adult' && r.policy !== 'child');
  const strangers: [string, () => Client][] = [['another parent', () => b.parent], ['another school’s admin', () => s2.admin], ['another school’s safeguarding lead', () => s2.lead], ['another family’s caregiver', () => caregiverOfB], ['another child', () => b.child]];
  for (const [who, c] of strangers) it.each(scoped.map((r) => [r.method, r.path] as const))(`${who}: %s %s`, async (m, p) => { expect(refused).toContain((await c().call(m, fill(p), m === 'GET' ? undefined : {})).status); });
  it.each(guarded.filter((r) => r.policy !== 'child' && r.policy !== 'incident' && r.policy !== 'report').map((r) => [r.method, r.path] as const))('the child’s own device cannot act as an adult: %s %s', async (m, p) => { expect(refused).toContain((await a.child.call(m, fill(p), m === 'GET' ? undefined : {})).status); });
  it.each(guarded.filter((r) => r.policy === 'child').map((r) => [r.method, r.path] as const))('a parent cannot act as the child: %s %s', async (m, p) => { expect((await a.parent.call(m, fill(p), m === 'GET' ? undefined : {})).status).toBe(403); });
});

describe('machine routes need their own key', () => {
  it.each(['/integrations/vehicle-gps', '/integrations/vision-events'])('%s', async (p) => {
    const body = p.includes('gps') ? { lat: 1, lng: 1 } : { contract: 'engine/v1', engineVersion: '1', camera: 'Gate', observedAt: 1, sourceSha256: 'a'.repeat(64), events: [] };
    expect((await nobody().call('POST', p, body)).status).toBe(401);
    expect((await a.parent.call('POST', p, body, { authorization: 'Bearer nope' })).status).toBe(401);
  });
});

describe('lists never leak across families or schools', () => {
  it('a parent only ever sees their own child', async () => {
    const all = JSON.stringify([await b.parent.ok('GET', '/me'), await b.parent.ok('GET', '/incidents'), await b.parent.ok('GET', '/pulse'), await b.parent.notes()]);
    expect(all).not.toContain('Aarav'); expect(all).not.toContain(a.childId);
  });
  it('a school only sees its own students', async () => {
    const seen = JSON.stringify([await s2.admin.ok('GET', `/schools/${s2.schoolId}/students`), await s2.admin.ok('GET', `/schools/${s2.schoolId}/incidents`), await s2.lead.ok('GET', `/schools/${s2.schoolId}/reports`), await s2.admin.ok('GET', '/pulse')]);
    expect(seen).toContain('Bela'); expect(seen).not.toContain('Aarav');
  });
  it('naming another school’s child inside a valid request does not work', async () => {
    await s2.admin.fails(404, 'POST', `/schools/${s2.schoolId}/attendance`, { childId: a.childId, status: 'absent' });
    await s2.admin.fails(404, 'POST', `/schools/${s2.schoolId}/missing`, { childId: a.childId });
    await s2.admin.fails(404, 'GET', `/schools/${s2.schoolId}/students/${a.childId}`);
    await s2.bus.fails(404, 'POST', `/schools/${s2.schoolId}/pickup-code`, { childId: a.childId, code: 'AAAAAA' });
    await s2.teacher.fails(404, 'POST', `/schools/${s2.schoolId}/reports`, { childId: a.childId, category: 'other', audience: 'school', text: 'hello' });
  });
  it('one parent cannot delete another family’s row by guessing its id', async () => {
    await a.parent.ok('POST', `/children/${a.childId}/contacts`, { name: 'Nani', relation: 'grandmother', phone: '+91 98765 43210' });
    const id = (await a.parent.ok('GET', `/children/${a.childId}`)).contacts[0].id;
    await b.parent.ok('DELETE', `/children/${b.childId}/contacts/${id}`);
    expect((await a.parent.ok('GET', `/children/${a.childId}`)).contacts).toHaveLength(1);
  });
});

describe('roles inside the right school', () => {
  it('only safeguarding leads read cases, not admins or teachers', async () => {
    await s1.lead.ok('GET', `/reports/${report}`);
    for (const c of [s1.admin, s1.teacher, s1.bus]) { await c.fails(404, 'GET', `/reports/${report}`); await c.fails(403, 'GET', `/schools/${s1.schoolId}/reports`); }
  });
  it('transport staff see no child until that child rides a route', async () => {
    expect(await s1.bus.ok('GET', `/schools/${s1.schoolId}/students`)).toEqual([]);
    await s1.bus.fails(404, 'GET', `/schools/${s1.schoolId}/students/${a.childId}`);
  });
  it('an emergency reaches admins and leads, not teachers', async () => {
    await s1.admin.ok('GET', `/incidents/${incident}`); await s1.lead.ok('GET', `/incidents/${incident}`); await s1.teacher.fails(404, 'GET', `/incidents/${incident}`);
  });
  it('medical notes stay hidden unless guardians chose to share them', async () => {
    await a.parent.ok('PUT', `/children/${a.childId}`, { medical: 'Peanut allergy' });
    const r = await s1.teacher.ok('GET', `/schools/${s1.schoolId}/students/${a.childId}`);
    expect(r.medicalShared).toBe(false); expect(JSON.stringify(r)).not.toContain('Peanut');
  });
  it('a suspended school loses everything at once', async () => {
    w.db.run("UPDATE schools SET status = 'suspended' WHERE id = ?", s1.schoolId);
    await s1.admin.fails(403, 'GET', `/schools/${s1.schoolId}/students`); await s1.lead.fails(404, 'GET', `/reports/${report}`); await s1.admin.fails(404, 'GET', `/incidents/${incident}`);
    expect((await s1.admin.ok('GET', '/pulse')).urgent).toEqual([]);
    w.db.run("UPDATE schools SET status = 'verified' WHERE id = ?", s1.schoolId);
  });
});

describe('a report the child sent only to school', () => {
  it('is invisible to guardians everywhere', async () => {
    await a.parent.fails(404, 'GET', `/reports/${secretReport}`);
    const seen = JSON.stringify([await a.parent.ok('GET', `/children/${a.childId}/reports`), await a.parent.notes(), await a.parent.ok('GET', `/children/${a.childId}/history`), await a.parent.ok('GET', `/children/${a.childId}/export`)]);
    expect(seen).not.toContain(secretReport); expect(seen).not.toContain('scared'); expect(seen).not.toContain('report.');
  });
  it('does not notify guardians when the school works on it', async () => {
    const before = (await a.parent.notes()).length;
    await s1.lead.ok('POST', `/reports/${secretReport}/updates`, { text: 'We will talk tomorrow', shared: true });
    await s1.lead.ok('PUT', `/reports/${secretReport}`, { status: 'in_progress' });
    expect((await a.parent.notes()).length).toBe(before);
  });
  it('lets the child read shared replies but not team notes', async () => {
    await s1.lead.ok('POST', `/reports/${secretReport}/updates`, { text: 'TEAM ONLY', shared: false });
    const r = await a.child.ok('GET', `/reports/${secretReport}`, undefined, { 'x-report-code': secretCode });
    expect(r.updates.map((u: any) => u.text)).toEqual(['We will talk tomorrow']);
  });
  it('does not show on the child’s own phone without the code they were given', async () => {
    expect(JSON.stringify(await a.child.ok('GET', '/child/reports'))).not.toContain(secretReport);
    await a.child.fails(404, 'GET', `/reports/${secretReport}`); await a.child.fails(404, 'POST', `/reports/${secretReport}/updates`, { text: 'x' }, { 'x-report-code': 'AAAAAA' });
    await a.child.fails(400, 'POST', '/child/reports/open', { code: 'WRONG2' }); expect((await a.child.ok('POST', '/child/reports/open', { code: secretCode.toLowerCase() })).id).toBe(secretReport);
    expect((await a.child.ok('GET', '/child/reports')).map((r: any) => r.id)).toEqual([report]);
  });
  it('shows a school admin that something was touched, never whose', async () => {
    const h = await s1.admin.ok('GET', `/schools/${s1.schoolId}/history`), r = h.filter((e: any) => e.action.startsWith('report.'));
    expect(r.length).toBeGreaterThan(0); for (const e of r) { expect(e.child).toBeNull(); expect(e.who_name).toBe('Safeguarding'); }
  });
  it('survives a guardian erasing the child', async () => {
    const f = await w.family('Dev', 'Diya'); await w.enrol(f, s1);
    const id = (await f.child.ok('POST', '/child/reports', { category: 'violence', audience: 'school', text: 'Please help' })).id;
    await f.parent.ok('DELETE', `/children/${f.childId}`, { confirmName: 'Diya' });
    const r = await s1.lead.ok('GET', `/reports/${id}`); expect(r.child).toBe('Diya'); expect(r.text).toBe('Please help');
    await f.child.fails(401, 'GET', '/child/home');
  });
});

describe('sessions and requests', () => {
  it('refuses writes that did not come from our pages', async () => {
    expect((await a.parent.call('POST', '/families', { name: 'x', relation: 'y' }, { 'x-layk': '' })).status).toBe(403);
    expect((await a.parent.call('POST', '/families', { name: 'x', relation: 'y' }, { origin: 'https://evil.example' })).status).toBe(403);
  });
  it('sets a cookie scripts cannot read', async () => {
    const r = await w.client().call('POST', '/auth/login', { email: a.parent.email, key: Buffer.from('Asha'.padEnd(32, '.')).toString('hex') });
    expect(r.headers.get('set-cookie')).toMatch(/^__Host-layk=.*Path=\/.*HttpOnly.*Secure.*SameSite=Lax/i);
  });
  it('a removed caregiver loses access at once', async () => {
    await caregiverOfB.ok('GET', `/children/${b.childId}`);
    await b.parent.ok('DELETE', `/children/${b.childId}/caregivers/${caregiverOfB.id}`);
    await caregiverOfB.fails(404, 'GET', `/children/${b.childId}`);
  });
  it('a caregiver sees contacts and medical notes but not settings, history or reports', async () => {
    const c = await w.join('Kavi', (await b.parent.ok('POST', `/children/${b.childId}/caregivers`, { relation: 'nanny', until: w.now + 3600_000 })).code), r = await c.ok('GET', `/children/${b.childId}`);
    expect(r.prefs).toBeUndefined(); expect(r.pickup).toBeUndefined();
    for (const p of ['history', 'reports', 'checkins', 'alerts', 'export', 'zones']) await c.fails(404, 'GET', `/children/${b.childId}/${p}`);
    w.now += 3601_000; await c.fails(404, 'GET', `/children/${b.childId}`); w.now -= 3601_000;
  });
});
