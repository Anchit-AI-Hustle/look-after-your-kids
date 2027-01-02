import { z } from 'zod';
import { deleteCookie } from 'hono/cookie';
import { insert } from '../db';
import { checkTotp, humanCode, newTotpSecret, normCode, same, token } from '../crypto';
import { shown } from './platform';
import { adult, audit, COOKIE, Fail, guardiansOf, HOUR, keepCookie, MINUTE, SESSION_TTL, notFound, notify, route, spendCode, throttle, uuid, type Ctx } from '../core';

/**
 * The browser stretches the password with PBKDF2-SHA256 (600,000 rounds, salted with the email) and sends only the result.
 * We store an HMAC of it under a key that lives outside the database, so a stolen database alone cannot be guessed against,
 * and the slow part stays off a server plan that allows 10 ms of CPU per request.
 */
const key = z.string().regex(/^[0-9a-f]{64}$/, 'the password could not be read');
const email = z.email('that is not an email address').max(200).transform((s) => s.trim().toLowerCase());
export const name = z.string().trim().min(1, 'this cannot be empty').max(80);

export async function startSession(x: Ctx, s: { userId?: string; childId?: string; label: string; pairedBy?: string }) {
  const t = token(), ttl = SESSION_TTL[s.childId ? 'child' : 'adult'];
  insert(x.db, 'sessions', { token_mac: await x.vault.mac('session', t), id: uuid(), kind: s.childId ? 'child' : 'adult', user_id: s.userId ?? null, child_id: s.childId ?? null, paired_by: s.pairedBy ?? null,
    label: s.label.slice(0, 80), created_at: x.now, seen_at: x.now, expires_at: x.now + ttl });
  keepCookie(x.c, t, ttl);
}
export const device = (x: Ctx) => {
  const ua = x.c.req.header('user-agent') ?? '';
  const os = /iPad/.test(ua) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'Device';
  return `${os}, ${/Edg/.test(ua) ? 'Edge' : /Firefox/.test(ua) ? 'Firefox' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'browser'}`;
};
const ip = (x: Ctx) => x.c.req.header('cf-connecting-ip') ?? 'local';
async function freshRecovery(x: Ctx, userId: string) {
  const codes = Array.from({ length: 8 }, () => humanCode(12));
  const macs = await Promise.all(codes.map((c) => x.vault.mac('recovery', c)));
  x.db.run('DELETE FROM recovery_codes WHERE user_id = ?', userId);
  macs.forEach((m) => insert(x.db, 'recovery_codes', { user_id: userId, code_mac: m }));
  return codes.map((c) => c.match(/.{4}/g)!.join('-'));
}

route('POST', '/auth/signup', 'open', 'Create an adult account with an access code or an invitation code',
  z.object({ email, name, key, code: z.string().min(4).max(60), adult: z.literal(true, 'you must be 18 or over') }), async (x) => {
    throttle(x.db, x.now, 'signup:' + await x.vault.mac('ip', ip(x)), 20, HOUR);
    const invited = x.db.get('SELECT 1 x FROM codes WHERE code_mac = ? AND used_at IS NULL AND expires_at > ?', await x.vault.mac('code:invite', normCode(x.body.code)), x.now);
    if (!invited && !(x.env.SIGNUP_CODE && same(normCode(x.body.code), normCode(x.env.SIGNUP_CODE)))) throw new Fail(400, 'bad_code', 'That access code is not right. You need one from this service or an invitation from a family or school.');
    if (x.db.get('SELECT 1 x FROM users WHERE email = ?', x.body.email)) throw new Fail(409, 'email_taken', 'There is already an account with that email. Try signing in.');
    const id = uuid(), mac = await x.vault.mac('password', x.body.key);
    insert(x.db, 'users', { id, email: x.body.email, name: x.body.name, key_mac: mac, created_at: x.now });
    const recovery = await freshRecovery(x, id);
    await startSession(x, { userId: id, label: device(x) });
    audit({ ...x, actor: { kind: 'adult', id, name: x.body.name, sid: '', platformAdmin: false, mfa: false } }, 'account.created');
    return { recovery, invited: !!invited };
  });

route('POST', '/auth/login', 'open', 'Sign in', z.object({ email, key, otp: z.string().max(10).optional() }), async (x) => {
  // Ten tries from one place, so a stranger elsewhere cannot lock a parent out, and a wider limit across all places.
  const who = await x.vault.mac('email', x.body.email), from = await x.vault.mac('ip', ip(x)), here = `login:${who}:${from}`;
  throttle(x.db, x.now, here, 10, 15 * MINUTE);
  throttle(x.db, x.now, 'loginall:' + who, 100, 15 * MINUTE);
  throttle(x.db, x.now, 'loginip:' + from, 60, 15 * MINUTE);
  const u = x.db.get('SELECT * FROM users WHERE email = ?', x.body.email), mac = await x.vault.mac('password', x.body.key);
  if (!u || !same(u.key_mac, mac)) throw new Fail(401, 'bad_login', 'That email and password do not match.');
  if (u.totp_on) {
    if (!x.body.otp) return { needOtp: true };
    const step = await checkTotp(await x.vault.dec('totp', u.totp_enc), x.body.otp.replace(/\s/g, ''), x.now, u.totp_step);
    if (!step) throw new Fail(401, 'bad_otp', 'That 6-digit code is not right. Wait for the next one and try again.');
    x.db.run('UPDATE users SET totp_step = ? WHERE id = ?', step, u.id);
  }
  x.db.run('DELETE FROM attempts WHERE bucket = ?', here);
  await startSession(x, { userId: u.id, label: device(x) });
});

route('POST', '/auth/recover', 'open', 'Set a new password with a recovery code. Signs out every device and turns off two-step sign-in',
  z.object({ email, code: z.string().max(40), key }), async (x) => {
    throttle(x.db, x.now, 'recover:' + await x.vault.mac('email', x.body.email), 5, HOUR);
    const u = x.db.get('SELECT * FROM users WHERE email = ?', x.body.email);
    const spent = u && x.db.get('UPDATE recovery_codes SET used_at = ? WHERE user_id = ? AND code_mac = ? AND used_at IS NULL RETURNING 1 x', x.now, u.id, await x.vault.mac('recovery', normCode(x.body.code)));
    if (!u || !spent) throw new Fail(400, 'bad_code', 'That email and recovery code do not match.');
    const mac = await x.vault.mac('password', x.body.key);
    x.db.tx(() => {
      x.db.run('UPDATE users SET key_mac = ?, totp_on = 0, totp_enc = NULL WHERE id = ?', mac, u.id);
      x.db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
      notify(x.db, x.now, [u.id], { title: 'Your password was changed', body: 'A recovery code was used. Two-step sign-in was turned off, so please turn it on again.', link: '/settings' });
    });
    await startSession(x, { userId: u.id, label: device(x) });
  });

route('POST', '/auth/logout', 'adult', 'Sign out this device', (x) => { x.db.run('DELETE FROM sessions WHERE id = ?', x.actor.sid); deleteCookie(x.c, COOKIE, { path: '/', secure: true }); });

route('GET', '/me', 'open', 'Who is signed in, and what they can open', (x) => {
  const features = { liveLocation: x.env.LIVE_LOCATION === 'on', evidence: x.env.EVIDENCE_UPLOADS === 'on', vision: x.env.VISION_EVENTS === 'on', outsideAlerts: x.env.PHONE_ALERTS === 'on', places: x.env.PLACE_SEARCH === 'on', room: x.env.ROOM_MONITOR === 'on' };
  const a = x.actor;
  if (!a) return { actor: null, features };
  if (a.kind === 'child') return { actor: { kind: 'child', id: a.id, name: a.name }, features, ...shown(x, 'children') };
  return {
    actor: { kind: 'adult', id: a.id, name: a.name, mfa: a.mfa, platformAdmin: a.platformAdmin }, features, ...shown(x, ...(x.db.get('SELECT 1 x FROM staff WHERE user_id = ?', a.id) ? ['schools'] : []), ...(x.db.get('SELECT 1 x FROM guardians WHERE user_id = ?', a.id) || x.db.get('SELECT 1 x FROM caregivers WHERE user_id = ?', a.id) ? ['families'] : [])),
    families: x.db.all('SELECT f.id, f.name, g.is_owner, g.relation FROM families f JOIN guardians g ON g.family_id = f.id WHERE g.user_id = ? ORDER BY f.created_at', a.id),
    children: x.db.all(`SELECT c.id, c.name, c.birth_year, c.family_id, 'guardian' access, 1 see_location FROM children c JOIN guardians g ON g.family_id = c.family_id WHERE g.user_id = ?1
      UNION ALL SELECT c.id, c.name, c.birth_year, c.family_id, 'caregiver', k.see_location FROM children c JOIN caregivers k ON k.child_id = c.id WHERE k.user_id = ?1 AND (k.expires_at IS NULL OR k.expires_at > ?2) ORDER BY 2`, a.id, x.now),
    schools: x.db.all('SELECT s.id, s.name, s.city, s.status, group_concat(st.role) roles FROM schools s JOIN staff st ON st.school_id = s.id WHERE st.user_id = ? GROUP BY s.id ORDER BY s.name', a.id)
      .map((s) => ({ ...s, roles: s.roles.split(',') })),
  };
});

route('GET', '/account', 'adult', 'Sign-in security for the signed-in adult', (x) => ({
  email: x.db.get('SELECT email FROM users WHERE id = ?', x.actor.id)!.email, mfa: adult(x).mfa,
  recoveryLeft: x.db.get('SELECT count(*) n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL', x.actor.id)!.n,
  sessions: x.db.all('SELECT id, label, created_at, seen_at FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY seen_at DESC', x.actor.id, x.now).map((s) => ({ ...s, current: s.id === x.actor.sid })),
}));
route('DELETE', '/account/sessions/:id', 'adult', 'Sign out one of your own devices', (x) => { x.db.run('DELETE FROM sessions WHERE id = ? AND user_id = ?', x.p.id, x.actor.id); });

const confirmKey = async (x: Ctx, k: string) => {
  throttle(x.db, x.now, 'confirm:' + x.actor.id, 10, 15 * MINUTE);
  if (!same(x.db.get('SELECT key_mac FROM users WHERE id = ?', x.actor.id)!.key_mac, await x.vault.mac('password', k))) throw new Fail(400, 'bad_login', 'That password is not right.');
};
route('POST', '/account/password', 'adult', 'Change your password. Every other device is signed out', z.object({ key, newKey: key }), async (x) => {
  await confirmKey(x, x.body.key);
  const mac = await x.vault.mac('password', x.body.newKey);
  x.db.tx(() => { x.db.run('UPDATE users SET key_mac = ? WHERE id = ?', mac, x.actor.id); x.db.run('DELETE FROM sessions WHERE user_id = ? AND id != ?', x.actor.id, x.actor.sid); audit(x, 'account.password_changed'); });
});
route('POST', '/account/delete', 'adult', 'Delete your account. Refused while a child or a school would be left with nobody', z.object({ key }), async (x) => {
  await confirmKey(x, x.body.key);
  const me = x.actor.id;
  if (x.db.get('SELECT 1 x FROM guardians g JOIN children c ON c.family_id = g.family_id WHERE g.user_id = ? AND g.is_owner = 1', me)) throw new Fail(409, 'owner', 'You set up a family that still has children in it. Hand the family over to another guardian, or erase the children’s records first.');
  if (x.db.get("SELECT 1 x FROM staff s WHERE s.user_id = ?1 AND s.role IN ('admin','safeguarding') AND NOT EXISTS (SELECT 1 FROM staff o WHERE o.school_id = s.school_id AND o.role = s.role AND o.user_id != ?1)", me)) throw new Fail(409, 'last_staff', 'You are the only administrator or safeguarding lead at a school. Name someone else first.');
  x.db.tx(() => {
    for (const c of x.db.all('SELECT c.id FROM children c JOIN guardians g ON g.family_id = c.family_id WHERE g.user_id = ?', me)) { audit(x, 'guardian.removed', { child: c.id }); notify(x.db, x.now, guardiansOf(x.db, c.id).filter((u) => u !== me), { child: c.id, title: `${x.actor.name} left the family here`, body: 'They deleted their account. Check which devices they connected.', link: `/children/${c.id}/permissions` }); }
    x.db.run('DELETE FROM codes WHERE created_by = ?', me);
    x.db.run('DELETE FROM families WHERE id IN (SELECT family_id FROM guardians WHERE user_id = ? AND is_owner = 1)', me);
    x.db.run('DELETE FROM users WHERE id = ?', me);
  });
  deleteCookie(x.c, COOKIE, { path: '/', secure: true });
});
route('POST', '/account/mfa/start', 'adult', 'Begin turning on two-step sign-in', z.object({ key }), async (x) => {
  await confirmKey(x, x.body.key);
  if (adult(x).mfa) throw new Fail(409, 'already_on', 'Two-step sign-in is already on.');
  const s = newTotpSecret(), u = x.db.get('SELECT email FROM users WHERE id = ?', x.actor.id)!, box = await x.vault.enc('totp', s);
  x.db.run('UPDATE users SET totp_enc = ?, totp_on = 0 WHERE id = ?', box, x.actor.id);
  return { secret: s, uri: `otpauth://totp/${encodeURIComponent('Look After Your Kids:' + u.email)}?secret=${s}&issuer=${encodeURIComponent('Look After Your Kids')}` };
});
route('POST', '/account/mfa/confirm', 'adult', 'Finish turning on two-step sign-in', z.object({ otp: z.string().max(10) }), async (x) => {
  throttle(x.db, x.now, 'confirm:' + x.actor.id, 10, 15 * MINUTE);
  const u = x.db.get('SELECT totp_enc FROM users WHERE id = ?', x.actor.id)!;
  if (!u.totp_enc) throw new Fail(400, 'not_started', 'Start again from the beginning.');
  const step = await checkTotp(await x.vault.dec('totp', u.totp_enc), x.body.otp.replace(/\s/g, ''), x.now, 0);
  if (!step) throw new Fail(400, 'bad_otp', 'That code is not right. Check the time on your phone and try the next one.');
  x.db.run('UPDATE users SET totp_on = 1, totp_step = ? WHERE id = ?', step, x.actor.id);
  audit(x, 'account.mfa_on');
});
route('POST', '/account/mfa/off', 'adult', 'Turn off two-step sign-in', z.object({ key }), async (x) => {
  await confirmKey(x, x.body.key);
  x.db.run('UPDATE users SET totp_on = 0, totp_enc = NULL WHERE id = ?', x.actor.id); audit(x, 'account.mfa_off');
});
route('POST', '/account/recovery', 'adult', 'Replace your recovery codes', z.object({ key }), async (x) => { await confirmKey(x, x.body.key); return { recovery: await freshRecovery(x, x.actor.id) }; });

route('POST', '/pair', 'open', 'Connect a child’s own device with a code from a guardian', z.object({ code: z.string().max(20) }), async (x) => {
  throttle(x.db, x.now, 'pair:' + await x.vault.mac('ip', ip(x)), 10, 15 * MINUTE);
  const d = await spendCode(x, 'pair', x.body.code);
  if (!x.db.get('SELECT 1 x FROM children WHERE id = ?', d.childId)) throw notFound();
  await startSession(x, { childId: d.childId, label: device(x), pairedBy: d.createdBy });
  const child = x.db.get('SELECT name FROM children WHERE id = ?', d.childId)!;
  audit({ ...x, actor: { kind: 'child', id: d.childId, name: child.name, sid: '', familyId: '' } }, 'device.paired', { child: d.childId, detail: device(x) });
  notify(x.db, x.now, [d.createdBy, ...guardiansOf(x.db, d.childId)], { child: d.childId, title: `${child.name}’s device is connected`, body: `${device(x)}. If this was not ${child.name}’s own phone, disconnect it in Permissions.`, link: `/children/${d.childId}/devices` });
  return { name: child.name };
});

route('GET', '/invites/:code', 'adult', 'See what an invitation gives before accepting it', async (x) => {
  throttle(x.db, x.now, 'invite:' + x.actor.id, 30, 15 * MINUTE);
  const row = x.db.get('SELECT data FROM codes WHERE code_mac = ? AND used_at IS NULL AND expires_at > ?', await x.vault.mac('code:invite', normCode(x.p.code)), x.now);
  if (!row) throw new Fail(400, 'bad_code', 'That code is wrong, already used or out of date. Ask for a new one.');
  const d = JSON.parse(row.data);
  return { kind: d.kind, from: d.from, to: d.label, relation: d.relation, role: d.role };
});
route('POST', '/invites/accept', 'adult', 'Accept an invitation to a family, a child or a school', z.object({ code: z.string().max(20) }), async (x) => {
  throttle(x.db, x.now, 'invite:' + x.actor.id, 30, 15 * MINUTE);
  const d = await spendCode(x, 'invite', x.body.code), me = x.actor.id;
  if (d.kind === 'guardian') {
    x.db.run('INSERT OR IGNORE INTO guardians VALUES (?, ?, ?, 0, ?)', d.familyId, me, d.relation, x.now);
    for (const c of x.db.all('SELECT id FROM children WHERE family_id = ?', d.familyId)) audit(x, 'guardian.joined', { child: c.id, detail: d.relation });
  } else if (d.kind === 'caregiver') {
    x.db.run('INSERT OR REPLACE INTO caregivers VALUES (?, ?, ?, ?, ?, ?)', d.childId, me, d.relation, d.seeLocation ? 1 : 0, d.until ?? null, x.now);
    audit(x, 'caregiver.joined', { child: d.childId, detail: d.relation });
  } else {
    // An administrator may start out as the only safeguarding lead, but cannot quietly add themselves to an existing team and read its cases.
    if (d.role === 'safeguarding' && d.createdBy === me && x.db.get("SELECT 1 x FROM staff WHERE school_id = ? AND role = 'safeguarding'", d.schoolId)) throw new Fail(403, 'own_invite', 'You cannot make yourself a safeguarding lead while the school already has one.');
    x.db.run('INSERT OR IGNORE INTO staff VALUES (?, ?, ?, ?)', d.schoolId, me, d.role, x.now);
    audit(x, 'staff.joined', { school: d.schoolId, detail: d.role });
  }
  notify(x.db, x.now, [d.createdBy], { title: `${x.actor.name} accepted your invitation`, body: d.label, child: d.childId ?? null, link: d.kind === 'staff' ? `/school/${d.schoolId}/people` : '/family' });
  return { kind: d.kind, schoolId: d.schoolId, childId: d.childId };
});

route('POST', '/platform/claim', 'adult', 'Become a platform administrator with the owner’s code', z.object({ code: z.string().max(80) }), async (x) => {
  throttle(x.db, x.now, 'claim:' + x.actor.id, 5, HOUR);
  if (!x.env.ADMIN_CODE || !same(await x.vault.mac('admin', x.body.code), await x.vault.mac('admin', x.env.ADMIN_CODE))) throw new Fail(400, 'bad_code', 'That code is not right.');
  x.db.run('UPDATE users SET platform_admin = 1 WHERE id = ?', x.actor.id); audit(x, 'platform.claimed');
});
route('GET', '/platform/schools', 'platform', 'Schools and their verification state', (x) => x.db.all(`SELECT s.id, s.name, s.city, s.status, s.created_at, (SELECT u.email FROM staff st JOIN users u ON u.id = st.user_id WHERE st.school_id = s.id AND st.role = 'admin' ORDER BY st.added_at LIMIT 1) contact FROM schools s ORDER BY s.status = 'pending' DESC, s.created_at DESC`));
route('POST', '/platform/schools/:schoolId', 'platform', 'Verify or suspend a school', z.object({ status: z.enum(['verified', 'suspended']), checked: z.string().trim().min(5, 'say how you checked this school').max(300) }), (x) => {
  const s = x.db.get('UPDATE schools SET status = ? WHERE id = ? RETURNING name', x.body.status, x.p.schoolId);
  if (!s) throw notFound();
  audit(x, 'school.' + x.body.status, { school: x.p.schoolId, detail: x.body.checked });
  notify(x.db, x.now, x.db.all('SELECT DISTINCT user_id FROM staff WHERE school_id = ?', x.p.schoolId).map((r) => r.user_id), { title: `${s.name} is now ${x.body.status}`, body: x.body.status === 'verified' ? 'Families can now link their children.' : 'Access to children’s records has stopped.', link: `/school/${x.p.schoolId}` });
  for (const e of x.db.all("SELECT child_id FROM enrolments WHERE school_id = ? AND status = 'active'", x.p.schoolId)) notify(x.db, x.now, guardiansOf(x.db, e.child_id), { child: e.child_id, urgent: x.body.status === 'suspended', title: `${s.name} is ${x.body.status === 'verified' ? 'connected again' : 'paused here'}`,
    body: x.body.status === 'verified' ? 'Reports, messages and emergencies can reach the school again.' : 'Nobody at the school can read reports, messages or emergencies in this app. Call them if you need them.', link: `/children/${e.child_id}/school` });
});
