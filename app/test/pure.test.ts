import { describe, expect, it } from 'vitest';
import { insideZone, metres, metresToPath } from '../worker/geo';
import { linkSigns } from '../worker/links';
import { Vault } from '../worker/crypto';

describe('distance', () => {
  it('matches a known distance (Mumbai to Pune airports, about 124 km)', () => { const d = metres([19.0896, 72.8656], [18.5822, 73.9197]); expect(d / 1000).toBeGreaterThan(120); expect(d / 1000).toBeLessThan(128); });
  it('measures to the nearest part of a path, not just its corners', () => { expect(metresToPath([18.53, 73.851], [[18.52, 73.85], [18.54, 73.85]])).toBeCloseTo(105.4, 0); });
  it('does not guess on the edge of a zone or with a vague reading', () => {
    const z = { lat: 18.52, lng: 73.85, radius_m: 100 };
    expect(insideZone([18.52, 73.85], 10, z)).toBe(true); expect(insideZone([18.53, 73.85], 10, z)).toBe(false); expect(insideZone([18.5209, 73.85], 30, z)).toBeNull(); expect(insideZone([18.53, 73.85], 900, z)).toBeNull();
  });
});
describe('link warning signs, on a labelled synthetic set', () => {
  const risky = ['http://192.168.4.20/login', 'https://paypal.com@evil.example/x', 'https://bit.ly/3xyz', 'https://instagram-login.example.com', 'https://free-robux.example/claim', 'https://xn--pypal-4ve.com', 'https://g00gle.com', 'https://sbi-kyc-update.in', 'https://site.example/game.apk', 'https://win-iphone.example', 'javascript:alert(1)', 'https://whatsapp.gift-cards.example'];
  const plain = ['https://www.google.com/search?q=dogs', 'https://en.wikipedia.org/wiki/India', 'https://www.youtube.com/watch?v=abc', 'https://ncert.nic.in/textbook.php', 'https://www.amazon.in/dp/B0', 'https://m.facebook.com', 'https://accounts.google.co.in', 'https://khanacademy.org/math', 'https://retail.sbi.co.in', 'https://www.bbc.co.uk/news'];
  it('flags every risky example', () => expect(risky.filter((u) => !linkSigns(u).length)).toEqual([]));
  it('leaves ordinary sites alone', () => expect(plain.filter((u) => linkSigns(u).length)).toEqual([]));
});
describe('encryption', () => {
  it('will not open a value moved to another column, or with another key', async () => {
    const v = await Vault.open('ab'.repeat(32)), box = await v.enc('phone', '98'); expect(await v.dec('phone', box)).toBe('98'); await expect(v.dec('medical', box)).rejects.toThrow(); await expect((await Vault.open('cd'.repeat(32))).dec('phone', box)).rejects.toThrow();
  });
});
