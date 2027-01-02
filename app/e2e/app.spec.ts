import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { totpAt } from '../worker/crypto';

const SIZES = { phone: [390, 844], tablet: [820, 1180], desktop: [1440, 900] } as const, PW = 'three plain words';
const TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64');
const problems: string[] = [];
mkdirSync('e2e/shots', { recursive: true });

async function person(browser: Browser, name: string, size: keyof typeof SIZES = 'phone', opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: SIZES[size][0], height: SIZES[size][1] }, ...opts }), page = await ctx.newPage();
  await ctx.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ contentType: 'image/png', body: TILE })); // map pictures are stubbed: no test traffic to OpenStreetMap
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${name} ${page.url()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`${name} ${page.url()}: ${e.message}`));
  return { ctx, page };
}
const submit = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click();
const submitLink = (p: Page, name: string) => p.getByRole('link', { name, exact: true }).click();
async function signUp(p: Page, name: string, code = 'TEST-CODE') {
  await p.goto('/sign-up');
  await p.getByLabel('Your name').fill(name); await p.getByLabel('Email').fill(`${name.toLowerCase()}@example.test`); await p.getByLabel('Password').fill(PW); await p.getByLabel('Access or invitation code').fill(code); await p.getByLabel('I am 18 or older').check();
  await submit(p, 'Create account'); await expect(p.getByText('Save your recovery codes')).toBeVisible({ timeout: 20_000 }); await submit(p, 'I have saved them');
}
const code = async (p: Page) => (await p.locator('.codebox output').last().innerText()).replace(/\s/g, '');
const nav = async (p: Page, label: string) => { const b = p.getByRole('button', { name: 'Open menu' }); if (await b.isVisible()) await b.click(); await p.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: label, exact: true }).click(); };

test.describe.configure({ mode: 'serial' });
let mum: Page, kid: Page, kidCtx: BrowserContext, dad: Page, head: Page, lead: Page, bus: Page, owner: Page, other: Page, childId = '', schoolId = '', incidentUrl = '', caseUrl = '';

test('guardian signs up, adds a child, a contact and a phone', async ({ browser }) => {
  mum = (await person(browser, 'mum')).page; await signUp(mum, 'Asha');
  await mum.getByLabel('Family name').fill('Test family'); await mum.getByLabel('Relation to the child').fill('mother'); await submit(mum, 'Create family');
  await mum.getByRole('link', { name: 'Add a child' }).click();
  await mum.getByLabel('First name or nickname').fill('Aarav'); await mum.getByLabel('Birth year').fill('2016'); await mum.getByLabel(/I am this child’s parent/).check(); await submit(mum, 'Add child');
  await expect(mum.getByRole('heading', { name: 'Aarav', level: 1 })).toBeVisible(); childId = mum.url().split('/children/')[1];
  await nav(mum, 'Emergency contacts'); await mum.getByLabel('Name', { exact: true }).fill('Nani'); await mum.getByLabel('Relation', { exact: true }).first().fill('grandmother'); await mum.getByLabel('Phone').fill('+91 98765 43210'); await submit(mum, 'Add contact'); await expect(mum.getByRole('link', { name: '+91 98765 43210' })).toBeVisible();
  await nav(mum, 'Permissions'); await submit(mum, 'Connect a phone'); const c = await code(mum);
  const k = await person(browser, 'kid', 'phone', { geolocation: { latitude: 18.52, longitude: 73.85 }, permissions: ['geolocation'] }); kid = k.page; kidCtx = k.ctx;
  await kid.goto('/pair'); await kid.getByLabel('Code').fill(c); await submit(kid, 'Connect'); await expect(kid.getByRole('button', { name: /SOS/ })).toBeVisible();
  await expect(kid.getByRole('link', { name: 'Call Nani' })).toHaveAttribute('href', 'tel:+919876543210');
});
test('second guardian joins with a code', async ({ browser }) => {
  await nav(mum, 'Family'); await mum.getByLabel('Relation to the child').fill('father'); await submit(mum, 'Make invitation code'); const c = await code(mum);
  dad = (await person(browser, 'dad', 'tablet')).page; await signUp(dad, 'Rohan', c); await submit(dad, 'Accept'); await expect(dad.getByRole('link', { name: 'Aarav' }).first()).toBeVisible();
});
test('SOS: pressed offline, sent by itself, seen, answered, closed', async () => {
  await kidCtx.setOffline(true); await kid.getByRole('button', { name: /SOS/ }).click();
  await expect(kid.getByText('Not sent yet')).toBeVisible(); await expect(kid.getByRole('link', { name: 'Call Nani' })).toBeVisible(); await kid.screenshot({ path: 'e2e/shots/child-sos-offline.png' });
  await kidCtx.setOffline(false); await expect(kid.getByText('Your SOS is in their app')).toBeVisible({ timeout: 20_000 });
  await kid.getByRole('button', { name: 'I am lost' }).click();
  const banner = dad.getByRole('link', { name: /SOS from Aarav/ }); await expect(banner).toBeVisible({ timeout: 15_000 }); await dad.screenshot({ path: 'e2e/shots/parent-banner.png' });
  await banner.click(); await expect(dad.getByRole('heading', { name: 'Aarav says they are lost' })).toBeVisible({ timeout: 15_000 }); incidentUrl = new URL(dad.url()).pathname;
  await submit(dad, 'I’m dealing with it'); await expect(kid.getByText('Rohan is helping you')).toBeVisible({ timeout: 15_000 }); await kid.screenshot({ path: 'e2e/shots/child-sos-answered.png', fullPage: true });
  // Someone is dealing with it, and then it gets worse: the new press must be as loud as the first.
  await submit(kid, 'I need help again'); await expect(kid.getByText('Your SOS is in their app')).toBeVisible({ timeout: 15_000 }); await expect(dad.getByRole('button', { name: 'I’m dealing with it' })).toBeVisible({ timeout: 15_000 }); await submit(dad, 'I’m dealing with it');
  await submit(dad, 'Called child'); await expect(dad.getByText('called the child')).toBeVisible();
  await submit(kid, 'I am OK now'); await dad.getByLabel('How did it end?').selectOption('safe'); await submit(dad, 'Close the emergency'); await expect(dad.getByText('closed the emergency')).toBeVisible();
  await expect(kid.getByText(/One tap puts it in/)).toBeVisible({ timeout: 15_000 });
  await nav(mum, 'Emergency SOS'); await expect(mum.getByRole('listitem').filter({ hasText: 'SOS: Aarav' })).toHaveCount(1);
});
test('a reload with no signal still opens the SOS page', async () => {
  await kid.evaluate(() => navigator.serviceWorker.ready); await kid.reload(); await expect(kid.getByRole('button', { name: /SOS/ })).toBeVisible();
  await kidCtx.setOffline(true); await kid.reload(); await expect(kid.getByRole('button', { name: /SOS/ })).toBeVisible(); await expect(kid.getByRole('link', { name: 'Call Nani' })).toBeVisible();
  // Pressed in a page opened without signal, closed, opened again: still waiting, then sent.
  await kid.getByRole('button', { name: /SOS/ }).click(); await kid.reload(); await expect(kid.getByText('Not sent yet')).toBeVisible();
  await kidCtx.setOffline(false); await expect(kid.getByText('Your SOS is in their app')).toBeVisible({ timeout: 20_000 });
  // Signal goes again: an old answer must not be shown as if help were on its way.
  await kidCtx.setOffline(true); await expect(kid.getByRole('button', { name: /SOS/ })).toBeVisible({ timeout: 25_000 }); await expect(kid.getByText('Before we lost the internet:')).toBeVisible(); await kid.screenshot({ path: 'e2e/shots/child-sos-lost-signal.png' });
  await kidCtx.setOffline(false); await submit(kid, 'I am OK now'); await dad.goto('/'); await dad.getByRole('link', { name: /SOS from Aarav/ }).first().click(); await submit(dad, 'I’m dealing with it'); await dad.getByLabel('How did it end?').selectOption('safe'); await submit(dad, 'Close the emergency'); await expect(kid.getByText(/One tap puts it in/)).toBeVisible({ timeout: 15_000 });
});
test('a server that is failing or refusing never loses an SOS quietly', async () => {
  const b = problems.length;
  await kid.route('**/api/child/sos', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"x","message":"Busy"}' })); await kid.getByRole('button', { name: /SOS/ }).click(); await kid.waitForTimeout(3500); await expect(kid.getByText('Not sent yet')).toBeVisible();
  await kid.unroute('**/api/child/sos'); await kid.route('**/api/child/sos', (r) => r.fulfill({ status: 409, contentType: 'application/json', body: '{"error":"other_child","message":"This phone now belongs to someone else."}' })); await expect(kid.getByText('Your SOS did not send.')).toBeVisible({ timeout: 10_000 }); await expect(kid.getByRole('button', { name: /SOS/ })).toBeVisible();
  await kid.unroute('**/api/child/sos'); await submit(kid, 'I have called'); await expect(kid.getByText('Your SOS did not send.')).toHaveCount(0); problems.splice(b);
});
test('a disconnected phone says so, and can be connected again', async ({ browser }) => {
  await nav(mum, 'Permissions'); await submit(mum, 'Connect a phone'); const c = await code(mum), t = (await person(browser, 'tab')).page; await t.goto('/pair'); await t.getByLabel('Code').fill(c); await submit(t, 'Connect'); await expect(t.getByRole('button', { name: /SOS/ })).toBeVisible();
  await kid.goto('/who'); await expect(kid.getByText('Phones that open your page')).toBeVisible(); await expect(kid.getByText('(this phone)')).toHaveCount(1); await kid.goto('/');
  await mum.reload(); await expect(mum.getByText(/Connected by Asha/)).toHaveCount(2); const b = problems.length; await mum.getByRole('button', { name: 'Disconnect', exact: true }).first().click(); await submit(mum, 'Yes, go ahead'); await expect(mum.getByText(/Connected by Asha/)).toHaveCount(1);
  const both = [kid, t]; await expect.poll(async () => (await Promise.all(both.map((p) => p.getByText('This phone is not connected any more').isVisible()))).filter(Boolean).length, { timeout: 25_000 }).toBe(1);
  if (await kid.getByText('This phone is not connected any more').isVisible()) { await kid.screenshot({ path: 'e2e/shots/child-disconnected.png' }); await expect(kid.getByRole('link', { name: 'Call 112' })).toBeVisible(); await kid.getByRole('link', { name: 'Connect it again' }).click(); await submit(mum, 'Connect a phone'); await kid.getByLabel('Code').fill(await code(mum)); await submit(kid, 'Connect'); await expect(kid.getByRole('button', { name: /SOS/ })).toBeVisible(); }
  problems.splice(b);
});
test('school registers, owner verifies it with two-step sign-in, family links, roles are given', async ({ browser }) => {
  head = (await person(browser, 'head', 'desktop')).page; await signUp(head, 'Head'); await head.getByRole('link', { name: 'Register a school' }).click();
  await head.getByLabel('School name').fill('Test School'); await head.getByLabel('Town or city').fill('Pune'); await submit(head, 'Register'); await expect(head.getByText('Waiting to be verified.')).toBeVisible(); schoolId = head.url().split('/school/')[1];
  owner = (await person(browser, 'owner', 'desktop')).page; await signUp(owner, 'Owner'); await owner.goto('/platform'); await owner.getByLabel('Administrator code').fill('test-admin'); await submit(owner, 'Continue'); await owner.getByRole('main').getByRole('link', { name: 'Settings' }).click();
  await owner.getByLabel('Your password').first().fill(PW); await submit(owner, 'Set up'); const secret = (await owner.locator('.secret').innerText()).replace(/\s/g, ''); await owner.getByLabel('6-digit code from the app').fill(await totpAt(secret, Math.floor(Date.now() / 30000))); await submit(owner, 'Turn on');
  await expect(owner.getByText('Two-step sign-in is on')).toBeVisible(); await owner.goto('/platform'); await owner.getByRole('link', { name: 'Check now' }).click(); await owner.getByLabel('How did you check it?').fill('Called the school office'); await submit(owner, 'Verify'); await expect(owner.getByText('Verified', { exact: true })).toBeVisible();
  await head.reload(); const join = await code(head);
  await nav(mum, 'School'); await mum.getByLabel('School code').fill(join); await mum.getByLabel('Class').fill('5B'); await submit(mum, 'Ask the school'); await expect(mum.getByText('Waiting for the school')).toBeVisible();
  await nav(head, 'Student management'); await submit(head, 'Accept Aarav'); await expect(head.getByRole('link', { name: 'Aarav' })).toBeVisible();
  for (const [role, set] of [['safeguarding', (p: Page) => (lead = p)], ['transport', (p: Page) => (bus = p)]] as const) {
    await head.goto(`/school/${schoolId}/people`); await head.getByLabel('Role', { exact: true }).selectOption(role); await submit(head, 'Make invitation code'); const c = await code(head), p = (await person(browser, role)).page; await signUp(p, role, c); await submit(p, 'Accept'); await expect(p.getByRole('heading', { name: 'Test School' })).toBeVisible(); set(p);
  }
});
test('a report only for school reaches the lead and stays hidden from the family', async () => {
  await kid.getByRole('link', { name: /Tell someone/ }).click(); await expect(kid.getByLabel('Who should hear this?')).toContainText('Only my school', { timeout: 15_000 });
  await kid.getByLabel('Who should hear this?').selectOption('school'); await kid.getByLabel('What happened?').fill('I do not feel safe at home'); await submit(kid, 'Send it'); await expect(kid.getByText('Your school has it')).toBeVisible(); const word = await code(kid); await kid.screenshot({ path: 'e2e/shots/child-report-code.png' });
  await nav(lead, 'Safeguarding cases'); await lead.getByRole('link', { name: /Aarav/ }).click(); await expect(lead.getByText('Keep this inside the safeguarding team.')).toBeVisible(); caseUrl = new URL(lead.url()).pathname;
  await lead.getByLabel('Add a note or reply').fill('Come and see me at lunch'); await lead.getByLabel(/Show this to the person/).check(); await submit(lead, 'Add'); await submit(lead, 'Start working on it'); await expect(lead.getByText('In progress')).toBeVisible();
  await submitLink(kid, 'Done'); let b = problems.length; await kid.goto(caseUrl); await expect(kid.getByText(/do not have access/)).toBeVisible(); problems.splice(b);
  await kid.goto('/tell'); await expect(kid.getByText('What you told us before')).toHaveCount(0); await kid.getByText('I have a code').click(); await kid.getByLabel('Code', { exact: true }).fill(word); await submit(kid, 'Open'); await expect(kid.getByText('Come and see me at lunch')).toBeVisible(); await kid.goto('/');
  for (const where of ['Bullying and abuse reports', 'History']) { await nav(mum, where); await expect(mum.getByText('Loading…')).toHaveCount(0); await expect(mum.getByRole('main')).not.toContainText('at home'); await expect(mum.getByRole('main')).not.toContainText('report made'); }
  const before = problems.length; await mum.goto(caseUrl); await expect(mum.getByText(/do not have access/)).toBeVisible(); await head.goto(caseUrl); await expect(head.getByText(/do not have access/)).toBeVisible(); problems.splice(before); // the refused requests are the point here
});
test('attendance, pickup and bus', async () => {
  await head.goto(`/school/${schoolId}/attendance`); await head.getByRole('button', { name: 'Absent' }).click(); await expect(head.getByRole('button', { name: 'Absent' })).toHaveAttribute('aria-pressed', 'true');
  await mum.goto('/notifications'); await expect(mum.getByText('Aarav was marked absent')).toBeVisible(); await head.getByRole('button', { name: 'Present' }).click();
  await nav(mum, 'Emergency contacts'); await mum.getByLabel('Full name, as on their ID').fill('Nana Rao'); await mum.getByLabel('Relation', { exact: true }).nth(1).fill('grandfather'); await submit(mum, 'Add person'); await submit(mum, 'Make a pickup code for Nana Rao'); const c = await code(mum);
  await nav(head, 'Pickup and drop-off'); await head.getByLabel('Child').selectOption({ index: 1 }); await head.getByLabel('Pickup code').fill(c); await submit(head, 'Check code'); await expect(head.getByText(/Release to Nana Rao/)).toBeVisible();
  let b = problems.length; await head.getByLabel('Pickup code').fill(c); await submit(head, 'Check code'); await expect(head.getByText(/Do not release the child/).first()).toBeVisible(); problems.splice(b);
  await nav(head, 'Transport management'); await head.getByLabel('Registration').fill('MH12AB1234'); await head.locator('form').filter({ hasText: 'Registration' }).getByLabel('Name', { exact: true }).fill('Bus 1'); await submit(head, 'Add vehicle'); await expect(head.getByText('No GPS unit')).toBeVisible();
  const f = head.locator('form').filter({ hasText: 'Stops, one per line' }); await f.getByLabel('Name', { exact: true }).fill('Baner route'); await f.getByLabel('Direction').selectOption('from_school'); await f.getByLabel('Leaves at').fill('15:30'); await f.getByLabel('Vehicle').selectOption({ label: 'Bus 1' }); await f.getByLabel('Stops, one per line').fill('Main gate\nPark'); await submit(head, 'Add route');
  await head.getByText('Add a child to this route').click(); await head.locator('details form').getByLabel('Stop').selectOption('Park'); await submit(head, 'Add'); await expect(head.getByText('Park').first()).toBeVisible();
  await nav(bus, 'Transport management'); await submit(bus, 'Start trip'); await submit(bus, 'Aarav got on'); b = problems.length; await submit(bus, 'Walked the bus, nobody left. Finish'); await expect(bus.getByText(/Not marked as dropped off: Aarav/)).toBeVisible(); problems.splice(b);
  await nav(mum, 'School transport'); await expect(mum.getByText('Got on')).toBeVisible(); await bus.getByLabel('Aarav was handed to').fill('Nani'); await submit(bus, 'Aarav got off'); await submit(bus, 'Walked the bus, nobody left. Finish'); await expect(bus.getByRole('button', { name: 'Start trip' })).toBeVisible();
});
test('a trip with location: agreed by the guardian, shown to the child, mapped for the guardian', async () => {
  await nav(mum, 'Permissions'); await submit(mum, 'I have talked to Aarav, and I agree'); await expect(mum.getByText('You agreed')).toBeVisible();
  await nav(mum, 'Safe zones'); await mum.getByLabel('Latitude').fill('18.52'); await mum.getByLabel('Longitude').fill('73.85'); await mum.getByLabel('Name', { exact: true }).fill('Home'); await submit(mum, 'Save place'); await expect(mum.getByText('150 m around')).toBeVisible();
  await kid.goto('/'); await submit(kid, 'Start a trip'); await kid.getByLabel('Where are you going?').fill('Park'); await submit(kid, 'Start'); await expect(kid.getByText(/Your phone is sharing where you are/)).toBeVisible();
  await nav(mum, 'Live location'); await expect(mum.locator('.leaflet-container')).toBeVisible({ timeout: 25_000 }); await expect(mum.getByText(/Position from/)).toBeVisible(); await mum.screenshot({ path: 'e2e/shots/parent-trip-phone.png', fullPage: true });
  await submit(kid, 'I’m here'); await expect(kid.getByText('Going somewhere?')).toBeVisible(); await expect(kid.getByText(/Your phone is sharing/)).toHaveCount(0);
});
test('wellbeing, links, lessons, care and screen plan', async () => {
  await kid.getByRole('link', { name: /How I feel/ }).click(); await kid.getByLabel('Right now I feel').selectOption('low'); await kid.getByLabel(/Anything you want/).fill('private words'); await submit(kid, 'Save'); await expect(kid.getByText('private words')).toBeVisible();
  await nav(mum, 'Wellbeing'); await expect(mum.getByText('Nothing shared yet.')).toBeVisible();
  await kid.goto('/link'); await kid.getByLabel('Link').fill('https://paypal.com@evil.example/free'); await submit(kid, 'Check it'); await expect(kid.getByText('Do not open it yet.')).toBeVisible();
  await kid.goto('/learn/strange-links'); await submit(kid, 'Close it and tell someone'); await expect(kid.getByText(/^Yes\./)).toBeVisible();
  await nav(mum, 'Digital safety'); await expect(mum.getByText('evil.example').first()).toBeVisible(); await mum.getByLabel(/Minutes a day/).fill('60'); await submit(mum, 'Save plan'); await kid.goto('/who'); await expect(kid.getByText(/About 60 minutes a day/)).toBeVisible();
  await nav(mum, 'About Aarav'); await submit(mum, 'Add a routine'); await mum.getByLabel('Name', { exact: true }).fill('Milk'); await submit(mum, 'Add'); await submit(mum, 'Milk: done now'); await expect(mum.getByText('Fine for now')).toBeVisible();
});
test('daily care says what is next and why, and a place is found by name', async () => {
  await mum.route('**/places?q=*', (r) => r.fulfill({ json: [{ name: 'Shaniwar Wada, Pune', lat: 18.5195, lng: 73.8553 }] })); // stubbed: no test traffic to OpenStreetMap
  await nav(mum, 'Safe zones'); await mum.getByLabel('Find a place by name').fill('Shaniwar Wada'); await submit(mum, 'Find'); await submit(mum, 'Use Shaniwar Wada, Pune'); await expect(mum.getByLabel('Latitude')).toHaveValue('18.5195'); await expect(mum.getByText('Showing Shaniwar Wada, Pune.')).toBeVisible();
  await nav(mum, 'About Aarav'); await expect(mum.getByText('1 in the last 24 hours')).toBeVisible();
});
test('phone alerts: turned on, tested and turned off', async () => {
  // A test browser has no push service, so the browser's own part is stood in for. The server's part runs for real and refuses an unknown service.
  await mum.addInitScript(() => { let sub: any = null; Object.assign(PushManager.prototype, { getSubscription: async () => sub, subscribe: async (o: any) => { if (!o.userVisibleOnly || o.applicationServerKey.length !== 87) throw new Error('bad key'); return (sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/test', unsubscribe: async () => { sub = null; } }); } }); Notification.requestPermission = async () => 'granted'; });
  await mum.goto('/settings'); await submit(mum, 'Turn on alerts'); await expect(mum.getByRole('button', { name: 'Send a test alert' })).toBeVisible(); await submit(mum, 'Turn off alerts'); await expect(mum.getByRole('button', { name: 'Turn on alerts' })).toBeVisible();
});
test('room listener: real microphone and camera path, only on its own page', async ({ browser }) => {
  const { page: p, ctx } = await person(browser, 'spare'); await ctx.grantPermissions(['microphone', 'camera']); await p.goto('/sign-in'); await p.getByLabel('Email').fill('asha@example.test'); await p.getByLabel('Password').fill(PW); await submit(p, 'Sign in'); await expect(p.getByRole('link', { name: 'Aarav' }).first()).toBeVisible({ timeout: 20_000 });
  const mic = () => p.evaluate(() => navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => { s.getTracks().forEach((t) => t.stop()); return 'open'; }, (e) => e.name)); let b = problems.length; expect(await mic()).toBe('NotAllowedError'); problems.splice(b);
  await p.goto(`/room/${childId}`); expect(await mic()).toBe('open'); expect((await p.request.get(`/room/${childId}`)).headers()['content-security-policy']).toContain("default-src 'self'");
  // The browser's own test microphone only beeps, so a steady tone is played into the page instead.
  await p.evaluate(() => { const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async (o) => { const s = await real(o), a = new AudioContext(), tone = a.createOscillator(), out = a.createMediaStreamDestination(); tone.connect(out); tone.start(); return new MediaStream([...out.stream.getAudioTracks(), ...s.getVideoTracks()]); }; });
  await p.getByLabel('Which room?').fill('Nursery'); await p.getByLabel(/Also tell me about movement/).check(); await submit(p, 'Start'); await expect(p.getByText('The microphone and the camera are on.')).toBeVisible(); await expect(p.getByText(/Your family was told/)).toBeVisible({ timeout: 15_000 }); await p.screenshot({ path: 'e2e/shots/room-phone.png', fullPage: true });
  await mum.goto('/notifications'); await expect(mum.getByText('Loud sound: Nursery').first()).toBeVisible(); await submit(p, 'Stop'); await expect(p.getByRole('button', { name: 'Start' })).toBeVisible(); await p.goto('/settings'); await p.getByRole('button', { name: 'Sign out', exact: true }).last().click(); await expect(p).toHaveURL(/sign-in/); await ctx.close();
});
test('the administrator writes guidance, switches a module off and on, and people see it', async () => {
  const tab = (l: string) => owner.getByRole('navigation', { name: 'Admin panel' }).getByRole('link', { name: l }).click();
  await tab('What users see'); await owner.getByLabel('Who sees it').selectOption('children'); await owner.getByLabel('Title').fill('Rainy day tips'); await owner.getByLabel('Text').fill('Stay away from open drains.'); await owner.getByLabel('Show it to people now').check(); await submit(owner, 'Save notice'); await expect(owner.getByText('Showing')).toBeVisible(); await owner.screenshot({ path: 'e2e/shots/admin-content.png', fullPage: true });
  await tab('Modules'); await owner.getByText('Switch off').first().click(); await owner.getByLabel('Reason, for the record').first().fill('Under review'); await submit(owner, 'Switch off wellbeing check-ins'); await expect(owner.getByText('Off: Under review')).toBeVisible();
  await kid.goto('/'); await expect(kid.getByText('Rainy day tips')).toBeVisible(); await expect(kid.getByRole('link', { name: /How I feel/ })).toHaveCount(0); await expect(kid.getByRole('button', { name: /SOS/ })).toBeVisible();
  await submit(owner, 'Switch on Wellbeing check-ins'); await kid.reload(); await expect(kid.getByRole('link', { name: /How I feel/ })).toBeVisible();
});
test('another signed-up adult reaches none of it', async ({ browser }) => {
  const o = await person(browser, 'other', 'desktop'); other = o.page; await signUp(other, 'Stranger'); const b = problems.length;
  for (const u of [`/children/${childId}`, `/children/${childId}/history`, `/school/${schoolId}/students`, incidentUrl, caseUrl]) { await other.goto(u); await expect(other.getByText(/could not find|do not have access/).first()).toBeVisible(); await expect(other.locator('body')).not.toContainText('Aarav'); }
  problems.splice(b);
});
test('sign out and back in, wrong password is refused', async () => {
  await nav(mum, 'Settings'); await submit(mum, 'Sign out'); await expect(mum).toHaveURL(/sign-in/); await mum.getByLabel('Email').fill('asha@example.test'); await mum.getByLabel('Password').fill('not this one'); const b = problems.length; await submit(mum, 'Sign in'); await expect(mum.getByRole('alert')).toContainText('do not match'); problems.splice(b);
  await mum.getByLabel('Password').fill(PW); await submit(mum, 'Sign in'); await expect(mum.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible({ timeout: 15_000 });
});

test('every screen at three sizes: no accessibility faults, no sideways scroll, no console errors', async ({ browser }) => {
  test.setTimeout(600_000);
  const c = `/children/${childId}`, s = `/school/${schoolId}`, anon = (await person(browser, 'anon')).page, bad: string[] = [];
  const sets: [string, Page, string[]][] = [
    ['public', anon, ['/', '/privacy', '/sign-in', '/sign-up', '/recover', '/pair']],
    ['parent', mum, ['/', '/children', '/family', '/emergencies', '/notifications', '/settings', '/join', '/register-school', incidentUrl, `/room/${childId}`, c, ...['journeys', 'school', 'transport', 'zones', 'alerts', 'reports', 'digital', 'wellbeing', 'contacts', 'permissions', 'history'].map((x) => `${c}/${x}`)]],
    ['child', kid, ['/', '/tell', '/feel', '/learn', '/learn/body-rules', '/link', '/who']],
    ['school', head, [s, ...['students', `students/${childId}`, 'messages', 'attendance', 'pickup', 'transport', 'crew', 'emergency', 'reports', 'people', 'audit'].map((x) => `${s}/${x}`)]],
    ['lead', lead, [`${s}/cases`, caseUrl]], ['owner', owner, ['', '/schools', '/content', '/modules', '/log'].map((x) => '/platform' + x)],
  ];
  let n = 0;
  for (const [who, owner, urls] of sets) await Promise.all(Object.entries(SIZES).map(async ([size, [width, height]]) => {
    const p = await owner.context().newPage(); await p.setViewportSize({ width, height });
    p.on('console', (m) => { if (m.type() === 'error') problems.push(`${who} ${size} ${p.url()}: ${m.text()}`); }); p.on('pageerror', (e) => problems.push(`${who} ${size} ${p.url()}: ${e.message}`));
    for (const u of urls) {
      await p.goto(u); await p.locator('h1').first().waitFor(); await expect(p.getByText('Loading…')).toHaveCount(0); n++;
      const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (wide > 0) bad.push(`${size} ${u}: ${wide}px too wide`);
      const small = await p.evaluate(() => [...document.querySelectorAll('button, select, input:not([type=checkbox]):not([type=range]), .btn, nav a')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 43.5 && !e.closest('.leaflet-container'); }).map((e) => e.textContent?.trim() || e.id)); if (small.length) bad.push(`${size} ${u}: small targets ${small.join(', ')}`);
      const axe = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).exclude('.leaflet-container').analyze(); for (const v of axe.violations) bad.push(`${size} ${u}: ${v.id} ${v.nodes.map((x) => x.target).slice(0, 3).join(' ')}`);
      await p.screenshot({ path: `e2e/shots/${who}-${size}-${u.replace(childId, 'kid').replace(schoolId, 'sch').replace(/[0-9a-f-]{36}/g, 'id').replace(/\W+/g, '_') || 'home'}.png`, fullPage: true });
    }
    await p.close();
  }));
  console.log(`${n} screens checked`);
  // Two faults are caused on purpose above, and the browser logs them late: the child's phone is taken offline, and a used pickup code is refused.
  const caused = (l: string) => /^kid \S+: .*ERR_INTERNET_DISCONNECTED/.test(l) || /^head \S+\/pickup: .*status of 400/.test(l);
  expect(bad).toEqual([]); expect(problems.filter((l) => !caused(l))).toEqual([]); expect(problems.filter((l) => /\/pickup:/.test(l)).length).toBeLessThanOrEqual(1);
});
