import { useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import family from '../family.webp';
import { Act, api, ApiError, Card, Form, Load, Page, say, stretch, useLoad, useMe, words } from '../lib';

export const Brand = () => <Link to="/" className="brand"><img src="/icon.svg" alt="" width="34" height="34" />Look After Your Kids</Link>;
export const Shell = ({ children }: { children: ReactNode }) => <div className="public"><header className="top"><Brand /></header><main id="main">{children}</main>
  <footer className="foot"><p>In danger now? Call <a href="tel:112">112</a>. Childline for children in India: <a href="tel:1098">1098</a>.</p><p><Link to="/privacy">Privacy and safety</Link> · <Link to="/sign-in">Sign in</Link></p></footer></div>;

export function Landing() {
  return <Shell>
    <section className="hero"><div>
      <h1>Know they got there. Hear them when they need you.</h1>
      <p className="lead">A private place for a family and a school to look after a child together: a help button, trips with an arrival time, safe school pickup, and a quiet way to say something is wrong.</p>
      <div className="row"><Link className="btn primary" to="/sign-up">Create a family account</Link><Link className="btn" to="/sign-in">Sign in</Link><Link className="btn" to="/pair">This is my child’s phone</Link></div>
    </div><img src={family} alt="" width="1200" height="675" className="photo" /></section>
    <div className="crossing" aria-hidden="true" />
    <section className="promises">
      <div><h2>One tap for help</h2><p>Your child presses one button. Every guardian is told in the app, and reminded until someone says “I’m dealing with it”.</p></div>
      <div><h2>Only the right people</h2><p>A school sees only the children you linked to it. Other families see nothing. You can see who opened what.</p></div>
      <div><h2>Never in secret</h2><p>No hidden tracking, no reading messages, no camera or microphone on their phone. Your child can always see who sees what.</p></div>
    </section>
    <Card title="For schools" action={<Link className="btn" to="/sign-up">Register a school</Link>}><p>Roll call, bus trips, pickup checks and safeguarding cases. A school is checked by a person before it can reach any child’s record.</p></Card>
  </Shell>;
}

export function Privacy() {
  return <Shell><Page title="Privacy and safety" lead="What this service does with a family’s information, in plain words."><div className="prose">
    <h2>What we keep</h2><p>Names, a birth year, the contacts and pickup people you add, and a record of trips, emergencies, attendance and reports. Medical notes, phone numbers, reports, messages and check-in notes are encrypted before they are stored.</p>
    <h2>Who can see it</h2><p>Guardians in the same family. Caregivers you invite, for one child, until you stop it. Staff of a school you linked, limited by their job. The person who runs the service can verify schools but has no screen that opens a child’s record. They do hold the keys the service runs on, so choose a service run by someone you trust.</p>
    <h2>Reports a child makes to school</h2><p>A child may choose to tell only their school. If they do, guardians are not shown it here, because sometimes the worry is about home. The same applies to downloads and history.</p>
    <h2>Location</h2><p>Off unless the owner of this service turns it on and a guardian agrees for that child. Even then it is only used during a trip or an SOS, the child’s screen says so the whole time, and positions are erased after 7 days.</p>
    <h2>Room listener</h2><p>A grown-up can leave a spare phone near a small child. It works only on a page they open and start themselves, and a sign stays on that screen. The sound and picture are measured on that phone and thrown away. Only “a loud sound” or “a movement” is sent. The owner of this service must switch it on first.</p>
    <h2>Phone alerts</h2><p>If you turn them on, Google, Apple, Mozilla or Microsoft carries an empty message to your phone. It never holds a name or a reason.</p>
    <h2>What we never do</h2><p>Hidden tracking, reading private messages, switching on a camera or microphone without you, guessing feelings from a face, or labelling a child.</p>
    <h2>Your choices</h2><p>You can download your child’s record, withdraw any permission, or erase the record from the Permissions page. A report made only to a school stays with that school.</p>
    <h2>Emergencies</h2><p>This service tells people inside the app, and on their phones if they turn alerts on and the owner allows it. It does not call the police or send text messages. If anyone is in danger, call 112. Children in India can call Childline on 1098.</p>
  </div></Page></Shell>;
}

export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return <Card title="Save your recovery codes" note="If you forget your password, one of these is the only way back in. We cannot email you a reset. Each works once.">
    <ul className="codes">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
    <div className="row"><button className="btn" onClick={() => navigator.clipboard.writeText(codes.join('\n')).then(() => say('Copied'), () => say('Could not copy. Please write them down.', true))}>Copy all</button><button className="btn primary" onClick={onDone}>I have saved them</button></div>
  </Card>;
}

/** Where a signed-in person goes from a signed-out page. Kept in one place so the switch to signed-in cannot race a redirect. */
export function AfterAuth() {
  const [q] = useSearchParams(), { pathname } = useLocation(), code = q.get('code');
  return <Navigate replace to={code ? `/join?code=${encodeURIComponent(code)}` : pathname === '/recover' ? '/settings' : safeNext(q.get('next'))} />;
}
const safeNext = (n: string | null) => (n && /^\/(?![/\\])/.test(n) ? n : '/');
export function SignIn() {
  const { refresh } = useMe(), [held, hold] = useState<{ email: string; key: string } | null>(null);
  return <Shell><div className="narrow"><Page title="Sign in">
    {held ? <Form key="otp" fields={[{ name: 'otp', label: '6-digit code', hint: 'From your authenticator app.', auto: 'one-time-code' }]} submit="Continue" reset={false} onSubmit={async (v) => { await api('POST', '/auth/login', { ...held, otp: v.otp }); await refresh(); }} />
      : <Form key="pw" fields={[{ name: 'email', label: 'Email', type: 'email', auto: 'username' }, { name: 'password', label: 'Password', type: 'password', auto: 'current-password' }]} submit="Sign in" reset={false} onSubmit={async (v) => {
        const key = await stretch(v.email, v.password), r = await api('POST', '/auth/login', { email: v.email, key });
        if (r.needOtp) hold({ email: v.email, key }); else await refresh();
      }} />}
    <p className="after"><Link to="/recover">I forgot my password</Link><Link to="/sign-up">Create an account</Link><Link to="/pair">Connect a child’s phone</Link></p>
  </Page></div></Shell>;
}
export function SignUp() {
  const { refresh } = useMe(), nav = useNavigate(), [q] = useSearchParams(), [r, setR] = useState<{ recovery: string[]; invited: boolean; code: string } | null>(null);
  if (r) return <Shell><div className="narrow"><RecoveryCodes codes={r.recovery} onDone={async () => { nav(r.invited ? `/sign-up?code=${encodeURIComponent(r.code)}` : '/sign-up', { replace: true }); await refresh(); }} /></div></Shell>;
  return <Shell><div className="narrow"><Page title="Create an account" lead="For parents, guardians, caregivers and school staff. Children do not need one: you connect their phone with a code.">
    <Form submit="Create account" reset={false} fields={[
      { name: 'name', label: 'Your name', auto: 'name', hint: 'As your family or school knows you.' }, { name: 'email', label: 'Email', type: 'email', auto: 'username' },
      { name: 'password', label: 'Password', type: 'password', auto: 'new-password', hint: 'At least 10 characters. Three unrelated words work well.' },
      { name: 'code', label: 'Access or invitation code', value: q.get('code') ?? '', hint: 'From the person who runs this service, or from the family or school that invited you.' }, { name: 'adult', label: 'I am 18 or older', type: 'check' }]}
      onSubmit={async (v) => { const { password, ...rest } = v, out = await api('POST', '/auth/signup', { ...rest, key: await stretch(v.email, password) }); setR({ ...out, code: v.code }); }} />
    <p className="after"><Link to="/sign-in">I already have an account</Link></p>
  </Page></div></Shell>;
}
export function Recover() {
  const { refresh } = useMe();
  return <Shell><div className="narrow"><Page title="Set a new password" lead="Use one of the recovery codes you saved when you signed up. This signs out every device and turns off two-step sign-in.">
    <Form submit="Set new password" reset={false} fields={[{ name: 'email', label: 'Email', type: 'email', auto: 'username' }, { name: 'code', label: 'Recovery code' }, { name: 'password', label: 'New password', type: 'password', auto: 'new-password', hint: 'At least 10 characters.' }]}
      onSubmit={async (v) => { await api('POST', '/auth/recover', { email: v.email, code: v.code, key: await stretch(v.email, v.password) }); await refresh(); }} />
    <p className="after"><Link to="/sign-in">Back to sign in</Link></p>
  </Page></div></Shell>;
}
export function Pair() {
  const { refresh } = useMe(), nav = useNavigate();
  return <Shell><div className="narrow"><Page title="Connect your phone" lead="Ask your grown-up for the code. They find it under your name, in Permissions.">
    <Form submit="Connect" reset={false} fields={[{ name: 'code', label: 'Code' }]} onSubmit={async (v) => { await api('POST', '/pair', v); await refresh(); nav('/'); }} />
    <p className="note">After this, the phone shows only your own page. The grown-ups who can see your SOS and trips are always listed there.</p>
  </Page></div></Shell>;
}
export function Join() {
  const { refresh } = useMe(), nav = useNavigate(), [q, setQ] = useSearchParams(), code = q.get('code') ?? '';
  const inv = useLoad(code ? `/invites/${encodeURIComponent(code)}` : null);
  const text = (d: any) => d.kind === 'staff' ? `${d.from} invited you to ${d.to} as ${words(d.role).toLowerCase()} staff.` : d.kind === 'guardian' ? `${d.from} invited you to join “${d.to}” as ${d.relation}. You will see everything they see about the children in it.` : `${d.from} invited you to help look after ${d.to} as ${d.relation}. You will see emergencies, contacts, medical notes and trips, but not reports or settings.`;
  return <Page title="Accept an invitation">{!code ? <Card><Form submit="Look it up" fields={[{ name: 'code', label: 'Invitation code' }]} onSubmit={async (v) => { setQ({ code: v.code }); }} /></Card>
    : <Load of={inv}>{(d) => <Card title={d.to}><p>{text(d)}</p><div className="row"><Act className="btn primary" run={async () => { const r = await api('POST', '/invites/accept', { code }); await refresh(); nav(r.schoolId ? `/school/${r.schoolId}` : r.childId ? `/children/${r.childId}` : '/'); }}>Accept</Act><Link className="btn quiet" to="/">Not now</Link></div></Card>}</Load>}
    {inv.error instanceof ApiError && inv.error.code === 'bad_code' && <button className="btn" onClick={() => setQ({})}>Type a different code</button>}
  </Page>;
}
