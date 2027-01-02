import { z } from 'zod';
import { insert } from '../db';
import { audit, caregiversOf, DAY, enrolment, Fail, featureOff, guardiansOf, HOUR, leadsFor, MINUTE, notFound, notify, reportCode, route, schoolChild, staffOf, throttle, uuid, type Ctx } from '../core';
import { normCode } from '../crypto';
import { wellbeingOn } from './safety';
import { linkSigns } from '../links';
import { name } from './auth';

export const CATEGORIES = ['bullying', 'threat', 'violence', 'harassment', 'online', 'unwanted_touch', 'other', 'support'] as const;
const report = z.object({ category: z.enum(CATEGORIES), audience: z.enum(['family', 'school', 'both']), dangerNow: z.boolean().default(false), text: z.string().trim().min(3, 'write a few words').max(4000) });

async function file(x: Ctx, child: { id: string; name: string }, by: 'child' | 'guardian' | 'school', schoolId: string | null) {
  const b = x.body, id = uuid(), toSchool = b.audience !== 'family';
  throttle(x.db, x.now, 'report:' + x.actor.id, 10, HOUR);
  if (toSchool && !schoolId) throw new Fail(400, 'no_school', 'This child is not linked to a school yet.');
  if (toSchool && !staffOf(x.db, schoolId!, 'safeguarding').length) throw new Fail(409, 'no_lead', 'This school has not named a safeguarding lead yet, so nobody there could read this. Tell a grown-up you trust, or call 1098.');
  if (toSchool && !leadsFor(x.db, schoolId!, child.id, x.now).length) throw new Fail(409, 'no_lead', 'The only person who reads these at the school also looks after this child at home, so we did not send it there. Tell another grown-up you trust, or call 1098.');
  const [body, subject] = await Promise.all([x.vault.enc('report', b.text), x.vault.enc('subject', child.name)]), hidden = b.audience === 'school';
  x.db.tx(() => {
    insert(x.db, 'reports', { id, child_id: child.id, subject_enc: subject, school_id: toSchool ? schoolId : null, by_kind: by, by_user: x.actor.kind === 'adult' ? x.actor.id : null, category: b.category, audience: b.audience, danger_now: b.dangerNow ? 1 : 0, body_enc: body, created_at: x.now, updated_at: x.now, remind_at: b.dangerNow ? x.now + 5 * MINUTE : null });
    if (toSchool) for (const u of [...guardiansOf(x.db, child.id), ...caregiversOf(x.db, child.id, x.now)]) x.db.run('INSERT OR IGNORE INTO report_blocked VALUES (?, ?)', id, u);
    audit(x, 'report.made', { child: child.id, school: toSchool ? schoolId : null, restricted: true });
    if (toSchool) notify(x.db, x.now, leadsFor(x.db, schoolId!, child.id, x.now).filter((u) => u !== x.actor.id), { urgent: b.dangerNow, title: b.dangerNow ? 'Safeguarding: someone may be in danger now' : 'New safeguarding report', body: hidden ? 'The person asked for this to stay with the school.' : 'Open it to read and assign it.', link: `/reports/${id}` });
    if (!hidden) notify(x.db, x.now, guardiansOf(x.db, child.id).filter((u) => u !== x.actor.id), { child: child.id, urgent: b.dangerNow, title: by === 'child' ? `${child.name} told you something important` : `A report about ${child.name}`, body: 'Read it calmly before you talk to them.', link: `/reports/${id}` });
  });
  return { id, code: by === 'child' && hidden ? await reportCode(x, id) : undefined };
}
route('POST', '/child/reports', 'child', 'A child tells someone about a worry and chooses who hears it', report, (x) => file(x, x.child as any, 'child', enrolment(x.db, x.actor.id)?.school_id ?? null));
route('GET', '/child/reports', 'child', 'The child’s own reports. Ones sent only to school are left out, because others may use this phone', (x) => x.db.all("SELECT id, category, audience, status, created_at FROM reports WHERE child_id = ? AND by_kind = 'child' AND audience != 'school' ORDER BY created_at DESC", x.actor.id));
route('POST', '/child/reports/open', 'child', 'Find a school-only report again with the code the child was given', z.object({ code: z.string().max(20) }), async (x) => {
  throttle(x.db, x.now, 'reportopen:' + x.actor.id, 8, 10 * MINUTE);
  const typed = normCode(x.body.code);
  for (const r of x.db.all("SELECT id FROM reports WHERE child_id = ? AND by_kind = 'child' AND audience = 'school'", x.actor.id)) if (await reportCode(x, r.id) === typed) return { id: r.id, code: typed };
  throw new Fail(400, 'bad_code', 'That code does not open anything. Check it and try again.');
});
route('POST', '/children/:childId/reports', 'guardian', 'A guardian makes a report, or asks the school for support', report, (x) => file(x, x.child as any, 'guardian', enrolment(x.db, x.child.id)?.school_id ?? null));
route('GET', '/children/:childId/reports', 'guardian', 'Reports shared with the family', (x) => x.db.all("SELECT id, category, by_kind, audience, danger_now, status, created_at FROM reports WHERE child_id = ? AND (audience != 'school' OR by_user = ?) ORDER BY created_at DESC", x.child.id, x.actor.id));
route('POST', '/schools/:schoolId/reports', { school: ['admin', 'safeguarding', 'teacher', 'transport'] }, 'Staff report a concern about a child to the safeguarding leads', report.extend({ childId: z.string() }), (x) => {
  if (x.body.audience === 'family') throw new Fail(400, 'invalid', 'Staff reports always go to the safeguarding lead.');
  return file(x, schoolChild(x, x.body.childId) as any, 'school', x.p.schoolId);
});
route('GET', '/schools/:schoolId/reports', { school: ['safeguarding'] }, 'Safeguarding cases', async (x) => Promise.all(x.db.all("SELECT r.*, u.name assigned FROM reports r LEFT JOIN users u ON u.id = r.assigned_to WHERE r.school_id = ? AND r.audience != 'family' ORDER BY r.status = 'resolved', r.danger_now DESC, r.created_at DESC LIMIT 200", x.p.schoolId)
  .filter((r) => leadsFor(x.db, x.p.schoolId, r.child_id, x.now, r.id).includes(x.actor.id))
  .map(async (r) => ({ id: r.id, category: r.category, by: r.by_kind, confidential: r.audience === 'school', dangerNow: !!r.danger_now, status: r.status, assigned: r.assigned, createdAt: r.created_at, child: await x.vault.dec('subject', r.subject_enc) }))));

route('GET', '/reports/:id', 'report', 'One report with its progress', async (x) => {
  const r = x.report, school = r.side === 'school';
  if (school) audit(x, 'report.opened', { child: r.child_id, school: r.school_id, restricted: true });
  return {
    id: r.id, side: r.side, category: r.category, audience: r.audience, by: r.by_kind, dangerNow: !!r.danger_now, status: r.status, createdAt: r.created_at, schoolId: r.school_id, child: await x.vault.dec('subject', r.subject_enc), text: await x.vault.dec('report', r.body_enc),
    assignedTo: school ? r.assigned_to : null, leads: school ? leadsFor(x.db, r.school_id, r.child_id, x.now, r.id).map((id) => ({ id, name: x.db.get('SELECT name FROM users WHERE id = ?', id)!.name })) : [],
    updates: await Promise.all(x.db.all(`SELECT id, who, shared, body_enc, at FROM report_updates WHERE report_id = ? ${school ? '' : 'AND shared = 1'} ORDER BY id`, r.id).map(async (u) => ({ id: u.id, who: u.who, shared: !!u.shared, at: u.at, text: await x.vault.dec('update', u.body_enc) }))),
    evidence: x.db.all('SELECT id, name, mime, at FROM evidence WHERE report_id = ? ORDER BY at', r.id),
  };
});
/** Who hears about progress. A guardian is told about a school-only case never, not even indirectly. */
const listeners = (x: Ctx) => [...(x.report.school_id && x.report.audience !== 'family' ? leadsFor(x.db, x.report.school_id, x.report.child_id, x.now, x.report.id) : []), ...(x.report.audience !== 'school' && x.report.child_id ? guardiansOf(x.db, x.report.child_id) : [])].filter((u) => u !== x.actor.id);
route('POST', '/reports/:id/updates', 'report', 'Add to a report. School notes can stay inside the safeguarding team', z.object({ text: z.string().trim().min(1, 'write something').max(2000), shared: z.boolean().default(true) }), async (x) => {
  const shared = x.report.side === 'school' ? x.body.shared : true, box = await x.vault.enc('update', x.body.text);
  insert(x.db, 'report_updates', { report_id: x.report.id, who: x.actor.name, shared: shared ? 1 : 0, body_enc: box, at: x.now });
  x.db.run('UPDATE reports SET updated_at = ? WHERE id = ?', x.now, x.report.id);
  if (shared) notify(x.db, x.now, listeners(x), { title: 'A report was updated', body: 'Open it to read what changed.', link: `/reports/${x.report.id}` });
});
route('PUT', '/reports/:id', 'report', 'Assign a case or change its status', z.object({ status: z.enum(['new', 'in_progress', 'resolved']).optional(), assignedTo: z.string().nullable().optional() }), (x) => {
  const r = x.report, owns = r.side === 'school' || (r.side === 'family' && r.audience === 'family');
  if (!owns) throw new Fail(403, 'school_case', 'The school’s safeguarding lead manages this case.');
  if (x.body.assignedTo && (r.side !== 'school' || !leadsFor(x.db, r.school_id, r.child_id, x.now, r.id).includes(x.body.assignedTo))) throw new Fail(400, 'not_lead', 'Cases can only go to a safeguarding lead.');
  x.db.run('UPDATE reports SET status = ?, assigned_to = ?, updated_at = ? WHERE id = ?', x.body.status ?? r.status, x.body.assignedTo === undefined ? r.assigned_to : x.body.assignedTo, x.now, r.id);
  audit(x, 'report.changed', { child: r.child_id, school: r.school_id, restricted: true });
  if (x.body.assignedTo && x.body.assignedTo !== x.actor.id) notify(x.db, x.now, [x.body.assignedTo], { title: 'A case was assigned to you', body: `By ${x.actor.name}`, link: `/reports/${r.id}` });
  if (x.body.status) notify(x.db, x.now, listeners(x), { title: 'A report changed status', body: x.body.status === 'resolved' ? 'It was closed.' : 'Someone is working on it.', link: `/reports/${r.id}` });
});
route('POST', '/reports/:id/evidence', 'report', 'Attach a picture or PDF, stored encrypted', z.object({ name: z.string().trim().min(1).max(120), mime: z.enum(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']), base64: z.base64().max(1_000_000, 'keep the file under 700 KB') }), async (x) => {
  if (x.env.EVIDENCE_UPLOADS !== 'on') throw featureOff('Attaching pictures');
  if (x.db.get('SELECT count(*) n FROM evidence WHERE report_id = ?', x.report.id)!.n >= 5) throw new Fail(409, 'limit', 'Five files is the most for one report.');
  const box = await x.vault.enc('evidence', x.body.base64);
  insert(x.db, 'evidence', { id: uuid(), report_id: x.report.id, name: x.body.name, mime: x.body.mime, data_enc: box, at: x.now });
  audit(x, 'evidence.added', { child: x.report.child_id, school: x.report.school_id, restricted: true });
});
route('GET', '/reports/:id/evidence/:eid', 'report', 'Open one attachment', async (x) => {
  const e = x.db.get('SELECT * FROM evidence WHERE id = ? AND report_id = ?', x.p.eid, x.report.id);
  if (!e) throw notFound();
  audit(x, 'evidence.opened', { child: x.report.child_id, school: x.report.school_id, restricted: true });
  return { name: e.name, mime: e.mime, base64: await x.vault.dec('evidence', e.data_enc) };
});

// wellbeing
export const MOODS = ['great', 'good', 'okay', 'low', 'rough'] as const;
route('POST', '/child/checkins', 'child', 'The child notes how they feel. Private unless they choose to share', z.object({ mood: z.enum(MOODS), note: z.string().trim().max(1000).default(''), share: z.boolean() }), async (x) => {
  if (!wellbeingOn(x)) throw new Fail(403, 'off', 'Check-ins are switched off for you.');
  throttle(x.db, x.now, 'checkin:' + x.actor.id, 20, DAY);
  const box = x.body.note ? await x.vault.enc('checkin', x.body.note) : null;
  insert(x.db, 'checkins', { id: uuid(), child_id: x.actor.id, mood: x.body.mood, note_enc: box, shared: x.body.share ? 1 : 0, session_id: x.actor.sid, at: x.now });
  if (x.body.share) notify(x.db, x.now, guardiansOf(x.db, x.actor.id), { child: x.actor.id, title: `${x.actor.name} shared how they feel`, body: 'They chose to show you this.', link: `/children/${x.actor.id}/wellbeing` });
});
const checkins = (x: Ctx, id: string, where: string, sid?: string) => Promise.all(x.db.all(`SELECT id, mood, note_enc, shared, at FROM checkins WHERE child_id = ?1 ${where} ORDER BY at DESC LIMIT 60`, ...(sid ? [id, sid] : [id])).map(async (c) => ({ id: c.id, mood: c.mood, shared: !!c.shared, at: c.at, note: c.note_enc ? await x.vault.dec('checkin', c.note_enc) : '' })));
// A private check-in opens only on the phone it was written on, so connecting another phone as this child shows none of them.
route('GET', '/child/checkins', 'child', 'The child’s own check-ins. Private ones only on the phone they were written on', (x) => checkins(x, x.actor.id, 'AND (shared = 1 OR session_id = ?2)', x.actor.sid));
route('DELETE', '/child/checkins/:id', 'child', 'The child deletes one of their check-ins', (x) => { x.db.run('DELETE FROM checkins WHERE id = ? AND child_id = ? AND (shared = 1 OR session_id = ?)', x.p.id, x.actor.id, x.actor.sid); });
route('GET', '/children/:childId/checkins', 'guardian', 'Only the check-ins the child chose to share', (x) => checkins(x, x.child.id, 'AND shared = 1'));

// digital safety
route('POST', '/child/links', 'child', 'The child checks a link before opening it', z.object({ url: z.string().trim().min(3).max(2000) }), async (x) => {
  throttle(x.db, x.now, 'link:' + x.actor.id, 30, HOUR);
  const signs = linkSigns(x.body.url), box = await x.vault.enc('link', x.body.url);
  insert(x.db, 'link_reports', { id: uuid(), child_id: x.actor.id, url_enc: box, signs: JSON.stringify(signs), at: x.now });
  if (signs.length) notify(x.db, x.now, guardiansOf(x.db, x.actor.id), { child: x.actor.id, title: `${x.actor.name} checked a risky link`, body: 'They did the right thing by asking first.', link: `/children/${x.actor.id}/digital` });
  return { signs };
});
route('GET', '/children/:childId/links', 'guardian', 'Links the child sent to be checked', async (x) => Promise.all(x.db.all('SELECT id, url_enc, signs, at FROM link_reports WHERE child_id = ? ORDER BY at DESC LIMIT 50', x.child.id).map(async (l) => ({ id: l.id, at: l.at, signs: JSON.parse(l.signs), url: await x.vault.dec('link', l.url_enc) }))));
route('POST', '/child/lessons/:lesson', 'child', 'Finish a safety lesson', (x) => { if (!/^[a-z-]{2,30}$/.test(x.p.lesson)) throw notFound(); x.db.run('INSERT OR IGNORE INTO lessons_done VALUES (?, ?, ?)', x.actor.id, x.p.lesson, x.now); });
route('GET', '/children/:childId/lessons', 'guardian', 'Safety lessons the child finished', (x) => x.db.all('SELECT lesson, at FROM lessons_done WHERE child_id = ?', x.child.id));

// daily care: what a small child is likely to need next, from what grown-ups wrote down. Simple arithmetic, never a reading of the child's face.
/** The middle gap between recent notes, once there are three usable gaps. Nights and double taps are left out. A medicine time is never moved: it stays what the grown-up set. */
function usual(kind: string, set: number, times: number[]) {
  const gaps = times.slice(0, -1).map((t, i) => (t - times[i + 1]) / HOUR).filter((g) => g > set / 4 && g < set * 2).sort((a, b) => a - b);
  if (kind === 'medicine' || gaps.length < 3) return { hours: set, learned: false };
  return { hours: Math.round(Math.min(set * 1.5, Math.max(set / 2, gaps[gaps.length >> 1])) * 4) / 4, learned: true };
}
route('GET', '/children/:childId/care', 'carer', 'Daily routines with what is likely due next', (x) => x.db.all('SELECT id, kind, title, every_hours FROM routines WHERE child_id = ? ORDER BY created_at', x.child.id).map((r) => {
  const logs = x.db.all('SELECT id, by_name, note, at FROM care_logs WHERE routine_id = ? ORDER BY at DESC LIMIT 12', r.id), rhythm = usual(r.kind, r.every_hours, logs.map((l) => l.at)), due = logs[0] ? logs[0].at + rhythm.hours * HOUR : null;
  const lastDay = x.db.get('SELECT count(*) n FROM care_logs WHERE routine_id = ? AND at > ?', r.id, x.now - DAY)!.n;
  return { id: r.id, kind: r.kind, title: r.title, everyHours: r.every_hours, usualHours: rhythm.hours, learned: rhythm.learned, lastDay, last: logs[0] ?? null, logs, dueAt: due, state: due === null ? 'no_log' : x.now >= due ? 'due' : x.now >= due - 30 * 60000 ? 'soon' : 'fine' };
}));
route('POST', '/children/:childId/care', 'guardian', 'Add a routine such as meals, sleep or medicine', z.object({ kind: z.enum(['meal', 'water', 'sleep', 'medicine', 'nappy', 'other']), title: name, everyHours: z.number().min(0.5).max(72) }), (x) => { insert(x.db, 'routines', { id: uuid(), child_id: x.child.id, kind: x.body.kind, title: x.body.title, every_hours: x.body.everyHours, created_at: x.now }); });
route('POST', '/children/:childId/care/:id/log', 'carer', 'Note that a routine was done', z.object({ note: z.string().max(200).default('') }), (x) => {
  if (!x.db.get('SELECT 1 x FROM routines WHERE id = ? AND child_id = ?', x.p.id, x.child.id)) throw notFound();
  insert(x.db, 'care_logs', { routine_id: x.p.id, by_name: x.actor.name, note: x.body.note || null, at: x.now });
});
route('DELETE', '/children/:childId/care/:id', 'guardian', 'Remove a routine', (x) => { x.db.run('DELETE FROM routines WHERE id = ? AND child_id = ?', x.p.id, x.child.id); });
