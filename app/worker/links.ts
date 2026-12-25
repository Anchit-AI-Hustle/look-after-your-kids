/** Transparent warning signs in a web address. These are written rules, not a model, and "none found" never means "safe". */
const BRANDS = ['google', 'instagram', 'whatsapp', 'paytm', 'phonepe', 'roblox', 'youtube', 'facebook', 'netflix', 'sbi', 'hdfc', 'icici', 'amazon', 'flipkart', 'snapchat'];
const SHORT = ['bit.ly', 'tinyurl.com', 't.co', 'cutt.ly', 'rb.gy', 'is.gd', 'goo.gl', 'shorturl.at', 'ow.ly'];
const BAIT = /(free|win|prize|gift|lucky|reward|claim|unlock|robux|v-?bucks|kyc|verify|suspend|urgent|lottery)/i;
const deleet = (s: string) => s.replace(/0/g, 'o').replace(/[1!]/g, 'l').replace(/3/g, 'e').replace(/5/g, 's').replace(/vv/g, 'w').replace(/rn/g, 'm');
export function linkSigns(input: string): string[] {
  let u: URL;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(input) ? input : 'https://' + input); } catch { return ['This is not a normal web address.']; }
  const h = u.hostname.toLowerCase(), out: string[] = [];
  if (!/^https?:$/.test(u.protocol)) out.push('It is not an ordinary web link, so it may try to run something.');
  if (u.protocol === 'http:') out.push('It does not use a secure connection.');
  if (u.username) out.push('It hides the real site behind an @ sign.');
  if (/^\d+(\.\d+){3}$/.test(h) || h.startsWith('[')) out.push('It uses a number instead of a site name.');
  if (h.split('.').some((p) => p.startsWith('xn--'))) out.push('It uses look-alike letters from another alphabet.');
  if (SHORT.includes(h)) out.push('It is a shortened link, so you cannot see where it goes.');
  const labels = h.split('.'), india = /\.(co|gov|org|ac|net)\.[a-z]{2}$/.test(h), owner = labels.at(india ? -3 : -2) ?? '';
  const brand = BRANDS.find((b) => { const words = h.split(/[.-]/); return owner !== b && words.some((w) => w === b || (b.length > 3 && deleet(w) === b)); });
  if (brand) out.push(`It mentions "${brand}" but does not belong to ${brand}.`);
  if (BAIT.test(h) || (BAIT.test(u.pathname + u.search) && /free|win|prize|gift|reward|robux|bucks|lottery/i.test(u.pathname + u.search))) out.push('It uses words that scam links often use, such as free, prize or verify.');
  if (/\.(apk|exe|scr|bat|msi|dmg)$/i.test(u.pathname)) out.push('It downloads a program.');
  return out;
}
