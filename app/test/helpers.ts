import { DatabaseSync } from 'node:sqlite';
import { createApp, nextWake, sweep } from '../worker/app';
import { Vault } from '../worker/crypto';
import { migrate, type Db } from '../worker/db';
import { migrations } from '../worker/schema';
import type { Env } from '../worker/core';

/** node:sqlite skips ?1-style parameters when binding by position, so they are given by name. The Worker's own SQLite takes both. */
const args = (q: string, p: any[]): any[] => (/\?1\b/.test(q) ? [Object.fromEntries(p.map((v, i) => [`?${i + 1}`, v]))] : p);
export function memoryDb(): Db & { raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  let depth = 0;
  return {
    raw,
    all: (q, ...p) => raw.prepare(q).all(...args(q, p)).map((r: any) => ({ ...r })) as any,
    get: (q, ...p) => { const r = raw.prepare(q).all(...args(q, p))[0]; return (r ? { ...(r as any) } : undefined) as any; },
    run: (q, ...p) => void raw.prepare(q).run(...args(q, p)),
    tx: (fn) => {
      const n = `s${depth++}`;
      raw.exec(`SAVEPOINT ${n}`);
      try { const r = fn(); raw.exec(`RELEASE ${n}`); return r; } catch (e) { raw.exec(`ROLLBACK TO ${n}`); raw.exec(`RELEASE ${n}`); throw e; } finally { depth--; }
    },
  };
}

export class World {
  now = Date.UTC(2027, 0, 11, 4, 0); // Monday 09:30 in India
  db = memoryDb();
  app!: ReturnType<typeof createApp>;
  env: Env = { APP_KEY: 'ab'.repeat(32), SIGNUP_CODE: 'TEST-CODE', ADMIN_CODE: 'admin-secret', LIVE_LOCATION: 'on', EVIDENCE_UPLOADS: 'on', VISION_EVENTS: 'on' };
  net: (url: string, init: RequestInit) => Promise<Response> = async () => { throw new Error('tests must not reach the internet'); };
  static async make(env: Partial<Env> = {}) {
    const w = new World(); Object.assign(w.env, env);
    migrate(w.db, migrations);
    w.app = createApp({ db: w.db, vault: await Vault.open(w.env.APP_KEY), env: w.env, now: () => w.now, net: (u, i) => w.net(u, i) });
    return w;
  }
  wait(min: number) { this.now += min * 60000; sweep(this.db, this.now, this.env.LIVE_LOCATION === 'on'); }
  nextWake() { return nextWake(this.db, this.now); }
  client() { return new Client(this); }
  async adult(name: string, code = 'TEST-CODE') {
    const c = this.client(); c.email = `${name.toLowerCase()}@example.test`;
    await c.ok('POST', '/auth/signup', { email: c.email, name, key: keyOf(name), code, adult: true });
    c.id = (await c.ok('GET', '/me')).actor.id;
    return c;
  }
  async family(name: string, childName: string) {
    const parent = await this.adult(name), familyId = (await parent.ok('POST', '/families', { name: `${name} family`, relation: 'mother' })).id;
    const childId = (await parent.ok('POST', `/families/${familyId}/children`, { name: childName, birthYear: 2016, consent: true })).id;
    const child = this.client();
    await child.ok('POST', '/pair', { code: (await parent.ok('POST', `/children/${childId}/pair`)).code });
    return { parent, familyId, childId, child };
  }
  async join(name: string, code: string) { const c = await this.adult(name, code); await c.ok('POST', '/invites/accept', { code }); return c; }
  async school(name: string) {
    const admin = await this.adult(name + 'Admin'), schoolId = (await admin.ok('POST', '/schools', { name, city: 'Pune' })).id as string;
    this.db.run("UPDATE schools SET status = 'verified' WHERE id = ?", schoolId);
    const hire = async (role: string) => this.join(name + role, (await admin.ok('POST', `/schools/${schoolId}/staff/invite`, { role })).code);
    return { admin, schoolId, lead: await hire('safeguarding'), teacher: await hire('teacher'), bus: await hire('transport'), code: (await admin.ok('GET', `/schools/${schoolId}`)).joinCode as string };
  }
  async enrol(f: { parent: Client; childId: string }, s: { admin: Client; schoolId: string; code: string }, shareMedical = false) {
    await f.parent.ok('POST', `/children/${f.childId}/school`, { code: s.code, className: '5B', shareMedical });
    const e = (await s.admin.ok('GET', `/schools/${s.schoolId}/students`)).find((r: any) => r.id === f.childId);
    await s.admin.ok('POST', `/schools/${s.schoolId}/enrolments/${e.enrolment}`, { status: 'active' });
  }
}
export const keyOf = (s: string) => Buffer.from(s.padEnd(32, '.').slice(0, 32)).toString('hex');

export class Client {
  cookie = ''; id = ''; email = '';
  constructor(private w: World) {}
  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await this.w.app.request('http://localhost/api' + path, { method, headers: { 'x-layk': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(this.cookie ? { cookie: this.cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie'); if (set) this.cookie = set.split(';')[0];
    return { status: res.status, body: (await res.json()) as any, headers: res.headers };
  }
  async ok(method: string, path: string, body?: unknown, headers?: Record<string, string>) {
    const r = await this.call(method, path, body, headers);
    if (r.status !== 200) throw new Error(`${method} ${path} gave ${r.status}: ${JSON.stringify(r.body)}`);
    return r.body;
  }
  async fails(status: number, method: string, path: string, body?: unknown, headers?: Record<string, string>) {
    const r = await this.call(method, path, body, headers);
    if (r.status !== status) throw new Error(`${method} ${path} gave ${r.status}, wanted ${status}: ${JSON.stringify(r.body)}`);
    return r.body.error;
  }
  notes = () => this.ok('GET', '/notifications');
}
