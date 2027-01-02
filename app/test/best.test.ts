import { beforeEach, describe, expect, it } from 'vitest';
import { heard, moved, type Level } from '../src/room-math';
import { deliver } from '../worker/push';
import { Vault } from '../worker/crypto';
import { World, type Client } from './helpers';

const ON = { ROOM_MONITOR: 'on', PHONE_ALERTS: 'on', PLACE_SEARCH: 'on' }, FCM = 'https://fcm.googleapis.com/fcm/send/abc', H = 60;
let w: World, sent: { url: string; init: any }[], answer: (url: string) => Response;
beforeEach(async () => { w = await World.make(ON); sent = []; answer = () => new Response(null, { status: 201 }); w.net = async (url, init) => { sent.push({ url: String(url), init }); return answer(String(url)); }; });
const send = async () => deliver({ db: w.db, vault: await Vault.open(w.env.APP_KEY), env: w.env, now: w.now, net: w.net, nap: async () => {} });
const titles = async (c: Client) => (await c.notes()).map((n: any) => n.title);

describe('daily care learns from notes', () => {
  const start = async (kind: string, everyHours: number) => { const f = await w.family('Asha', 'Aarav'), p = `/children/${f.childId}/care`; await f.parent.ok('POST', p, { kind, title: 'It', everyHours }); const get = async () => (await f.parent.ok('GET', p))[0], id = (await get()).id; return { f, get, log: () => f.parent.ok('POST', `${p}/${id}/log`, {}) }; };
  it('uses the real rhythm after four notes, and says so', async () => {
    const r = await start('meal', 4); for (let i = 0; i < 3; i++) { await r.log(); w.wait(3 * H); } expect(await r.get()).toMatchObject({ learned: false, usualHours: 4 });
    await r.log(); expect(await r.get()).toMatchObject({ learned: true, usualHours: 3, state: 'fine', lastDay: 4, dueAt: w.now + 3 * H * 60000 }); w.wait(3 * H); expect((await r.get()).state).toBe('due');
  });
  it('ignores the night and double taps', async () => { const r = await start('meal', 4); for (const gap of [3, 3, 11, 0.02, 3, 3]) { await r.log(); w.wait(gap * H); } await r.log(); expect(await r.get()).toMatchObject({ learned: true, usualHours: 3 }); });
  it('never moves a medicine time', async () => { const r = await start('medicine', 8); for (let i = 0; i < 6; i++) { await r.log(); w.wait(5 * H); } expect(await r.get()).toMatchObject({ learned: false, usualHours: 8 }); });
  it('never strays more than half from what the parent set', async () => { const r = await start('sleep', 8); for (let i = 0; i < 6; i++) { await r.log(); w.wait(2.5 * H); } expect((await r.get()).usualHours).toBe(4); });
});

describe('phone alerts', () => {
  const on = async (c: Client, endpoint = FCM) => c.ok('POST', '/account/push', { endpoint });
  it('sends one signed, empty message for an SOS, and nothing that names a child', async () => {
    const f = await w.family('Asha', 'Aarav'), { key } = await f.parent.ok('GET', '/account/push'); await on(f.parent); await f.child.ok('POST', '/child/sos', { ref: 'press-0001' }); await send(); await send();
    expect(sent).toHaveLength(1); const { url, init } = sent[0], h = init.headers; expect(url).toBe(FCM); expect(init.body).toBeUndefined(); expect(h).toMatchObject({ TTL: '3600', Urgency: 'high' }); expect(JSON.stringify(init)).not.toContain('Aarav');
    const [, t, k] = h.Authorization.match(/^vapid t=(.+), k=(.+)$/)!; expect(k).toBe(key);
    const [a, b, s] = t.split('.'), claims = JSON.parse(Buffer.from(b, 'base64url').toString()); expect(claims.aud).toBe('https://fcm.googleapis.com'); expect(claims.exp * 1000 - w.now).toBeLessThanOrEqual(24 * 3600_000); expect(claims.exp * 1000).toBeGreaterThan(w.now);
    const pub = await crypto.subtle.importKey('raw', Buffer.from(key, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']); expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, Buffer.from(s, 'base64url'), Buffer.from(`${a}.${b}`))).toBe(true);
  });
  it('sends every reminder while nobody answers', async () => { const f = await w.family('Asha', 'Aarav'); await on(f.parent); await f.child.ok('POST', '/child/sos', { ref: 'press-0001' }); await send(); w.wait(3); await send(); expect(sent).toHaveLength(2); });
  it('everyday notices stay in the app', async () => { const f = await w.family('Asha', 'Aarav'); await on(f.parent); await f.child.ok('POST', '/child/journeys', { name: 'Walk', minutes: 20 }); await send(); expect(sent).toHaveLength(0); });
  it('is silent when switched off, and does not send old news when switched on', async () => {
    w.env.PHONE_ALERTS = 'off'; const f = await w.family('Asha', 'Aarav'); await f.parent.fails(403, 'POST', '/account/push', { endpoint: FCM }); w.env.PHONE_ALERTS = 'on'; await on(f.parent); w.env.PHONE_ALERTS = 'off';
    await f.child.ok('POST', '/child/sos', { ref: 'press-0001' }); await send(); w.db.run('UPDATE incidents SET escalate_at = ?', w.now + 9e9); w.now += 3600_000; w.env.PHONE_ALERTS = 'on'; await send(); expect(sent).toHaveLength(0);
  });
  it('only talks to real push services', async () => { const f = await w.family('Asha', 'Aarav'); for (const endpoint of ['http://fcm.googleapis.com/x', 'https://evil.example/x', 'https://fcm.googleapis.com.evil.example/x', 'https://fcm.googleapis.com:8443/x', 'https://u:p@fcm.googleapis.com/x', 'https://127.0.0.1/x']) await f.parent.fails(400, 'POST', '/account/push', { endpoint }); for (const ok of ['https://web.push.apple.com/Q', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://sg2p.notify.windows.com/w/?t=1']) await on(f.parent, ok); });
  it('forgets a phone that is gone, tries a busy service again, and stops after sign-out', async () => {
    const f = await w.family('Asha', 'Aarav'); await on(f.parent); answer = () => new Response(null, { status: 503 }); await f.child.ok('POST', '/child/sos', { ref: 'press-0001' }); await send(); expect(sent).toHaveLength(3);
    answer = () => new Response(null, { status: 410 }); w.wait(3); await send(); expect((await f.parent.ok('GET', '/account/push')).on).toBe(false); sent = []; w.wait(3); await send(); expect(sent).toHaveLength(0);
    await on(f.parent); await f.parent.ok('POST', '/auth/logout'); w.wait(3); await send(); expect(sent).toHaveLength(0);
  });
  it('one family’s SOS never reaches another family’s phone', async () => { const a = await w.family('Asha', 'Aarav'), b = await w.family('Bina', 'Bela'); await on(b.parent); await a.child.ok('POST', '/child/sos', { ref: 'press-0001' }); await send(); expect(sent).toHaveLength(0); });
  it('a test alert reaches this phone', async () => { const f = await w.family('Asha', 'Aarav'); await f.parent.fails(409, 'POST', '/account/push/test', {}); await on(f.parent); await f.parent.ok('POST', '/account/push/test', {}); expect(sent).toHaveLength(1); });
});

describe('finding a place by name', () => {
  beforeEach(() => { answer = () => Response.json([{ display_name: 'Shaniwar Wada, Pune', lat: '18.5195', lon: '73.8553', secret: 1 }, { display_name: 'bad', lat: 'x', lon: '1' }]); });
  it('asks once, keeps the answer, and sends nothing about the family', async () => {
    const f = await w.family('Asha', 'Aarav'), p = `/children/${f.childId}/places?q=`; expect(await f.parent.ok('GET', p + 'shaniwar%20wada')).toEqual([{ name: 'Shaniwar Wada, Pune', lat: 18.5195, lng: 73.8553 }]); await f.parent.ok('GET', p + 'Shaniwar%20%20Wada');
    expect(sent).toHaveLength(1); const u = new URL(sent[0].url); expect(u.host).toBe('nominatim.openstreetmap.org'); expect(u.searchParams.get('countrycodes')).toBe('in'); expect(JSON.stringify(sent)).not.toMatch(/Aarav|Asha|cookie/i); expect(sent[0].init.headers['User-Agent']).toBeTruthy();
  });
  it('is guarded, limited and can be switched off', async () => {
    const f = await w.family('Asha', 'Aarav'), b = await w.family('Bina', 'Bela'), p = `/children/${f.childId}/places?q=`; await b.parent.fails(404, 'GET', p + 'pune'); await f.parent.fails(400, 'GET', p + 'a');
    for (let i = 0; i < 20; i++) { w.now += 2000; await f.parent.ok('GET', p + 'place' + i); } await f.parent.fails(429, 'GET', p + 'one-more'); w.env.PLACE_SEARCH = 'off'; await f.parent.fails(403, 'GET', p + 'pune');
  });
  it('says so plainly when the map service is down', async () => { answer = () => new Response('no', { status: 500 }); const f = await w.family('Asha', 'Aarav'); expect((await f.parent.fails(409, 'GET', `/children/${f.childId}/places?q=pune`)).message).toContain('map'); });
});

describe('room listener', () => {
  it('tells the family about a sound once, and about a phone that went quiet', async () => {
    const f = await w.family('Asha', 'Aarav'), p = `/children/${f.childId}/room`; await f.parent.fails(409, 'POST', p + '/cue', { kind: 'sound' }); await f.parent.ok('POST', p + '/start', { room: 'Bedroom', movement: false }); expect(await f.parent.ok('GET', p)).toMatchObject({ room: 'Bedroom' });
    await f.parent.ok('POST', p + '/cue', { kind: 'sound' }); await f.parent.ok('POST', p + '/cue', { kind: 'sound' }); expect((await titles(f.parent)).filter((t: string) => t === 'Loud sound: Bedroom')).toHaveLength(1);
    expect(w.nextWake()).toBeLessThanOrEqual(w.now + 3 * 60000); for (let i = 0; i < 5; i++) { w.wait(1); expect((await f.parent.ok('POST', p + '/beat', {})).running).toBe(true); } expect(await titles(f.parent)).not.toContain('The room listener stopped: Bedroom');
    w.wait(4); w.wait(4); expect((await titles(f.parent)).filter((t: string) => t === 'The room listener stopped: Bedroom')).toHaveLength(1); expect((await f.parent.ok('POST', p + '/beat', {})).running).toBe(false); expect(await f.parent.ok('GET', p)).toEqual({ room: null });
  });
  it('stopping it on purpose is not an alarm', async () => { const f = await w.family('Asha', 'Aarav'), p = `/children/${f.childId}/room`; await f.parent.ok('POST', p + '/start', { room: 'Bedroom', movement: true }); await f.parent.ok('POST', p + '/stop', {}); w.wait(10); expect(await titles(f.parent)).not.toContain('The room listener stopped: Bedroom'); });
  it('is off until approved, closed to strangers and to the child’s phone, and is in the history', async () => {
    const f = await w.family('Asha', 'Aarav'), b = await w.family('Bina', 'Bela'), p = `/children/${f.childId}/room/start`, body = { room: 'Bedroom', movement: false }; await b.parent.fails(404, 'POST', p, body); await f.child.fails(403, 'POST', p, body); await f.parent.ok('POST', p, body);
    expect((await f.parent.ok('GET', `/children/${f.childId}/history`)).map((h: any) => h.action)).toContain('room.started'); w.env.ROOM_MONITOR = 'off'; await f.parent.fails(403, 'POST', p, body);
  });
});

describe('what the spare phone counts as a sound or a movement', () => {
  const many = (v: number, n = 15): Level[] => Array.from({ length: n }, (_, i) => ({ at: i * 200, v }));
  it('needs a few seconds of sound, not a click', () => { expect(heard(many(0.2), 0.1)).toBe(true); expect(heard(many(0.02), 0.1)).toBe(false); expect(heard([...many(0.01, 14), { at: 2800, v: 0.9 }], 0.1)).toBe(false); expect(heard(many(0.2, 3), 0.1)).toBe(false); });
  it('sees something move, but not a lamp being switched on', () => { const a = new Uint8Array(768).fill(60), lamp = new Uint8Array(768).fill(140), baby = a.slice().fill(200, 0, 200); expect(moved(a, a)).toBeLessThan(0.02); expect(moved(a, lamp)).toBeLessThan(0.02); expect(moved(a, baby)).toBeGreaterThan(0.15); });
});
