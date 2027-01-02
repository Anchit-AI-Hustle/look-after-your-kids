import { Hono, type Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { z } from 'zod';
import { insert, type Db, type Row, type Val } from './db';
import type { Vault } from './crypto';
import type { Net } from './push';

export interface Env {
  APP_KEY: string;
  SIGNUP_CODE: string;
  ADMIN_CODE: string;
  /** Each of these is a feature that needs the owner's explicit approval. Anything but "on" keeps it off. */
  LIVE_LOCATION?: string;
  EVIDENCE_UPLOADS?: string;
  VISION_EVENTS?: string;
  PHONE_ALERTS?: string;
  PLACE_SEARCH?: string;
  ROOM_MONITOR?: string;
}
export type Role = 'admin' | 'safeguarding' | 'teacher' | 'transport';
export type Actor =
  | { kind: 'adult'; id: string; name: string; sid: string; platformAdmin: boolean; mfa: boolean }
  | { kind: 'child'; id: string; name: string; sid: string; familyId: string };

export class Fail extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 413 | 429, public code: string, message: string) { super(message); }
}
export const notFound = () => new Fail(404, 'not_found', 'We could not find that, or you do not have access to it.');
export const featureOff = (what: string) => new Fail(403, 'feature_off', `${what} is built but switched off until the owner of this service approves it.`);

/**
 * Every route must name one of these. There is no default, so a route without a rule does not compile.
 *  open            anyone, signed in or not
 *  adult           any signed-in adult
 *  child           a paired child device, acting only for that child
 *  guardian        a guardian of :childId
 *  carer           a guardian, or a caregiver the guardians added to :childId
 *  family          a guardian in :familyId
 *  incident        someone who may see incident :id (rules in incidentFor)
 *  report          someone who may see report :id (rules in reportFor)
 *  school:<roles>  staff of :schoolId, which must be verified, holding one of the roles
 *  school-any      staff of :schoolId, even while it waits for verification
 *  platform        a platform administrator with two-step sign-in on
 *  machine         an integration holding its own key
 */
export type Policy = 'open' | 'adult' | 'child' | 'guardian' | 'carer' | 'family' | 'incident' | 'report' | 'school-any' | 'platform' | 'machine' | { school: Role[] };

export interface Ctx<B = any> {
  c: Context; env: Env; db: Db; vault: Vault; now: number; net: Net; actor: Actor; p: Record<string, string>; q: Record<string, string>; body: B;
  child: Row; staffRoles: Role[]; incident: Row; report: Row;
}
export interface RouteDef { method: 'GET' | 'POST' | 'PUT' | 'DELETE'; path: string; policy: Policy; body?: z.ZodType; about: string; run: (x: Ctx) => unknown }
export const registry: RouteDef[] = [];
export function route<S extends z.ZodType>(method: RouteDef['method'], path: string, policy: Policy, about: string, body: S, run: (x: Ctx<z.infer<S>>) => unknown): void;
export function route(method: RouteDef['method'], path: string, policy: Policy, about: string, run: (x: Ctx) => unknown): void;
export function route(method: any, path: string, policy: Policy, about: string, a: any, b?: any) {
  registry.push({ method, path, policy, about, body: b ? a : undefined, run: b ?? a });
}

export const uuid = () => crypto.randomUUID();
export const adult = (x: Ctx) => { if (x.actor.kind !== 'adult') throw notFound(); return x.actor; };
export const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;

// ---- who may see what -------------------------------------------------------------------------------------------

export const isGuardian = (db: Db, userId: string, childId: string) =>
  !!db.get('SELECT 1 x FROM guardians g JOIN children c ON c.family_id = g.family_id WHERE g.user_id = ? AND c.id = ?', userId, childId);
export const caregiver = (db: Db, userId: string, childId: string, now: number) =>
  db.get('SELECT * FROM caregivers WHERE user_id = ? AND child_id = ? AND (expires_at IS NULL OR expires_at > ?)', userId, childId, now);
export const staffRoles = (db: Db, userId: string, schoolId: string): Role[] =>
  db.all<{ role: Role }>('SELECT role FROM staff WHERE user_id = ? AND school_id = ?', userId, schoolId).map((r) => r.role);
/** A live link between a child and a school. A school that is not verified has no links, so nothing is ever sent where nobody may read it. */
export const enrolment = (db: Db, childId: string, schoolId?: string) =>
  db.get(`SELECT e.* FROM enrolments e JOIN schools s ON s.id = e.school_id WHERE e.child_id = ? AND e.status = 'active' AND s.status = 'verified' ${schoolId ? 'AND e.school_id = ?' : ''}`, ...(schoolId ? [childId, schoolId] : [childId]));
const schoolLive = (db: Db, id: string) => db.get<{ status: string }>('SELECT status FROM schools WHERE id = ?', id)?.status === 'verified';

/** Loads an enrolled child for school staff. Transport staff only reach children who ride one of the school's routes. */
export function schoolChild(x: Ctx, childId: string) {
  const e = enrolment(x.db, childId, x.p.schoolId);
  if (!e) throw notFound();
  if (!x.staffRoles.some((r) => r !== 'transport') &&
    !x.db.get('SELECT 1 x FROM route_children rc JOIN routes r ON r.id = rc.route_id WHERE rc.child_id = ? AND r.school_id = ?', childId, x.p.schoolId)) throw notFound();
  return x.db.get('SELECT * FROM children WHERE id = ?', childId)!;
}
export function incidentFor(db: Db, actor: Actor, id: string, now: number) {
  const i = db.get('SELECT i.*, c.name child_name, c.family_id FROM incidents i JOIN children c ON c.id = i.child_id WHERE i.id = ?', id);
  if (!i) throw notFound();
  if (actor.kind === 'child') { if (i.child_id === actor.id) return i; throw notFound(); }
  if (isGuardian(db, actor.id, i.child_id) || caregiver(db, actor.id, i.child_id, now)) return i;
  if (i.school_id && enrolment(db, i.child_id, i.school_id) && staffRoles(db, actor.id, i.school_id).some((r) => r === 'admin' || r === 'safeguarding')) return i;
  throw notFound();
}
/** School staff to tell about an emergency, only while the child is still linked to that school. */
export const incidentStaff = (db: Db, i: Row) => (i.school_id && enrolment(db, i.child_id, i.school_id) ? staffOf(db, i.school_id, 'admin', 'safeguarding') : []);
/** Safeguarding leads who may read a child's reports: never someone who also looks after that child at home. */
export const leadsFor = (db: Db, schoolId: string, childId: string | null, now: number, reportId?: string) => {
  const home = new Set([...(childId ? [...guardiansOf(db, childId), ...caregiversOf(db, childId, now)] : []), ...(reportId ? db.all('SELECT user_id FROM report_blocked WHERE report_id = ?', reportId).map((r) => r.user_id as string) : [])]);
  return staffOf(db, schoolId, 'safeguarding').filter((u) => !home.has(u));
};
/**
 * The child decides who hears a report. A school-only report is invisible to guardians, including in history and exports,
 * because the concern may be about home. Only safeguarding leads read school reports; other staff, admins included, do not.
 */
export function reportFor(db: Db, actor: Actor, id: string, now: number): Row & { side: 'reporter' | 'family' | 'school' } {
  const r = db.get('SELECT * FROM reports WHERE id = ?', id);
  if (!r) throw notFound();
  if (actor.kind === 'child') { if (r.by_kind === 'child' && r.child_id === actor.id) return { ...r, side: 'reporter' }; throw notFound(); }
  if (r.school_id && r.audience !== 'family' && schoolLive(db, r.school_id) && leadsFor(db, r.school_id, r.child_id, now, r.id).includes(actor.id)) return { ...r, side: 'school' };
  if (r.audience !== 'school' && r.child_id && isGuardian(db, actor.id, r.child_id)) return { ...r, side: 'family' };
  // Whoever filed it keeps it only while they still hold the role they filed it in.
  if (r.by_user === actor.id && (r.by_kind === 'guardian' ? r.child_id && isGuardian(db, actor.id, r.child_id) : r.school_id && schoolLive(db, r.school_id) && staffRoles(db, actor.id, r.school_id).length)) return { ...r, side: 'reporter' };
  throw notFound();
}

/** The short code a child gets for a school-only report. Worked out from the report's id, so it is never stored. */
export const reportCode = async (x: Pick<Ctx, 'vault'>, id: string) => {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'.slice(0, 30), h = await x.vault.mac('report-code', id);
  return Array.from({ length: 6 }, (_, i) => A[parseInt(h.slice(i * 4, i * 4 + 4), 16) % 30]).join('');
};
export async function authorise(x: Ctx, policy: Policy) {
  const { db, actor, p, now } = x;
  if (policy === 'open' || policy === 'machine') return;
  if (!actor) throw new Fail(401, 'signed_out', 'Please sign in.');
  if (policy === 'incident') { x.incident = incidentFor(db, actor, p.id, now); return; }
  if (policy === 'report') {
    x.report = reportFor(db, actor, p.id, now);
    // Someone at home may pick up the child's phone, so a school-only report opens there only with its code.
    if (actor.kind === 'child' && x.report.audience === 'school') {
      throttle(db, now, 'reportcode:' + actor.id, 40, 10 * MINUTE);
      if ((x.c.req.header('x-report-code') ?? '') !== await reportCode(x, x.report.id)) throw notFound();
    }
    return;
  }
  if (policy === 'child') {
    if (actor.kind !== 'child') throw new Fail(403, 'child_only', 'This page is for a child’s own device.');
    x.child = db.get('SELECT * FROM children WHERE id = ?', actor.id)!; return;
  }
  if (actor.kind !== 'adult') throw new Fail(403, 'adult_only', 'Ask a grown-up to do this.');
  if (policy === 'adult') return;
  if (policy === 'platform') { if (!actor.platformAdmin) throw notFound(); if (!actor.mfa) throw new Fail(403, 'mfa_needed', 'Turn on two-step sign-in first.'); return; }
  if (policy === 'family') { if (!db.get('SELECT 1 x FROM guardians WHERE family_id = ? AND user_id = ?', p.familyId, actor.id)) throw notFound(); return; }
  if (policy === 'guardian' || policy === 'carer') {
    const ok = isGuardian(db, actor.id, p.childId) || (policy === 'carer' && caregiver(db, actor.id, p.childId, now));
    if (!ok) throw notFound();
    x.child = db.get('SELECT * FROM children WHERE id = ?', p.childId)!; return;
  }
  x.staffRoles = staffRoles(db, actor.id, p.schoolId);
  if (!x.staffRoles.length) throw notFound();
  if (policy === 'school-any') return;
  if (!schoolLive(db, p.schoolId)) throw new Fail(403, 'school_unverified', 'This school is waiting to be verified, so it cannot reach any child’s record yet.');
  if (!x.staffRoles.some((r) => policy.school.includes(r))) throw new Fail(403, 'role_needed', 'Your role at this school does not include this.');
}

/** Optional parts the platform administrator may switch off for everyone. SOS, trips, reports, contacts, permissions and history are not on this list on purpose: nobody can take those away from a family. */
export const MODULES = { wellbeing: /\/checkins/, digital: /\/(links|lessons)/, care: /\/care/, messages: /\/messages/ } as const;
export type Module = keyof typeof MODULES;
export const modulesOff = (db: Db) => db.all<{ module: Module }>('SELECT module FROM modules_off').map((r) => r.module);

// ---- shared writes ---------------------------------------------------------------------------------------------

export function audit(x: { db: Db; now: number; actor?: Actor }, action: string, o: { child?: string | null; school?: string | null; detail?: string; restricted?: boolean } = {}) {
  insert(x.db, 'audit', { at: x.now, who_kind: x.actor?.kind ?? 'system', who_id: x.actor?.id ?? 'system', who_name: x.actor?.name ?? 'System', action,
    child_id: o.child ?? null, school_id: o.school ?? null, detail: o.detail ?? '', restricted: o.restricted ? 1 : 0 });
}
/** For pages that refresh by themselves: one line an hour for each person, not one for each refresh. */
export function auditView(x: Ctx, action: string, o: { child?: string | null; school?: string | null }) {
  if (!x.db.get('SELECT 1 x FROM audit WHERE child_id = ? AND who_id = ? AND action = ? AND at > ?', o.child ?? null, x.actor.id, action, x.now - HOUR)) audit(x, action, o);
}
export function notify(db: Db, now: number, users: string[], n: { child?: string | null; urgent?: boolean; title: string; body: string; link: string }) {
  for (const u of new Set(users)) insert(db, 'notifications', { user_id: u, child_id: n.child ?? null, urgent: n.urgent ? 1 : 0, title: n.title, body: n.body, link: n.link, created_at: now });
}
export const guardiansOf = (db: Db, childId: string) =>
  db.all<{ user_id: string }>('SELECT g.user_id FROM guardians g JOIN children c ON c.family_id = g.family_id WHERE c.id = ?', childId).map((r) => r.user_id);
export const caregiversOf = (db: Db, childId: string, now: number) =>
  db.all<{ user_id: string }>('SELECT user_id FROM caregivers WHERE child_id = ? AND (expires_at IS NULL OR expires_at > ?)', childId, now).map((r) => r.user_id);
export const staffOf = (db: Db, schoolId: string, ...roles: Role[]) =>
  db.all<{ user_id: string; role: Role }>('SELECT DISTINCT user_id, role FROM staff WHERE school_id = ?', schoolId).filter((r) => roles.includes(r.role)).map((r) => r.user_id);

/** Raises an alert once per dedupe key. Always says which written rule, or which model, produced it. */
export function raise(db: Db, now: number, a: { child?: string; school?: string; origin?: 'rule' | 'model'; rule: string; severity: 'info' | 'attention' | 'urgent'; title: string; detail: string; evidence: Row; dedupe: string; to: string[]; link: string }) {
  if (db.get('SELECT 1 x FROM alerts WHERE dedupe = ?', a.dedupe)) return false;
  insert(db, 'alerts', { id: uuid(), child_id: a.child ?? null, school_id: a.school ?? null, origin: a.origin ?? 'rule', rule: a.rule, severity: a.severity, title: a.title, detail: a.detail,
    evidence: JSON.stringify(a.evidence), dedupe: a.dedupe, created_at: now });
  notify(db, now, a.to, { child: a.child, urgent: a.severity === 'urgent', title: a.title, body: a.detail, link: a.link });
  return true;
}
export function incidentEvent(db: Db, now: number, incident: string, who: string, action: string, note?: string) {
  insert(db, 'incident_events', { incident_id: incident, who, action, note: note ?? null, at: now });
}
export function consentOn(db: Db, childId: string, purpose: string) {
  return db.get<{ granted: number }>('SELECT granted FROM consents WHERE child_id = ? AND purpose = ? ORDER BY at DESC, rowid DESC LIMIT 1', childId, purpose)?.granted === 1;
}
export interface Prefs { escalateMin: number; sosNotifySchool: boolean; childSeesContacts: boolean; dailyScreenMinutes: number | null; screensOffAt: string | null; filterLevel: string; wellbeing: boolean }
export const prefsOf = (c: Row): Prefs => ({ escalateMin: 2, sosNotifySchool: false, childSeesContacts: true, dailyScreenMinutes: null, screensOffAt: null, filterLevel: 'talk', wellbeing: true, ...JSON.parse(c.prefs) });

/** Counts attempts in a sliding window. Used for sign-in, codes and SOS floods. */
export function throttle(db: Db, now: number, bucket: string, max: number, windowMs: number) {
  const n = db.get<{ n: number }>('SELECT count(*) n FROM attempts WHERE bucket = ? AND at > ?', bucket, now - windowMs)!.n;
  if (n >= max) throw new Fail(429, 'slow_down', 'Too many tries. Please wait a few minutes and try again.');
  db.run('INSERT INTO attempts VALUES (?, ?)', bucket, now);
}

export async function makeCode(x: Ctx, kind: string, data: Row, ttl: number, len = 8) {
  const { humanCode } = await import('./crypto');
  const code = humanCode(len);
  insert(x.db, 'codes', { code_mac: await x.vault.mac('code:' + kind, code), kind, data: JSON.stringify(data), created_by: x.actor.id, created_at: x.now, expires_at: x.now + ttl });
  return code;
}
/** Spends a code in one statement, so two people cannot use the same one. */
export async function spendCode(x: Ctx, kind: string, typed: string): Promise<Row & { createdBy: string }> {
  const { normCode } = await import('./crypto');
  const mac = await x.vault.mac('code:' + kind, normCode(typed));
  const row = x.db.get('UPDATE codes SET used_at = ? WHERE code_mac = ? AND kind = ? AND used_at IS NULL AND expires_at > ? RETURNING data, created_by', x.now, mac, kind, x.now);
  if (!row) throw new Fail(400, 'bad_code', 'That code is wrong, already used or out of date. Ask for a new one.');
  return { ...JSON.parse(row.data), createdBy: row.created_by };
}

// ---- the HTTP app ----------------------------------------------------------------------------------------------

export const COOKIE = '__Host-layk';
export const SESSION_TTL = { child: 180 * DAY, adult: 14 * DAY };
export const keepCookie = (c: Context, token: string, ttl: number) => setCookie(c, COOKIE, token, { path: '/', secure: true, httpOnly: true, sameSite: 'Lax', maxAge: ttl / 1000 });
const hostOf = (origin: string) => { try { return new URL(origin).host; } catch { return ''; } };
async function actorFrom(db: Db, vault: Vault, c: Context, now: number): Promise<Actor | undefined> {
  const t = getCookie(c, COOKIE);
  if (!t || t.length !== 64) return;
  const s = db.get(`SELECT s.*, u.name user_name, u.platform_admin, u.totp_on, c.name child_name, c.family_id FROM sessions s
    LEFT JOIN users u ON u.id = s.user_id LEFT JOIN children c ON c.id = s.child_id WHERE s.token_mac = ? AND s.expires_at > ?`, await vault.mac('session', t), now);
  if (!s) return;
  if (now - s.seen_at > 10 * MINUTE) {
    // Using the app keeps it signed in. A child's phone must never stop working just because it was connected long ago.
    const ttl = SESSION_TTL[s.kind as Actor['kind']];
    db.run('UPDATE sessions SET seen_at = ?, expires_at = ?, warned_at = NULL WHERE id = ?', now, now + ttl, s.id);
    keepCookie(c, t, ttl);
  }
  return s.kind === 'adult'
    ? { kind: 'adult', id: s.user_id, name: s.user_name, sid: s.id, platformAdmin: !!s.platform_admin, mfa: !!s.totp_on }
    : { kind: 'child', id: s.child_id, name: s.child_name, sid: s.id, familyId: s.family_id };
}

export function createApp(deps: { db: Db; vault: Vault; env: Env; now?: () => number; afterWrite?: () => void; net?: Net }) {
  const app = new Hono();
  const clock = deps.now ?? Date.now;
  app.onError((e, c) => {
    if (e instanceof Fail) return c.json({ error: { code: e.code, message: e.message } }, e.status);
    console.error(JSON.stringify({ level: 'error', path: c.req.path, message: e.message, stack: e.stack }));
    return c.json({ error: { code: 'server_error', message: 'Something went wrong on our side. Nothing was lost; please try again.' } }, 500);
  });
  app.notFound((c) => c.json({ error: { code: 'not_found', message: 'No such address.' } }, 404));
  for (const r of registry) {
    app.on(r.method, '/api' + r.path, async (c) => {
      const now = clock();
      if (r.method !== 'GET' && r.policy !== 'machine') {
        const origin = c.req.header('origin');
        if (c.req.header('x-layk') !== '1' || (origin && hostOf(origin) !== (c.req.header('x-public-host') ?? new URL(c.req.url).host))) throw new Fail(403, 'bad_origin', 'This request did not come from our own pages.');
      }
      if (Number(c.req.header('content-length') ?? 0) > 1_500_000) throw new Fail(413, 'too_big', 'That is too large to send.');
      const actor = r.policy === 'machine' ? undefined : await actorFrom(deps.db, deps.vault, c, now);
      const x = { c, env: deps.env, db: deps.db, vault: deps.vault, now, net: deps.net ?? fetch, actor, p: c.req.param() as any, q: c.req.query(), body: undefined, staffRoles: [] } as unknown as Ctx;
      await authorise(x, r.policy);
      const off = (Object.keys(MODULES) as Module[]).find((m) => MODULES[m].test(r.path));
      if (off && modulesOff(deps.db).includes(off)) throw new Fail(403, 'module_off', 'This part is switched off by the people who run this service.');
      if (r.body) {
        const parsed = r.body.safeParse(await c.req.json().catch(() => null));
        if (!parsed.success) {
          const i = parsed.error.issues[0];
          throw new Fail(400, 'invalid', `${i?.path.length ? `Please check "${i.path.join(' ')}": ` : ''}${i?.message ?? 'Please check what you entered.'}`);
        }
        x.body = parsed.data;
      }
      const out = await r.run(x);
      if (r.method !== 'GET') deps.afterWrite?.();
      if (out instanceof Response) return out;
      c.header('Cache-Control', 'no-store');
      return c.json((out ?? { ok: true }) as any);
    });
  }
  return app;
}
export type { Val };
