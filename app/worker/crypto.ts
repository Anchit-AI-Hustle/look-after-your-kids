const te = new TextEncoder(), td = new TextDecoder();
export const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b as ArrayBuffer)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const unhex = (s: string) => new Uint8Array((s.match(/../g) ?? []).map((x) => parseInt(x, 16)));
const b64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export const token = () => hex(crypto.getRandomValues(new Uint8Array(32)));

/** Codes people type: no 0/O/1/I/L/U. 30^8 is about 650 billion. */
export function humanCode(len = 8) {
  const A = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
  let out = '';
  while (out.length < len) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 240 && out.length < len) out += A[b % 30];
  return out;
}
export const normCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

export function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** One master secret (APP_KEY, 32 bytes hex) is split into an encryption key and a MAC key with HKDF. */
export class Vault {
  private constructor(private aes: CryptoKey, private hmac: CryptoKey) {}
  static async open(appKey: string) {
    if (!/^[0-9a-f]{64}$/i.test(appKey ?? '')) throw new Error('APP_KEY must be 64 hex characters');
    const base = await crypto.subtle.importKey('raw', unhex(appKey), 'HKDF', false, ['deriveKey']);
    const p = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('layk-v1'), info: te.encode(info) });
    return new Vault(
      await crypto.subtle.deriveKey(p('enc'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
      await crypto.subtle.deriveKey(p('mac'), base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']),
    );
  }
  async mac(purpose: string, value: string) {
    return hex(await crypto.subtle.sign('HMAC', this.hmac, te.encode(purpose + '\0' + value)));
  }
  /** `purpose` is authenticated, so a value copied into another column will not decrypt. */
  async enc(purpose: string, plain: string) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(purpose) }, this.aes, te.encode(plain)));
    return b64(iv) + '.' + b64(ct);
  }
  async dec(purpose: string, box: string) {
    const [iv, ct] = box.split('.');
    return td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv), additionalData: te.encode(purpose) }, this.aes, unb64(ct)));
  }
}

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function newTotpSecret() { return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => B32[b & 31]).join(''); }
export async function totpAt(secret: string, step: number) {
  let bits = '';
  for (const c of secret) bits += B32.indexOf(c).toString(2).padStart(5, '0');
  const raw = new Uint8Array(Math.floor(bits.length / 8)).map((_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2));
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const msg = new DataView(new ArrayBuffer(8)); msg.setUint32(0, Math.floor(step / 2 ** 32)); msg.setUint32(4, step >>> 0);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg.buffer));
  const o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
}
/** Returns the matched step (so it can't be replayed) or 0. Accepts one step of clock drift. */
export async function checkTotp(secret: string, code: string, now: number, lastStep: number) {
  const s = Math.floor(now / 30000);
  for (const step of [s, s - 1, s + 1]) if (step > lastStep && same(await totpAt(secret, step), code)) return step;
  return 0;
}
