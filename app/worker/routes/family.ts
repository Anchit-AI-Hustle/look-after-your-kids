import { z } from 'zod';
import { insert } from '../db';
import { adult, audit, auditView, caregiversOf, consentOn, DAY, Fail, guardiansOf, isGuardian, makeCode, MINUTE, notFound, notify, prefsOf, route, throttle, uuid, type Ctx } from '../core';
import { name } from './auth';

const relation = z.string().trim().min(1, 'say how they are related').max(40);
const phone = z.string().trim().regex(/^\+?[0-9 ()-]{3,20}$/, 'that phone number does not look right');
const thisYear = () => new Date().getFullYear();
export const PURPOSES = ['core', 'location', 'wellbeing', 'school'] as const;

route('POST', '/families', 'adult', 'Create a family', z.object({ name, relation }), (x) => {
  if (x.db.get('SELECT count(*) n FROM guardians WHERE user_id = ? AND is_owner = 1', x.actor.id)!.n >= 5) throw new Fail(409, 'limit', 'You already look after five families here.');
  const id = uuid();
  x.db.tx(() => {
    insert(x.db, 'families', { id, name: x.body.name, created_at: x.now });
    insert(x.db, 'guardians', { family_id: id, user_id: x.actor.id, relation: x.body.relation, is_owner: 1, added_at: x.now });
  });
  return { id };
});
route('GET', '/families/:familyId', 'family', 'Guardians and children in a family', (x) => ({
  ...x.db.get('SELECT id, name FROM families WHERE id = ?', x.p.familyId)!,
  guardians: x.db.all('SELECT u.id, u.name, u.email, g.relation, g.is_owner, u.totp_on mfa FROM guardians g JOIN users u ON u.id = g.user_id WHERE g.family_id = ? ORDER BY g.added_at', x.p.familyId),
  children: x.db.all('SELECT id, name, birth_year FROM children WHERE family_id = ? ORDER BY name', x.p.familyId),
}));
route('POST', '/families/:familyId/invite', 'family', 'Invite another parent or guardian. They get the same access as you', z.object({ relation }), async (x) => {
  const f = x.db.get('SELECT name FROM families WHERE id = ?', x.p.familyId)!;
  const code = await makeCode(x, 'invite', { kind: 'guardian', familyId: x.p.familyId, relation: x.body.relation, from: x.actor.name, label: f.name }, 7 * DAY);
  for (const c of x.db.all('SELECT id FROM children WHERE family_id = ?', x.p.familyId)) audit(x, 'guardian.invited', { child: c.id, detail: x.body.relation });
  return { code };
});
route('POST', '/families/:familyId/owner', 'family', 'Hand the family over to another guardian', z.object({ userId: z.string() }), (x) => {
  if (!x.db.get('SELECT 1 x FROM guardians WHERE family_id = ? AND user_id = ? AND is_owner = 1', x.p.familyId, x.actor.id)) throw new Fail(403, 'owner_only', 'Only the person who set up the family can hand it over.');
  if (!x.db.get('SELECT 1 x FROM guardians WHERE family_id = ? AND user_id = ?', x.p.familyId, x.body.userId)) throw notFound();
  x.db.tx(() => {
    x.db.run('UPDATE guardians SET is_owner = (user_id = ?) WHERE family_id = ?', x.body.userId, x.p.familyId);
    for (const c of x.db.all('SELECT id FROM children WHERE family_id = ?', x.p.familyId)) audit(x, 'family.handed_over', { child: c.id });
    notify(x.db, x.now, [x.body.userId], { title: 'You now run the family here', body: `${x.actor.name} handed it over. You can remove guardians and erase records.`, link: '/family' });
  });
});
route('DELETE', '/families/:familyId/guardians/:userId', 'family', 'Remove a guardian. Only the person who set up the family can remove others', (x) => {
  const me = x.db.get('SELECT is_owner FROM guardians WHERE family_id = ? AND user_id = ?', x.p.familyId, x.actor.id)!, them = x.db.get('SELECT is_owner FROM guardians WHERE family_id = ? AND user_id = ?', x.p.familyId, x.p.userId);
  if (!them) throw notFound();
  if (them.is_owner) throw new Fail(403, 'owner', 'The person who set up the family cannot be removed. They can hand it over first.');
  if (!me.is_owner && x.p.userId !== x.actor.id) throw new Fail(403, 'owner_only', 'Only the person who set up the family can remove a guardian.');
  // A phone they connected shows a child's screen. It may be the child's own phone, or theirs, so a person has to choose.
  const kids = x.db.all('SELECT id, name FROM children WHERE family_id = ?', x.p.familyId), phones = x.db.all("SELECT s.id, s.label, c.name FROM sessions s JOIN children c ON c.id = s.child_id WHERE c.family_id = ? AND s.kind = 'child' AND s.paired_by = ? AND s.expires_at > ?", x.p.familyId, x.p.userId, x.now);
  if (phones.length && x.p.userId !== x.actor.id && x.q.phones !== 'keep' && x.q.phones !== 'disconnect') throw new Fail(409, 'phones', `They connected ${phones.map((p) => `${p.name}’s phone (${p.label})`).join(', ')}. Say whether to keep or disconnect.`);
  x.db.tx(() => {
    x.db.run('DELETE FROM guardians WHERE family_id = ? AND user_id = ?', x.p.familyId, x.p.userId);
    x.db.run('DELETE FROM codes WHERE created_by = ? AND used_at IS NULL', x.p.userId);
    if (x.q.phones === 'disconnect') for (const p of phones) x.db.run('DELETE FROM sessions WHERE id = ?', p.id);
    for (const c of kids) {
      if (phones.some((p) => p.name === c.name)) notify(x.db, x.now, guardiansOf(x.db, c.id), { child: c.id, urgent: true, title: x.q.phones === 'disconnect' ? `Connect ${c.name}’s phone again` : `Check ${c.name}’s connected phones`, body: x.q.phones === 'disconnect' ? 'It was disconnected when a guardian was removed, so its SOS button does not work now.' : 'A guardian who has left connected a phone. Disconnect any you do not recognise.', link: `/children/${c.id}/permissions` });
      x.db.run('DELETE FROM notifications WHERE user_id = ? AND child_id = ?', x.p.userId, c.id);
      audit(x, 'guardian.removed', { child: c.id, detail: x.p.userId });
    }
  });
});

route('POST', '/families/:familyId/children', 'family', 'Add a child, with a guardian’s recorded consent',
  z.object({ name, birthYear: z.int().refine((y) => y <= thisYear() && y >= thisYear() - 18, 'use this for children under 18'), consent: z.literal(true, 'we need your consent to keep this child’s record') }), (x) => {
    if (x.db.get('SELECT count(*) n FROM children WHERE family_id = ?', x.p.familyId)!.n >= 12) throw new Fail(409, 'limit', 'A family can have up to 12 children here.');
    const id = uuid();
    x.db.tx(() => {
      insert(x.db, 'children', { id, family_id: x.p.familyId, name: x.body.name, birth_year: x.body.birthYear, created_at: x.now });
      insert(x.db, 'consents', { id: uuid(), child_id: id, user_id: x.actor.id, purpose: 'core', granted: 1, method: 'self_declared', at: x.now });
      audit(x, 'child.added', { child: id });
    });
    return { id };
  });

route('GET', '/children/:childId', 'carer', 'A child’s record, cut down for caregivers', async (x) => {
  auditView(x, 'child.opened', { child: x.child.id });
  const c = x.child, g = isGuardian(x.db, x.actor.id, c.id), out: any = { id: c.id, name: c.name, birthYear: c.birth_year, familyId: c.family_id, access: g ? 'guardian' : 'caregiver' };
  out.contacts = await contacts(x, c.id);
  out.medical = c.medical_enc ? await x.vault.dec('medical', c.medical_enc) : '';
  if (!g) return out;
  return {
    ...out, prefs: prefsOf(c),
    consents: Object.fromEntries(PURPOSES.map((p) => [p, consentOn(x.db, c.id, p)])),
    pickup: x.db.all('SELECT id, name, relation, valid_until FROM pickup_people WHERE child_id = ? ORDER BY name', c.id),
    caregivers: x.db.all('SELECT u.id, u.name, k.relation, k.see_location, k.expires_at FROM caregivers k JOIN users u ON u.id = k.user_id WHERE k.child_id = ? ORDER BY u.name', c.id),
    devices: x.db.all("SELECT s.id, s.label, s.created_at, s.seen_at, u.name paired_by FROM sessions s LEFT JOIN users u ON u.id = s.paired_by WHERE s.child_id = ? AND s.kind = 'child' AND s.expires_at > ? ORDER BY s.seen_at DESC", c.id, x.now),
    school: x.db.get("SELECT e.id, e.status, e.class_name, e.share_medical, s.id school_id, s.name, s.status school_status FROM enrolments e JOIN schools s ON s.id = e.school_id WHERE e.child_id = ? AND e.status IN ('requested','active')", c.id) ?? null,
  };
});
export async function contacts(x: Ctx, childId: string) {
  return Promise.all(x.db.all('SELECT id, name, relation, phone_enc, priority FROM contacts WHERE child_id = ? ORDER BY priority, created_at', childId)
    .map(async (c) => ({ id: c.id, name: c.name, relation: c.relation, priority: c.priority, phone: await x.vault.dec('phone', c.phone_enc) })));
}
const prefs = z.object({
  escalateMin: z.int().min(1).max(15), sosNotifySchool: z.boolean(), childSeesContacts: z.boolean(), wellbeing: z.boolean(),
  dailyScreenMinutes: z.int().min(0).max(1440).nullable(), screensOffAt: z.string().regex(/^\d\d:\d\d$/).nullable(), filterLevel: z.enum(['talk', 'ask_first', 'approved_only']),
}).partial();
route('PUT', '/children/:childId', 'guardian', 'Change a child’s details, medical note or safety preferences',
  z.object({ name: name.optional(), birthYear: z.int().optional(), medical: z.string().max(2000).optional(), prefs: prefs.optional() }), async (x) => {
    const b = x.body, med = b.medical ? await x.vault.enc('medical', b.medical) : null;
    // Read again after the wait and write only what was sent, so two people saving different things both keep theirs.
    const c = x.db.get('SELECT * FROM children WHERE id = ?', x.child.id);
    if (!c) throw notFound();
    x.db.run('UPDATE children SET name = ?, birth_year = ?, medical_enc = ?, prefs = ? WHERE id = ?', b.name ?? c.name, b.birthYear ?? c.birth_year, b.medical === undefined ? c.medical_enc : med, JSON.stringify({ ...JSON.parse(c.prefs), ...b.prefs }), c.id);
    audit(x, 'child.changed', { child: x.child.id, detail: Object.keys({ ...b, ...b.prefs }).filter((k) => k !== 'prefs').join(', ') });
  });
route('PUT', '/children/:childId/consents/:purpose', 'guardian', 'Give or withdraw consent for one purpose. Withdrawing location also erases stored positions', z.object({ granted: z.boolean() }), (x) => {
  if (!PURPOSES.includes(x.p.purpose as any)) throw notFound();
  if (x.p.purpose === 'core' && !x.body.granted) throw new Fail(400, 'use_delete', 'To withdraw this consent, delete the child’s record.');
  x.db.tx(() => {
    insert(x.db, 'consents', { id: uuid(), child_id: x.child.id, user_id: x.actor.id, purpose: x.p.purpose, granted: x.body.granted ? 1 : 0, method: 'self_declared', at: x.now });
    if (x.p.purpose === 'location' && !x.body.granted) {
      x.db.run('DELETE FROM locations WHERE child_id = ?', x.child.id);
      x.db.run('UPDATE journeys SET lat = NULL, lng = NULL, moved_lat = NULL, moved_lng = NULL, fix_at = NULL, moved_at = NULL WHERE child_id = ?', x.child.id);
      x.db.run('UPDATE incidents SET lat = NULL, lng = NULL, accuracy = NULL WHERE child_id = ?', x.child.id);
      x.db.run('UPDATE zones SET inside = NULL WHERE child_id = ?', x.child.id);
    }
    if (x.p.purpose === 'school' && !x.body.granted) endSchool(x, x.child.id);
    audit(x, x.body.granted ? 'consent.given' : 'consent.withdrawn', { child: x.child.id, detail: x.p.purpose });
  });
});

/** Reports addressed only to a school survive, detached from the family: they may be about home. The wording is the same for everyone so it reveals nothing. */
route('DELETE', '/children/:childId', 'guardian', 'Erase a child’s record for good', z.object({ confirmName: z.string() }), (x) => {
  if (x.body.confirmName.trim() !== x.child.name) throw new Fail(400, 'confirm', 'Type the child’s name exactly to confirm.');
  if (x.db.get("SELECT 1 x FROM incidents WHERE child_id = ? AND status != 'resolved'", x.child.id)) throw new Fail(409, 'incident_open', 'Close the open emergency first.');
  const others = guardiansOf(x.db, x.child.id).filter((u) => u !== x.actor.id);
  if (others.length && !x.db.get('SELECT 1 x FROM guardians WHERE family_id = ? AND user_id = ? AND is_owner = 1', x.child.family_id, x.actor.id)) throw new Fail(403, 'owner_only', 'This family has more than one guardian, so only the person who set it up can erase a child’s record.');
  x.db.tx(() => {
    // Once the record is gone nothing links them to the child, so write down now who may never read what stays with the school.
    for (const r of x.db.all("SELECT id FROM reports WHERE child_id = ? AND audience != 'family' AND school_id IS NOT NULL", x.child.id)) for (const u of [...guardiansOf(x.db, x.child.id), ...caregiversOf(x.db, x.child.id, x.now)]) x.db.run('INSERT OR IGNORE INTO report_blocked VALUES (?, ?)', r.id, u);
    notify(x.db, x.now, others, { title: `${x.child.name}’s record was erased`, body: `By ${x.actor.name}. It cannot be brought back.`, link: '/family' });
    x.db.run("DELETE FROM reports WHERE child_id = ? AND (audience = 'family' OR school_id IS NULL)", x.child.id);
    x.db.run('DELETE FROM codes WHERE used_at IS NULL AND data LIKE ?', `%${x.child.id}%`);
    x.db.run('UPDATE audit SET detail = \'\' WHERE child_id = ?', x.child.id);
    audit(x, 'child.erased', { child: x.child.id });
    x.db.run('DELETE FROM children WHERE id = ?', x.child.id);
  });
});
route('GET', '/children/:childId/export', 'guardian', 'Download everything a guardian may see about a child', async (x) => {
  const id = x.child.id, t = (sql: string) => x.db.all(sql, id);
  audit(x, 'child.exported', { child: id });
  const checkins = await Promise.all(t('SELECT mood, note_enc, at FROM checkins WHERE child_id = ? AND shared = 1').map(async (r) => ({ mood: r.mood, at: r.at, note: r.note_enc ? await x.vault.dec('checkin', r.note_enc) : '' })));
  const reports = await Promise.all(t("SELECT id, category, body_enc, status, created_at FROM reports WHERE child_id = ? AND audience != 'school'").map(async (r) => ({ category: r.category, status: r.status, at: r.created_at, text: await x.vault.dec('report', r.body_enc) })));
  return {
    about: 'Confidential reports made directly to a school are never part of an export, whether or not any exist.', madeAt: new Date(x.now).toISOString(),
    child: { name: x.child.name, birthYear: x.child.birth_year, medical: x.child.medical_enc ? await x.vault.dec('medical', x.child.medical_enc) : '', prefs: prefsOf(x.child) },
    contacts: await contacts(x, id), pickup: t('SELECT name, relation, valid_until FROM pickup_people WHERE child_id = ?'), consents: t('SELECT purpose, granted, method, at FROM consents WHERE child_id = ? ORDER BY at'),
    zones: t('SELECT name, lat, lng, radius_m FROM zones WHERE child_id = ?'), journeys: t('SELECT name, status, started_at, expected_at, ended_at FROM journeys WHERE child_id = ?'), locations: t('SELECT lat, lng, accuracy, at FROM locations WHERE child_id = ?'),
    incidents: t('SELECT kind, origin, type, status, outcome, opened_at, ack_at, resolved_at FROM incidents WHERE child_id = ?'), alerts: t('SELECT rule, title, detail, status, created_at FROM alerts WHERE child_id = ?'),
    checkins, reports, attendance: t('SELECT day, status FROM attendance WHERE child_id = ?'), releases: t('SELECT outcome, person, at FROM releases WHERE child_id = ?'),
    routines: t('SELECT kind, title, every_hours FROM routines WHERE child_id = ?'),
  };
});

const listRoute = (path: string, table: string, what: string) =>
  route('DELETE', `/children/:childId/${path}/:id`, 'guardian', `Remove ${what}`, (x) => { x.db.run(`DELETE FROM ${table} WHERE id = ? AND child_id = ?`, x.p.id, x.child.id); audit(x, path + '.removed', { child: x.child.id }); });
route('POST', '/children/:childId/contacts', 'guardian', 'Add an emergency contact', z.object({ name, relation, phone, priority: z.int().min(1).max(9).default(1) }), async (x) => {
  if (x.db.get('SELECT count(*) n FROM contacts WHERE child_id = ?', x.child.id)!.n >= 10) throw new Fail(409, 'limit', 'Ten contacts is the most we can hold.');
  const p = await x.vault.enc('phone', x.body.phone);
  insert(x.db, 'contacts', { id: uuid(), child_id: x.child.id, name: x.body.name, relation: x.body.relation, phone_enc: p, priority: x.body.priority, created_at: x.now });
  audit(x, 'contacts.added', { child: x.child.id, detail: x.body.name });
});
listRoute('contacts', 'contacts', 'an emergency contact');
route('POST', '/children/:childId/pickup', 'guardian', 'Add someone who may collect the child', z.object({ name, relation, validUntil: z.int().nullable().default(null) }), (x) => {
  insert(x.db, 'pickup_people', { id: uuid(), child_id: x.child.id, name: x.body.name, relation: x.body.relation, valid_until: x.body.validUntil, created_at: x.now });
  audit(x, 'pickup.added', { child: x.child.id, detail: x.body.name });
});
listRoute('pickup', 'pickup_people', 'an approved pickup person');
route('POST', '/children/:childId/pickup/:id/code', 'guardian', 'Make a one-time pickup code for an approved person, good for 12 hours', async (x) => {
  const p = x.db.get('SELECT * FROM pickup_people WHERE id = ? AND child_id = ? AND (valid_until IS NULL OR valid_until > ?)', x.p.id, x.child.id, x.now);
  if (!p) throw notFound();
  audit(x, 'pickup.code_made', { child: x.child.id, detail: p.name });
  return { code: await makeCode(x, 'pickup', { childId: x.child.id, personId: p.id }, DAY / 2, 6), person: p.name };
});
route('POST', '/children/:childId/caregivers', 'guardian', 'Invite a caregiver for this child only', z.object({ relation, seeLocation: z.boolean().default(false), until: z.int().nullable().default(null) }), async (x) => {
  audit(x, 'caregiver.invited', { child: x.child.id, detail: x.body.relation });
  return { code: await makeCode(x, 'invite', { kind: 'caregiver', childId: x.child.id, relation: x.body.relation, seeLocation: x.body.seeLocation, until: x.body.until, from: x.actor.name, label: x.child.name }, 7 * DAY) };
});
route('DELETE', '/children/:childId/caregivers/:userId', 'guardian', 'Stop a caregiver’s access at once', (x) => {
  x.db.run('DELETE FROM caregivers WHERE child_id = ? AND user_id = ?', x.child.id, x.p.userId);
  x.db.run('DELETE FROM notifications WHERE user_id = ? AND child_id = ?', x.p.userId, x.child.id);
  audit(x, 'caregiver.removed', { child: x.child.id });
});
route('POST', '/children/:childId/pair', 'guardian', 'Make a code that connects the child’s own device, good for 10 minutes', async (x) => {
  throttle(x.db, x.now, 'mkpair:' + x.actor.id, 20, 60 * MINUTE);
  return { code: await makeCode(x, 'pair', { childId: x.child.id }, 10 * MINUTE) };
});
route('DELETE', '/children/:childId/devices/:id', 'guardian', 'Disconnect a child’s device', (x) => {
  x.db.run("DELETE FROM sessions WHERE id = ? AND child_id = ? AND kind = 'child'", x.p.id, x.child.id); audit(x, 'device.removed', { child: x.child.id });
});
route('GET', '/children/:childId/history', 'guardian', 'Who opened or changed what', (x) => x.db.all('SELECT id, at, who_kind, who_name, action, detail FROM audit WHERE child_id = ? AND restricted = 0 AND id < ? ORDER BY id DESC LIMIT 50', x.child.id, Number(x.q.before) || Number.MAX_SAFE_INTEGER));

// school link
route('GET', '/schools/find/:code', 'adult', 'Look up a verified school by its join code', (x) => {
  throttle(x.db, x.now, 'find:' + x.actor.id, 30, 60 * MINUTE);
  const s = x.db.get("SELECT id, name, city FROM schools WHERE join_code = ? AND status = 'verified'", x.p.code.toUpperCase());
  if (!s) throw new Fail(404, 'not_found', 'No verified school uses that code.');
  return s;
});
route('POST', '/children/:childId/school', 'guardian', 'Ask a verified school to link this child', z.object({ code: z.string().max(20), className: z.string().trim().min(1).max(30), shareMedical: z.boolean() }), (x) => {
  const s = x.db.get("SELECT id, name FROM schools WHERE join_code = ? AND status = 'verified'", x.body.code.trim().toUpperCase());
  if (!s) throw new Fail(404, 'not_found', 'No verified school uses that code.');
  if (x.db.get("SELECT 1 x FROM enrolments WHERE child_id = ? AND status IN ('requested','active')", x.child.id)) throw new Fail(409, 'linked', 'This child is already linked to a school. End that link first.');
  x.db.tx(() => {
    insert(x.db, 'enrolments', { id: uuid(), child_id: x.child.id, school_id: s.id, class_name: x.body.className, share_medical: x.body.shareMedical ? 1 : 0, status: 'requested', requested_by: x.actor.id, created_at: x.now });
    insert(x.db, 'consents', { id: uuid(), child_id: x.child.id, user_id: x.actor.id, purpose: 'school', granted: 1, method: 'self_declared', at: x.now });
    audit(x, 'school.requested', { child: x.child.id, school: s.id, detail: s.name });
    notify(x.db, x.now, x.db.all("SELECT user_id FROM staff WHERE school_id = ? AND role = 'admin'", s.id).map((r) => r.user_id), { title: 'A family wants to link a child', body: `${x.body.className}. Check your own roll before you accept.`, link: `/school/${s.id}/students` });
  });
});
/** Ends the link at once. A child who is on the bus stays on that trip's list until someone marks them off it. */
export function endSchool(x: Ctx, childId: string) {
  const e = x.db.get("UPDATE enrolments SET status = 'ended', decided_at = ? WHERE child_id = ? AND status IN ('requested','active') RETURNING school_id", x.now, childId);
  if (!e) return false;
  x.db.run('DELETE FROM route_children WHERE child_id = ?', childId);
  // Staff keep no message that names the child, unless they also look after them at home.
  x.db.run('DELETE FROM notifications WHERE child_id = ?1 AND user_id IN (SELECT user_id FROM staff WHERE school_id = ?2) AND user_id NOT IN (SELECT g.user_id FROM guardians g JOIN children c ON c.family_id = g.family_id WHERE c.id = ?1)', childId, e.school_id);
  audit(x, 'school.ended', { child: childId, school: e.school_id });
  return true;
}
route('DELETE', '/children/:childId/school', 'guardian', 'End the school’s access to this child', (x) => {
  x.db.tx(() => {
    if (!endSchool(x, x.child.id)) throw notFound();
    insert(x.db, 'consents', { id: uuid(), child_id: x.child.id, user_id: x.actor.id, purpose: 'school', granted: 0, method: 'self_declared', at: x.now });
  });
});

// notifications
route('GET', '/pulse', 'adult', 'Unread count and open emergencies, for the badge and the banner', (x) => ({
  unread: x.db.get('SELECT count(*) n FROM notifications WHERE user_id = ? AND read_at IS NULL', x.actor.id)!.n,
  urgent: x.db.all(`SELECT DISTINCT i.id, i.kind, i.status, i.origin, i.level, i.opened_at, c.name child_name FROM incidents i JOIN children c ON c.id = i.child_id WHERE i.status != 'resolved' AND (
      c.family_id IN (SELECT family_id FROM guardians WHERE user_id = ?1)
      OR i.child_id IN (SELECT child_id FROM caregivers WHERE user_id = ?1 AND (expires_at IS NULL OR expires_at > ?2))
      OR EXISTS (SELECT 1 FROM enrolments e JOIN schools s ON s.id = e.school_id JOIN staff st ON st.school_id = s.id WHERE e.child_id = i.child_id AND e.school_id = i.school_id AND e.status = 'active' AND s.status = 'verified' AND st.user_id = ?1 AND st.role IN ('admin','safeguarding'))) ORDER BY i.opened_at`, x.actor.id, x.now),
}));
route('GET', '/notifications', 'adult', 'Latest notifications', (x) => x.db.all('SELECT id, urgent, title, body, link, created_at, read_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 60', x.actor.id));
route('POST', '/notifications/read', 'adult', 'Mark notifications as read', (x) => { x.db.run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', x.now, x.actor.id); });

export { adult, caregiversOf, guardiansOf };
