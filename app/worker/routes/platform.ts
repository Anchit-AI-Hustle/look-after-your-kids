import { z } from 'zod';
import { insert } from '../db';
import { audit, Fail, MODULES, modulesOff, notFound, route, uuid, type Ctx, type Module } from '../core';

/**
 * The administrator's panel. It controls what people are shown and which schools may join.
 * Nothing here returns a name, a child, a report or an emergency: only totals, and the administrator's own actions.
 */
const notice = z.object({
  kind: z.enum(['announcement', 'guidance']), audience: z.enum(['families', 'schools', 'children', 'everyone']), title: z.string().trim().min(3, 'write a title').max(100), body: z.string().trim().min(3, 'write a few words').max(1500),
  url: z.union([z.literal(''), z.url({ protocol: /^https$/, error: 'use a full https:// address' }).max(500)]).default(''), live: z.boolean(),
});
const n = (x: Ctx, sql: string) => x.db.get(`SELECT count(*) n FROM ${sql}`)!.n as number;
route('GET', '/platform/panel', 'platform', 'Totals, notices, modules and recent administrator actions. No personal records', (x) => {
  const off = x.db.all('SELECT module, reason, at FROM modules_off');
  return {
    totals: { families: n(x, 'families'), children: n(x, 'children'), schools: n(x, "schools WHERE status = 'verified'"), waiting: n(x, "schools WHERE status = 'pending'"), openEmergencies: n(x, "incidents WHERE status != 'resolved'"), unanswered: n(x, "incidents WHERE status = 'open' AND level >= 2") },
    modules: (Object.keys(MODULES) as Module[]).map((m) => { const o = off.find((r) => r.module === m); return { module: m, on: !o, reason: o?.reason ?? '' }; }),
    switches: { liveLocation: x.env.LIVE_LOCATION === 'on', evidence: x.env.EVIDENCE_UPLOADS === 'on', vision: x.env.VISION_EVENTS === 'on' },
    notices: x.db.all('SELECT id, kind, audience, title, body, url, live, updated_at FROM notices ORDER BY live DESC, updated_at DESC'),
    actions: x.db.all("SELECT id, at, who_name, action, detail FROM audit WHERE action LIKE 'platform.%' OR action IN ('school.verified','school.suspended') ORDER BY id DESC LIMIT 40"),
  };
});
route('POST', '/platform/notices', 'platform', 'Write an announcement or guidance for users', notice, (x) => {
  const id = uuid(), b = x.body;
  insert(x.db, 'notices', { id, kind: b.kind, audience: b.audience, title: b.title, body: b.body, url: b.url || null, live: b.live ? 1 : 0, created_at: x.now, updated_at: x.now });
  audit(x, 'platform.notice_added', { detail: b.title }); return { id };
});
route('PUT', '/platform/notices/:id', 'platform', 'Change, show or hide a notice', notice.partial(), (x) => {
  const o = x.db.get('SELECT * FROM notices WHERE id = ?', x.p.id), b = x.body; if (!o) throw notFound();
  x.db.run('UPDATE notices SET kind = ?, audience = ?, title = ?, body = ?, url = ?, live = ?, updated_at = ? WHERE id = ?', b.kind ?? o.kind, b.audience ?? o.audience, b.title ?? o.title, b.body ?? o.body, b.url === undefined ? o.url : b.url || null, b.live === undefined ? o.live : b.live ? 1 : 0, x.now, o.id);
  audit(x, b.live === undefined ? 'platform.notice_changed' : b.live ? 'platform.notice_shown' : 'platform.notice_hidden', { detail: b.title ?? o.title });
});
route('DELETE', '/platform/notices/:id', 'platform', 'Delete a notice', (x) => { const o = x.db.get('DELETE FROM notices WHERE id = ? RETURNING title', x.p.id); if (!o) throw notFound(); audit(x, 'platform.notice_deleted', { detail: o.title }); });
route('PUT', '/platform/modules/:module', 'platform', 'Switch an optional module on or off for everyone. SOS, reports and permissions cannot be switched off', z.object({ on: z.boolean(), reason: z.string().trim().max(200).default('') }), (x) => {
  if (!Object.hasOwn(MODULES, x.p.module)) throw new Fail(400, 'fixed', 'This part cannot be switched off.');
  if (!x.body.on && x.body.reason.length < 5) throw new Fail(400, 'invalid', 'Say why, so the record makes sense later.');
  if (x.body.on) x.db.run('DELETE FROM modules_off WHERE module = ?', x.p.module); else x.db.run('INSERT OR REPLACE INTO modules_off VALUES (?, ?, ?)', x.p.module, x.body.reason, x.now);
  audit(x, x.body.on ? 'platform.module_on' : 'platform.module_off', { detail: [x.p.module, x.body.reason].filter(Boolean).join(': ') });
});
/** What the signed-in person's own pages show. */
export const shown = (x: Ctx, ...audiences: string[]) => ({
  modulesOff: modulesOff(x.db),
  notices: x.db.all('SELECT id, kind, audience, title, body, url FROM notices WHERE live = 1 ORDER BY updated_at DESC').filter((r) => r.audience === 'everyone' || audiences.includes(r.audience)),
});
