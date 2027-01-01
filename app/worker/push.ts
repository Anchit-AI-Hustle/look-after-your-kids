import type { Env } from './core';
import { uuid, MINUTE } from './core';
import type { Db } from './db';
import type { Vault } from './crypto';

/**
 * Phone alerts when the app is closed (Web Push, RFC 8030 and 8292). The message is empty on purpose:
 * Google, Apple, Mozilla or Microsoft carry it, and a locked screen shows it, so it never says who or what.
 */
export type Net = (url: string, init: RequestInit) => Promise<Response>;
const HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
export function pushAddress(s: string) {
  try { const u = new URL(s); return u.protocol === 'https:' && !u.port && !u.username && !u.password && HOSTS.test(u.hostname); } catch { return false; }
}
const te = new TextEncoder();
const url64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const ALG = { name: 'ECDSA', namedCurve: 'P-256' };

/** This service's own signing key. Made once, kept encrypted. */
async function signer(db: Db, vault: Vault): Promise<JsonWebKey> {
  const get = () => db.get<{ v: string }>("SELECT v FROM kv WHERE k = 'push-key'")?.v;
  if (!get()) {
    const pair = (await crypto.subtle.generateKey(ALG, true, ['sign', 'verify'])) as CryptoKeyPair;
    db.run("INSERT OR IGNORE INTO kv VALUES ('push-key', ?)", await vault.enc('push-key', JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey))));
  }
  return JSON.parse(await vault.dec('push-key', get()!));
}
const publicKey = (k: JsonWebKey) => url64(new Uint8Array([4, ...bytes(k.x!), ...bytes(k.y!)]));
export const pushKey = async (db: Db, vault: Vault) => publicKey(await signer(db, vault));

export interface Post { db: Db; vault: Vault; now: number; net: Net; nap?: (ms: number) => Promise<unknown> }
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** Sends one empty alert to each of these people's phones. Returns how many a push service accepted. */
export async function ring({ db, vault, now, net, nap = sleep }: Post, users: string[], session?: string) {
  const subs = [...new Set(users)].flatMap((u) => db.all<{ id: string; endpoint: string }>('SELECT p.id, p.endpoint FROM push_subs p JOIN sessions s ON s.id = p.session_id WHERE p.user_id = ?1 AND s.expires_at > ?2 AND (?3 IS NULL OR p.session_id = ?3)', u, now, session ?? null));
  if (!subs.length) return 0;
  const jwk = await signer(db, vault), key = await crypto.subtle.importKey('jwk', jwk, ALG, false, ['sign']), k = publicKey(jwk);
  const one = async (s: { id: string; endpoint: string }) => {
    const claims = { aud: new URL(s.endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: 'https://look-after-your-kids.anchit-tandon.com' };
    const head = [{ typ: 'JWT', alg: 'ES256' }, claims].map((o) => url64(te.encode(JSON.stringify(o)))).join('.');
    const sig = url64(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(head))));
    for (const wait of [1000, 4000, 0]) {
      const status = await net(s.endpoint, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { Authorization: `vapid t=${head}.${sig}, k=${k}`, TTL: '3600', Urgency: 'high' } }).then((r) => r.status, () => 0);
      if (status >= 200 && status < 300) return 1;
      if (status === 404 || status === 410) { db.run('DELETE FROM push_subs WHERE id = ?', s.id); return 0; }
      if (status && status !== 429 && status < 500) { console.error(JSON.stringify({ level: 'error', path: 'push', status })); return 0; }
      if (wait) await nap(wait);
    }
    console.error(JSON.stringify({ level: 'error', path: 'push', message: 'gave up after 3 tries' })); // the next reminder tries again
    return 0;
  };
  return (await Promise.all(subs.map(one))).reduce<number>((a, b) => a + b, 0);
}
/** Takes every urgent notice not yet sent, marks it first so it is never sent twice, and rings once for each person. */
export async function deliver(p: Post & { env: Env }) {
  if (p.env.PHONE_ALERTS !== 'on') return 0;
  const due = p.db.all<{ user_id: string; created_at: number }>('UPDATE notifications SET pushed_at = ? WHERE urgent = 1 AND pushed_at IS NULL RETURNING user_id, created_at', p.now);
  return ring(p, due.filter((n) => n.created_at > p.now - 10 * MINUTE).map((n) => n.user_id));
}
export function keepPhone(db: Db, now: number, user: string, session: string, endpoint: string) {
  db.run('DELETE FROM push_subs WHERE endpoint = ? OR session_id = ?', endpoint, session);
  db.run('INSERT INTO push_subs VALUES (?, ?, ?, ?, ?)', uuid(), user, session, endpoint, now);
}
