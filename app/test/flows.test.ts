import { beforeEach, describe, expect, it } from 'vitest';
import { totpAt } from '../worker/crypto';
import { keyOf, World } from './helpers';

let w: World;
beforeEach(async () => { w = await World.make(); });
const titles = (n: any[]) => n.map((x) => x.title);

describe('accounts', () => {
  it('needs an access code to sign up', async () => { await w.client().fails(400, 'POST', '/auth/signup', { email: 'a@b.co', name: 'A', key: keyOf('a'), code: 'WRONG', adult: true }); });
  it('locks out password guessing, then lets the right person in later', async () => {
    const u = await w.adult('Asha'), c = w.client();
    for (let i = 0; i < 10; i++) await c.fails(401, 'POST', '/auth/login', { email: u.email, key: keyOf('no' + i) });
    await c.fails(429, 'POST', '/auth/login', { email: u.email, key: keyOf('Asha') });
    w.now += 16 * 60000; await c.ok('POST', '/auth/login', { email: u.email, key: keyOf('Asha') });
  });
  it('two-step sign-in works and a code cannot be replayed', async () => {
    const u = await w.adult('Asha'), { secret } = await u.ok('POST', '/account/mfa/start', { key: keyOf('Asha') }), step = () => Math.floor(w.now / 30000);
    await u.ok('POST', '/account/mfa/confirm', { otp: await totpAt(secret, step()) });
    const c = w.client(); expect((await c.ok('POST', '/auth/login', { email: u.email, key: keyOf('Asha') })).needOtp).toBe(true); expect(c.cookie).toBe('');
    await c.fails(401, 'POST', '/auth/login', { email: u.email, key: keyOf('Asha'), otp: await totpAt(secret, step()) });
    w.now += 30000; const otp = await totpAt(secret, step());
    await c.ok('POST', '/auth/login', { email: u.email, key: keyOf('Asha'), otp }); await w.client().fails(401, 'POST', '/auth/login', { email: u.email, key: keyOf('Asha'), otp });
  });
  it('matches the published TOTP test vector', async () => { expect(await totpAt('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1)).toBe('287082'); });
  it('a recovery code resets the password once and signs everything out', async () => {
    const c = w.client(), r = await c.ok('POST', '/auth/signup', { email: 'r@example.test', name: 'R', key: keyOf('old'), code: 'test code', adult: true });
    const c2 = w.client(); await c2.ok('POST', '/auth/recover', { email: 'r@example.test', code: r.recovery[0].toLowerCase(), key: keyOf('new') });
    await c.fails(401, 'GET', '/notifications'); await w.client().fails(400, 'POST', '/auth/recover', { email: 'r@example.test', code: r.recovery[0], key: keyOf('x') });
    await w.client().ok('POST', '/auth/login', { email: 'r@example.test', key: keyOf('new') });
  });
  it('invitation and pairing codes work once and expire', async () => {
    const f = await w.family('Asha', 'Aarav'), { code } = await f.parent.ok('POST', `/children/${f.childId}/pair`);
    await w.client().ok('POST', '/pair', { code: code.toLowerCase() }); await w.client().fails(400, 'POST', '/pair', { code });
    const late = await f.parent.ok('POST', `/children/${f.childId}/pair`); w.now += 11 * 60000; await w.client().fails(400, 'POST', '/pair', { code: late.code });
  });
  it('stores no readable secrets', async () => {
    const f = await w.family('Asha', 'Aarav');
    await f.parent.ok('PUT', `/children/${f.childId}`, { medical: 'SECRETMEDICAL' }); await f.parent.ok('POST', `/children/${f.childId}/contacts`, { name: 'N', relation: 'aunt', phone: '+91 9000011111' });
    await f.child.ok('POST', '/child/reports', { category: 'bullying', audience: 'family', text: 'SECRETREPORT' }); await f.child.ok('POST', '/child/checkins', { mood: 'low', note: 'SECRETNOTE', share: false });
    const dump = JSON.stringify(w.db.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((t) => w.db.all(`SELECT * FROM ${t.name}`)));
    for (const s of ['SECRETMEDICAL', '9000011111', 'SECRETREPORT', 'SECRETNOTE', keyOf('Asha'), f.child.cookie.split('=')[1]]) expect(dump).not.toContain(s);
  });
});

describe('SOS, end to end', () => {
  it('guardian signs up, child presses SOS, people are told, someone acknowledges, it is closed and recorded', async () => {
    const f = await w.family('Asha', 'Aarav'), dad = await w.join('Rohan', (await f.parent.ok('POST', `/families/${f.familyId}/invite`, { relation: 'father' })).code);
    const aunt = await w.join('Meera', (await f.parent.ok('POST', `/children/${f.childId}/caregivers`, { relation: 'aunt' })).code);
    const { id } = await f.child.ok('POST', '/child/sos', { ref: 'press-12345', type: 'lost', note: 'Near the big gate' });
    for (const c of [f.parent, dad, aunt]) { expect(titles(await c.notes())).toContain('SOS from Aarav'); expect((await c.ok('GET', '/pulse')).urgent).toHaveLength(1); }
    expect((await f.child.ok('GET', '/child/home')).sos.status).toBe('open');
    await f.parent.fails(409, 'POST', `/incidents/${id}/resolve`, { outcome: 'safe' });
    await dad.ok('POST', `/incidents/${id}/ack`);
    expect((await f.child.ok('GET', '/child/home')).sos).toMatchObject({ status: 'acknowledged', ack_name: 'Rohan' });
    await f.child.fails(403, 'POST', `/incidents/${id}/resolve`, { outcome: 'safe' });
    await dad.ok('POST', `/incidents/${id}/step`, { step: 'called_child', note: 'He is fine' }); await dad.ok('POST', `/incidents/${id}/resolve`, { outcome: 'safe' });
    const i = await f.parent.ok('GET', `/incidents/${id}`);
    expect(i).toMatchObject({ status: 'resolved', origin: 'child', note: 'Near the big gate', ackName: 'Rohan', outcome: 'safe' });
    expect(i.events.map((e: any) => e.action)).toEqual(['opened', 'notified', 'acknowledged', 'called_child', 'resolved']);
    expect((await f.child.ok('GET', '/child/home')).sos).toBeNull();
    expect((await f.parent.ok('GET', `/children/${f.childId}/history`)).map((h: any) => h.action)).toEqual(expect.arrayContaining(['incident.sos', 'incident.acknowledged', 'incident.resolved']));
  });
  it('the same press sent twice opens one emergency, and a second press adds to it', async () => {
    const f = await w.family('Asha', 'Aarav'), r1 = await f.child.ok('POST', '/child/sos', { ref: 'press-aaaa' }), r2 = await f.child.ok('POST', '/child/sos', { ref: 'press-aaaa' }), r3 = await f.child.ok('POST', '/child/sos', { ref: 'press-bbbb', type: 'hurt' });
    expect([r2.id, r3.id]).toEqual([r1.id, r1.id]); expect(await f.parent.ok('GET', '/incidents')).toHaveLength(1);
  });
  it('keeps reminding until someone answers, and stops when they do', async () => {
    const f = await w.family('Asha', 'Aarav'), { id } = await f.child.ok('POST', '/child/sos', { ref: 'press-cccc' });
    expect(w.nextWake()).toBe(w.now + 2 * 60000);
    w.wait(1); expect((await f.parent.ok('GET', `/incidents/${id}`)).level).toBe(0);
    w.wait(1); expect((await f.parent.ok('GET', `/incidents/${id}`)).level).toBe(1); w.wait(2); expect((await f.parent.ok('GET', `/incidents/${id}`)).level).toBe(2);
    await f.parent.ok('POST', `/incidents/${id}/ack`); w.wait(30); expect((await f.parent.ok('GET', `/incidents/${id}`)).level).toBe(2);
    expect(titles(await f.parent.notes()).filter((t) => t.startsWith('Nobody'))).toHaveLength(2);
  });
  it('a child saying they are OK does not close it', async () => {
    const f = await w.family('Asha', 'Aarav'), { id } = await f.child.ok('POST', '/child/sos', { ref: 'press-dddd' });
    await f.child.ok('POST', `/child/sos/${id}/ok`); expect((await f.parent.ok('GET', `/incidents/${id}`)).status).toBe('open');
  });
  it('drops the position when location is switched off or not agreed to', async () => {
    const f = await w.family('Asha', 'Aarav'), { id } = await f.child.ok('POST', '/child/sos', { ref: 'press-eeee', at: [18.5, 73.8] });
    expect((await f.parent.ok('GET', `/incidents/${id}`)).place).toBeNull();
  });
  it('missing child: opens once, tells the school, keeps a step log', async () => {
    const f = await w.family('Asha', 'Aarav'), s = await w.school('Sunrise'); await w.enrol(f, s);
    const { id } = await s.admin.ok('POST', `/schools/${s.schoolId}/missing`, { childId: f.childId, note: 'Not in class after lunch' });
    expect(titles(await f.parent.notes())).toContain('Aarav is missing from school'); expect(await f.parent.ok('POST', `/children/${f.childId}/missing`, {})).toEqual({ id, joined: true });
    await f.parent.ok('POST', `/incidents/${id}/step`, { step: 'called_112' }); expect((await s.lead.ok('GET', `/incidents/${id}`)).events.at(-1).action).toBe('called_112');
  });
});

describe('location', () => {
  const home: [number, number] = [18.52, 73.85], school: [number, number] = [18.54, 73.85];
  const setup = async () => {
    const f = await w.family('Asha', 'Aarav'); await f.parent.ok('PUT', `/children/${f.childId}/consents/location`, { granted: true });
    const { id: zoneId } = await f.parent.ok('POST', `/children/${f.childId}/zones`, { name: 'School', lat: school[0], lng: school[1], radius: 150, onEnter: true, onExit: true });
    return { ...f, zoneId, at: (at: [number, number], accuracy = 15) => f.child.ok('POST', '/child/location', { at, accuracy }), rules: async () => (await f.parent.ok('GET', `/children/${f.childId}/alerts`)).map((a: any) => a.rule) };
  };
  it('is refused with the switch off, without consent, and outside a trip', async () => {
    const off = await World.make({ LIVE_LOCATION: 'off' }), g = await off.family('Asha', 'Aarav'); expect((await g.child.fails(403, 'POST', '/child/location', { at: home, accuracy: 5 })).code).toBe('feature_off');
    const f = await w.family('Bina', 'Bela'); expect((await f.child.fails(403, 'POST', '/child/location', { at: home, accuracy: 5 })).code).toBe('no_consent');
    await f.parent.ok('PUT', `/children/${f.childId}/consents/location`, { granted: true }); expect((await f.child.fails(409, 'POST', '/child/location', { at: home, accuracy: 5 })).code).toBe('no_trip');
  });
  it('a normal trip arrives on its own and raises no alarm', async () => {
    const t = await setup(); await t.child.ok('POST', '/child/journeys', { name: 'To school', zoneId: t.zoneId, minutes: 20, path: [home, school] });
    for (let i = 0; i <= 10; i++) { await t.at([home[0] + (0.02 * i) / 10, home[1]]); w.wait(1); }
    expect((await t.parent.ok('GET', `/children/${t.childId}/journeys`))[0].status).toBe('arrived'); expect(await t.rules()).toEqual(['zone_enter']);
  });
  it('alerts once when well off the path, and not for a vague GPS reading', async () => {
    const t = await setup(); await t.parent.ok('POST', `/children/${t.childId}/journeys`, { name: 'To school', zoneId: t.zoneId, minutes: 20, path: [home, school] });
    await t.at([18.525, 73.855], 400); expect(await t.rules()).toEqual([]);
    await t.at([18.525, 73.86], 20); await t.at([18.525, 73.861], 20); expect(await t.rules()).toEqual(['off_route']);
  });
  it('alerts for a late arrival, a long stop and a lost signal', async () => {
    const t = await setup(); await t.child.ok('POST', '/child/journeys', { name: 'Walk', zoneId: t.zoneId, minutes: 12 });
    for (let i = 0; i < 12; i++) { await t.at(home); w.wait(1); } expect(await t.rules()).toEqual(['long_stop']);
    w.wait(6); expect(await t.rules()).toContain('overdue'); w.wait(6); expect(await t.rules()).toContain('signal_lost');
    w.wait(20); expect((await t.rules()).filter((r: string) => r === 'overdue')).toHaveLength(1);
  });
  it('a caregiver without location permission sees the trip but no position', async () => {
    const t = await setup(), blind = await w.join('Carl', (await t.parent.ok('POST', `/children/${t.childId}/caregivers`, { relation: 'uncle' })).code), sees = await w.join('Dina', (await t.parent.ok('POST', `/children/${t.childId}/caregivers`, { relation: 'aunt', seeLocation: true })).code);
    await t.child.ok('POST', '/child/journeys', { name: 'Walk', minutes: 12 }); await t.at(home);
    expect(JSON.stringify(await blind.ok('GET', `/children/${t.childId}/journeys`))).not.toContain('18.52'); expect((await sees.ok('GET', `/children/${t.childId}/journeys`))[0].place).toEqual(home);
  });
  it('withdrawing consent erases positions, and old ones expire after 7 days', async () => {
    const t = await setup(); await t.child.ok('POST', '/child/journeys', { name: 'Walk', minutes: 12 }); await t.at(home); const n = () => w.db.get('SELECT count(*) n FROM locations')!.n;
    await t.parent.ok('PUT', `/children/${t.childId}/consents/location`, { granted: false }); expect(n()).toBe(0); expect(w.db.get('SELECT lat FROM journeys')!.lat).toBeNull();
    await t.parent.ok('PUT', `/children/${t.childId}/consents/location`, { granted: true }); await t.at(home); expect(n()).toBe(1); w.wait(7 * 24 * 60 + 1); expect(n()).toBe(0);
  });
});

describe('school day', () => {
  it('pickup: a code works once for the right child, a stranger is refused and the family is told', async () => {
    const s = await w.school('Sunrise'), f = await w.family('Asha', 'Aarav'), g = await w.family('Bina', 'Bela'), base = `/schools/${s.schoolId}`; await w.enrol(f, s); await w.enrol(g, s);
    await f.parent.ok('POST', `/children/${f.childId}/pickup`, { name: 'Nana', relation: 'grandfather' });
    const p = (await f.parent.ok('GET', `/children/${f.childId}`)).pickup[0], { code } = await f.parent.ok('POST', `/children/${f.childId}/pickup/${p.id}/code`);
    await s.teacher.fails(400, 'POST', `${base}/pickup-code`, { childId: g.childId, code }); // wrong child: refused, and the code is still good
    expect((await s.teacher.ok('POST', `${base}/pickup-code`, { childId: f.childId, code })).person).toBe('Nana'); await s.teacher.fails(400, 'POST', `${base}/pickup-code`, { childId: f.childId, code });
    await s.teacher.ok('POST', `${base}/pickup-id`, { childId: f.childId, personId: null, claimedName: 'Mr X' });
    const n = await f.parent.notes(); expect(n[0]).toMatchObject({ title: 'Pickup refused for Aarav', urgent: 1 }); expect(titles(n)).toContain('Aarav was collected');
    await f.parent.ok('DELETE', `/children/${f.childId}/pickup/${p.id}`); await s.teacher.fails(400, 'POST', `${base}/pickup-id`, { childId: f.childId, personId: p.id });
  });
  it('bus: boarding, hand-over and a check that nobody is left on board', async () => {
    const s = await w.school('Sunrise'), f = await w.family('Asha', 'Aarav'), base = `/schools/${s.schoolId}`; await w.enrol(f, s);
    await s.admin.ok('POST', `${base}/vehicles`, { name: 'Bus 1', registration: 'mh12ab1234', capacity: 1 }); const v = (await s.admin.ok('GET', `${base}/transport`)).vehicles[0]; expect(v.registration).toBe('MH12AB1234');
    const { id } = await s.admin.ok('POST', `${base}/routes`, { name: 'Baner', direction: 'from_school', departs: '15:30', vehicleId: v.id, driverId: null, attendantId: null, stops: ['Main gate'] }), r = `${base}/routes/${id}`;
    await s.admin.ok('POST', `${r}/children`, { childId: f.childId, stop: 'Main gate' }); const g = await w.family('Bina', 'Bela'); await w.enrol(g, s); expect((await s.admin.fails(409, 'POST', `${r}/children`, { childId: g.childId, stop: 'Main gate' })).code).toBe('full');
    await s.bus.ok('POST', `${r}/start`); await s.bus.fails(409, 'POST', `${r}/mark`, { childId: f.childId, kind: 'dropped', handedTo: 'Mum' }); await s.bus.ok('POST', `${r}/mark`, { childId: f.childId, kind: 'boarded' });
    expect((await s.bus.fails(409, 'POST', `${r}/finish`)).message).toContain('Aarav'); await s.bus.fails(400, 'POST', `${r}/mark`, { childId: f.childId, kind: 'dropped' });
    expect((await s.bus.ok('POST', `${r}/emergency`, { note: 'Minor collision' })).opened).toBe(1); expect((await f.parent.ok('GET', '/pulse')).urgent[0].kind).toBe('transport');
    await s.bus.ok('POST', `${r}/mark`, { childId: f.childId, kind: 'dropped', handedTo: 'Mum' }); await s.bus.ok('POST', `${r}/finish`);
    expect(titles(await f.parent.notes())).toEqual(expect.arrayContaining(['Bus started: Baner', 'Aarav is on the bus', 'Aarav got off the bus']));
  });
  it('GPS and camera keys work only for their own school and only when switched on', async () => {
    const s = await w.school('Sunrise'), base = `/schools/${s.schoolId}`; await s.admin.ok('POST', `${base}/vehicles`, { name: 'Bus 1', registration: 'MH12AB1234', capacity: 9 }); const v = (await s.admin.ok('GET', `${base}/transport`)).vehicles[0], { key } = await s.admin.ok('POST', `${base}/vehicles/${v.id}/gps-key`);
    expect((await w.client().ok('POST', '/integrations/vehicle-gps', { lat: 18.5, lng: 73.8 }, { authorization: `Bearer ${key}` })).used).toBe(false);
    const vk = (await s.admin.ok('POST', `${base}/vision-key`)).key, ev = { contract: 'engine/v1', engineVersion: '1.0', camera: 'Playground', observedAt: w.now, sourceSha256: 'a'.repeat(64), events: [{ type: 'fall_suspected', confidence: 0.7, startS: 3, endS: 5, explanation: 'Person low for 2 s' }] };
    await w.client().fails(401, 'POST', '/integrations/vision-events', ev, { authorization: `Bearer ${key}` });
    expect((await w.client().ok('POST', '/integrations/vision-events', ev, { authorization: `Bearer ${vk}` })).raised).toBe(1); expect((await w.client().ok('POST', '/integrations/vision-events', ev, { authorization: `Bearer ${vk}` })).raised).toBe(0);
    expect((await s.lead.ok('GET', `${base}/alerts`))[0]).toMatchObject({ origin: 'model', status: 'new', title: 'Possible fall at Playground' }); await s.teacher.fails(403, 'GET', `${base}/alerts`);
    // A real engine/v1 result carries more fields, road events and types added later. The fire in it must still get through.
    const e = (type: string) => ({ type, label: type, severity: 'high', confidence: 0.8, startS: 1, endS: 2, bbox: null, trackIds: [], explanation: 'x'.repeat(900), evidenceTimeS: 1 }), mixed = { ...ev, sourceSha256: null, events: [e('congestion'), e('added_later'), e('constructor'), e('fire'), e('physical_altercation')] };
    expect(await w.client().ok('POST', '/integrations/vision-events', mixed, { authorization: `Bearer ${vk}` })).toEqual({ raised: 2, ignored: 3 }); expect((await w.client().ok('POST', '/integrations/vision-events', mixed, { authorization: `Bearer ${vk}` })).raised).toBe(0);
    const seen = await s.lead.ok('GET', `${base}/alerts`); expect(seen.map((a: any) => a.rule)).toEqual(expect.arrayContaining(['fire', 'physical_altercation'])); expect(seen.find((a: any) => a.rule === 'physical_altercation').detail).toContain('do not rely on it');
    w.env.VISION_EVENTS = 'off'; expect((await w.client().fails(403, 'POST', '/integrations/vision-events', ev, { authorization: `Bearer ${vk}` })).code).toBe('feature_off');
  });
  it('an unverified school cannot be joined, and a platform admin needs two-step sign-in to verify it', async () => {
    const a = await w.adult('Head'), { id } = await a.ok('POST', '/schools', { name: 'New School', city: 'Pune' }), f = await w.family('Asha', 'Aarav'), code = w.db.get('SELECT join_code FROM schools')!.join_code;
    await f.parent.fails(404, 'POST', `/children/${f.childId}/school`, { code, className: '1', shareMedical: false }); await a.fails(403, 'GET', `/schools/${id}/students`);
    const p = await w.adult('Owner'); await p.fails(404, 'GET', '/platform/schools'); await p.fails(400, 'POST', '/platform/claim', { code: 'nope' }); await p.ok('POST', '/platform/claim', { code: 'admin-secret' }); expect((await p.fails(403, 'GET', '/platform/schools')).code).toBe('mfa_needed');
    const { secret } = await p.ok('POST', '/account/mfa/start', { key: keyOf('Owner') }); await p.ok('POST', '/account/mfa/confirm', { otp: await totpAt(secret, Math.floor(w.now / 30000)) });
    await p.ok('POST', `/platform/schools/${id}`, { status: 'verified', checked: 'Called the school office' }); await f.parent.ok('POST', `/children/${f.childId}/school`, { code, className: '1', shareMedical: false });
  });
  it('a report needs a safeguarding lead to exist, so it never lands nowhere', async () => {
    const s = await w.school('Sunrise'), f = await w.family('Asha', 'Aarav'); await w.enrol(f, s); w.db.run("DELETE FROM staff WHERE role = 'safeguarding'");
    expect((await f.child.fails(409, 'POST', '/child/reports', { category: 'bullying', audience: 'school', text: 'help' })).code).toBe('no_lead');
  });
});

describe('administrator panel', () => {
  const admin = async () => { const p = await w.adult('Owner'); await p.ok('POST', '/platform/claim', { code: 'admin-secret' }); const { secret } = await p.ok('POST', '/account/mfa/start', { key: keyOf('Owner') }); await p.ok('POST', '/account/mfa/confirm', { otp: await totpAt(secret, Math.floor(w.now / 30000)) }); return p; };
  it('shows notices only to the people they are for, and only while live', async () => {
    const p = await admin(), f = await w.family('Asha', 'Aarav'), s = await w.school('Sunrise'), see = async (c: any) => (await c.ok('GET', '/me')).notices.map((n: any) => n.title);
    for (const audience of ['families', 'schools', 'children', 'everyone']) await p.ok('POST', '/platform/notices', { kind: 'announcement', audience, title: 'For ' + audience, body: 'Text here', live: true });
    const { id } = await p.ok('POST', '/platform/notices', { kind: 'guidance', audience: 'everyone', title: 'Draft one', body: 'Text here', live: false });
    expect((await see(f.parent)).sort()).toEqual(['For everyone', 'For families']); expect((await see(f.child)).sort()).toEqual(['For children', 'For everyone']); expect((await see(s.teacher)).sort()).toEqual(['For everyone', 'For schools']);
    await p.ok('PUT', `/platform/notices/${id}`, { live: true }); expect(await see(f.child)).toContain('Draft one'); await p.fails(400, 'POST', '/platform/notices', { kind: 'guidance', audience: 'everyone', title: 'Bad', body: 'Text', url: 'javascript:alert(1)', live: true });
  });
  it('switches optional modules off for real, but never the safety ones', async () => {
    const p = await admin(), f = await w.family('Asha', 'Aarav'); await p.ok('PUT', '/platform/modules/wellbeing', { on: false, reason: 'Under review' });
    expect((await f.child.fails(403, 'POST', '/child/checkins', { mood: 'good', share: true })).code).toBe('module_off'); await f.child.ok('POST', '/child/sos', { ref: 'press-zzzz' });
    for (const m of ['sos', 'reports', 'contacts', 'constructor']) await p.fails(400, 'PUT', `/platform/modules/${m}`, { on: false, reason: 'trying it' });
    await p.ok('PUT', '/platform/modules/wellbeing', { on: true }); await f.child.ok('POST', '/child/checkins', { mood: 'good', share: true });
  });
  it('gives an administrator totals and nothing about any person', async () => {
    const p = await admin(), f = await w.family('Zubaida', 'Xerxes'); await f.child.ok('POST', '/child/sos', { ref: 'press-yyyy', note: 'behind the shed' }); await f.child.ok('POST', '/child/reports', { category: 'bullying', audience: 'family', text: 'secret words' });
    const all = JSON.stringify([await p.ok('GET', '/platform/panel'), await p.ok('GET', '/platform/schools'), await p.ok('GET', '/pulse'), await p.ok('GET', '/incidents'), await p.notes()]);
    for (const s of ['Zubaida', 'Xerxes', f.childId, f.familyId, 'shed', 'secret words', 'zubaida@']) expect(all).not.toContain(s); expect((await p.ok('GET', '/platform/panel')).totals.openEmergencies).toBe(1); await p.fails(404, 'GET', `/children/${f.childId}`);
  });
});

describe('wellbeing, care and links', () => {
  it('guardians see only the check-ins a child shares', async () => {
    const f = await w.family('Asha', 'Aarav'); await f.child.ok('POST', '/child/checkins', { mood: 'low', note: 'private thing', share: false }); await f.child.ok('POST', '/child/checkins', { mood: 'good', share: true });
    expect((await f.parent.ok('GET', `/children/${f.childId}/checkins`)).map((c: any) => c.mood)).toEqual(['good']); expect(await f.child.ok('GET', '/child/checkins')).toHaveLength(2);
  });
  it('works out what is likely due next from the last note', async () => {
    const f = await w.family('Asha', 'Aarav'), p = `/children/${f.childId}/care`, state = async () => (await f.parent.ok('GET', p))[0].state; await f.parent.ok('POST', p, { kind: 'meal', title: 'Meal', everyHours: 4 });
    expect(await state()).toBe('no_log'); const id = (await f.parent.ok('GET', p))[0].id; await f.parent.ok('POST', `${p}/${id}/log`, { note: 'Ate half' });
    expect(await state()).toBe('fine'); w.now += 3.6 * 3600_000; expect(await state()).toBe('soon'); w.now += 3600_000; expect(await state()).toBe('due');
  });
  it('evidence is encrypted, size-limited and follows the report’s own access rules', async () => {
    const f = await w.family('Asha', 'Aarav'), g = await w.family('Bina', 'Bela'), { id } = await f.child.ok('POST', '/child/reports', { category: 'online', audience: 'family', text: 'Look at this' });
    await f.child.ok('POST', `/reports/${id}/evidence`, { name: 'chat.png', mime: 'image/png', base64: 'aGVsbG8=' }); const e = (await f.parent.ok('GET', `/reports/${id}`)).evidence[0]; expect((await f.parent.ok('GET', `/reports/${id}/evidence/${e.id}`)).base64).toBe('aGVsbG8=');
    await g.parent.fails(404, 'GET', `/reports/${id}/evidence/${e.id}`); await f.child.fails(400, 'POST', `/reports/${id}/evidence`, { name: 'x', mime: 'text/html', base64: 'aGVsbG8=' }); expect(w.db.get('SELECT data_enc d FROM evidence')!.d).not.toContain('aGVsbG8=');
  });
});
