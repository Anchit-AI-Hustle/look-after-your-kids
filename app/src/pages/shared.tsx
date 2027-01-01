import { lazy, Suspense, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Act, ago, api, Card, Empty, Form, Load, Notice, Page, stretch, Tag, useLoad, useMe, when, words, type ApiError } from '../lib';
import { RecoveryCodes } from './public';
import type { MapProps } from './map';

const LazyMap = lazy(() => import('./map'));
export const Map = (p: MapProps) => <Suspense fallback={<div className="map" />}><LazyMap {...p} /></Suspense>;
export const Off = ({ what, children }: { what: string; children?: React.ReactNode }) => <Notice tone="amber"><b>{what} is switched off.</b> It is built, and stays off until the owner of this service approves it. {children}</Notice>;

const TITLE: Record<string, string> = { sos: 'SOS', missing: 'Missing child', transport: 'Bus emergency' };
const FROM: Record<string, string> = { child: 'Pressed by the child', guardian: 'Raised by a guardian', school: 'Raised by the school' };
const WHAT: Record<string, string> = { help: 'needs help', lost: 'says they are lost', hurt: 'says they are hurt', unsafe: 'feels unsafe', followed: 'says someone is following them', missing: 'is missing', transport: 'was on the bus' };
export const incidentTag = (s: string) => <Tag tone={s === 'open' ? 'red' : s === 'acknowledged' ? 'amber' : 'green'}>{s === 'open' ? 'Nobody has answered' : s === 'acknowledged' ? 'Being dealt with' : 'Closed'}</Tag>;
export function IncidentRow({ i }: { i: any }) {
  return <li><div><Link to={`/incidents/${i.id}`}><b>{TITLE[i.kind]}: {i.child_name}</b></Link><br /><span>{FROM[i.origin]}, {when(i.opened_at)}{i.outcome ? `. ${words(i.outcome)}` : ''}</span></div>{incidentTag(i.status)}</li>;
}
const SAY: Record<string, string> = { opened: 'raised the emergency', notified: '', acknowledged: 'said “I’m dealing with it”', resolved: 'closed the emergency', escalated: '', pressed_again: 'pressed SOS again', said: 'told us more:', says_ok: 'says they are OK', called_child: 'called the child', called_contacts: 'called the emergency contacts', checked_school: 'checked with school', checked_last_place: 'checked the last known place', called_112: 'called 112', police_told: 'told the police', note: 'wrote:', reopened: '', asked_again: '', joined: 'is also looking' };

export function Incident() {
  const { id } = useParams(), r = useLoad(`/incidents/${id}`, 10000);
  const step = async (s: string, note = '') => { await api('POST', `/incidents/${id}/step`, { step: s, note }); await r.reload(); };
  return <Load of={r}>{(d) => <Page title={`${d.childName} ${WHAT[d.type] ?? 'needs help'}`} lead={<>{FROM[d.origin]}, {ago(d.pressedAt ?? d.openedAt)}{d.pressedAt ? `, but it only reached us ${ago(d.openedAt)} because their phone had no connection` : ''}. {incidentTag(d.status)}</>}>
    {d.status === 'open' && <Card tone="red" title="Call them now"><p>Press this once someone is on it, so everyone else knows. Until then we keep reminding people inside the app.</p>
      <Act className="btn primary big" run={async () => { await api('POST', `/incidents/${id}/ack`); await r.reload(); }}>I’m dealing with it</Act></Card>}
    {d.status === 'acknowledged' && <Notice>{d.ackName} has been dealing with this since {when(d.ackAt)}.</Notice>}
    {d.note && <Card title="What they said"><p className="pre">{d.note}</p></Card>}
    {d.status !== 'resolved' && <Card title="Who to call" note="Nobody outside this app is contacted automatically. Please make these calls yourself.">
      <div className="calls">{d.contacts.map((c: any) => <a key={c.id} className="btn" href={`tel:${c.phone.replace(/[^+\d]/g, '')}`}>{c.name} ({c.relation})</a>)}<a className="btn danger" href="tel:112">112, emergency</a><a className="btn" href="tel:1098">1098, Childline</a></div>
      {!d.contacts.length && <p className="note">There are no emergency contacts for {d.childName} yet.</p>}</Card>}
    {d.kind === 'missing' && d.status !== 'resolved' && <Notice tone="amber"><b>Do not wait 24 hours.</b> If you cannot find {d.childName} quickly, call 112. Have a recent photo and what they were wearing ready.</Notice>}
    {d.place && <Card title="Last position"><Map point={d.place} label={`Map of the last position of ${d.childName}`} />{d.accuracy != null && <p className="note">Accurate to about {Math.round(d.accuracy)} m. They could be anywhere within that distance.</p>}<p><a href={`https://www.openstreetmap.org/?mlat=${d.place[0]}&mlon=${d.place[1]}#map=17/${d.place[0]}/${d.place[1]}`} target="_blank" rel="noreferrer">Open in a full map</a></p></Card>}
    {d.status !== 'resolved' && <Card title="Record what you did" note="This keeps everyone from repeating the same call, and helps if the police need it."><div className="chips">{['called_child', 'called_contacts', 'checked_school', 'checked_last_place', 'called_112', 'police_told'].map((s) => <Act key={s} className="btn small" run={() => step(s)}>{words(s).replace('Police told', 'Told the police')}</Act>)}</div>
      <Form submit="Add note" fields={[{ name: 'note', label: 'Note' }]} onSubmit={(v) => step('note', v.note)} /></Card>}
    <Card title="Timeline"><ol className="timeline">{d.events.map((e: any) => <li key={e.id}><time>{when(e.at)}</time> {SAY[e.action] !== '' && <><b>{e.who}</b> {SAY[e.action] ?? words(e.action)}</>} {e.action === 'said' ? WHAT[e.note]?.replace('says they are', 'I am').replace('says ', '').replace('feels', 'I feel') : e.action === 'resolved' ? '(' + words(e.note ?? '') + ')' : e.note}{e.more && <p className="pre">{e.more}</p>}</li>)}</ol></Card>
    {d.status === 'acknowledged' && <Card title="Close it"><Form submit="Close the emergency" fields={[{ name: 'outcome', label: 'How did it end?', type: 'select', options: [['safe', `${d.childName} is safe`], ['false_alarm', 'It was pressed by mistake'], ['with_services', 'Police or medical services have taken over']] }, { name: 'note', label: 'Note', optional: true }]} onSubmit={async (v) => { await api('POST', `/incidents/${id}/resolve`, v); await r.reload(); }} /></Card>}
  </Page>}</Load>;
}

export function Notifications({ onRead }: { onRead: () => void }) {
  const r = useLoad<any[]>('/notifications', 30000);
  return <Page title="Notifications" action={<Act run={async () => { await api('POST', '/notifications/read'); await r.reload(); onRead(); }}>Mark all as read</Act>}><Card><Load of={r}>{(l) => l.length ? <ul className="list">{l.map((n) => <li key={n.id} className={n.read_at ? '' : 'unread'}><div><Link to={n.link}><b>{n.title}</b></Link><p>{n.body}</p></div><time>{when(n.created_at)}</time></li>)}</ul> : <Empty>Nothing yet. SOS alerts, trips and school updates will show here.</Empty>}</Load></Card></Page>;
}

export function AlertList({ of, review }: { of: { data?: any[]; error?: ApiError; reload: () => Promise<void> }; review: (id: string, status: string) => Promise<unknown> }) {
  return <Load of={of}>{(l) => l.length ? <ul className="alerts">{l.map((a) => <li key={a.id} className={'alert ' + a.severity}>
    <div className="row between"><b>{a.title}</b><time>{when(a.created_at)}</time></div><p>{a.detail}</p>
    <p className="note">{a.origin === 'model' ? <Tag tone="amber">Raised by software, not by a person</Tag> : <Tag>Raised by a written rule: {words(a.rule).toLowerCase()}</Tag>} {a.origin === 'model' && a.evidence.confidence != null && <>Model score {Math.round(a.evidence.confidence * 100)} of 100. This is not a probability that it happened.</>}</p>
    {a.ours === 0 ? <p className="note">The family has this too, and decides whether it was a problem.</p> : a.status === 'new' ? <div className="row"><Act className="btn small" run={async () => { await review(a.id, 'confirmed'); await of.reload(); }}>This was real</Act><Act className="btn small quiet" run={async () => { await review(a.id, 'dismissed'); await of.reload(); }}>Not a problem</Act></div> : <p className="note">Marked as {a.status === 'confirmed' ? 'real' : 'not a problem'}.</p>}
  </li>)}</ul> : <Empty>No alerts.</Empty>}</Load>;
}

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const dropPush = async () => { try { await (await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription())?.unsubscribe(); } catch { /* the server has forgotten it already */ } };
function PhoneAlerts() {
  const r = useLoad<{ on: boolean; key: string }>('/account/push');
  const turnOn = async () => {
    if (await Notification.requestPermission() !== 'granted') throw new Error('Your browser is blocking alerts for this site. Allow notifications in its settings, then try again.');
    const reg = await navigator.serviceWorker.ready, old = await reg.pushManager.getSubscription(); if (old) await old.unsubscribe();
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: r.data!.key });
    await api('POST', '/account/push', { endpoint: sub.endpoint }); await r.reload();
  };
  return <Card title="Alerts when the app is closed" action={r.data && <Tag tone={r.data.on ? 'green' : 'amber'}>{r.data.on ? 'On' : 'Off'}</Tag>} note="This device rings for an SOS and other urgent news. The alert never shows a name or a reason, because others may see your screen. It can arrive late or not at all without a signal, so agree a phone number with your child too.">
    {!supported() ? <p>On an iPhone or iPad, first open the Share menu and choose “Add to Home Screen”. Then open the app from there and come back to this page. Other browsers: this one cannot do it.</p>
      : r.data && <div className="row">{r.data.on ? <><Act done="Sent. It should arrive in a few seconds" run={() => api('POST', '/account/push/test', {})}>Send a test alert</Act><Act className="btn quiet" run={async () => { await api('DELETE', '/account/push'); await dropPush(); await r.reload(); }}>Turn off alerts</Act></> : <Act className="btn primary" run={turnOn}>Turn on alerts</Act>}</div>}
  </Card>;
}

export function Settings() {
  const { me, refresh } = useMe(), acc = useLoad('/account'), [mfa, setMfa] = useState<{ secret: string; uri: string } | null>(null), [codes, setCodes] = useState<string[] | null>(null);
  const key = async (pw: string) => stretch(acc.data.email, pw);
  if (codes) return <RecoveryCodes codes={codes} onDone={() => { setCodes(null); void acc.reload(); }} />;
  return <Page title="Settings"><Load of={acc}>{(d) => <>
    <Card title="Two-step sign-in" action={<Tag tone={d.mfa ? 'green' : 'amber'}>{d.mfa ? 'On' : 'Off'}</Tag>} note="Asks for a 6-digit code from an app on your phone, so a stolen password is not enough. Strongly recommended, because this account opens a child’s record.">
      {d.mfa ? <Form submit="Turn off" fields={[{ name: 'pw', label: 'Your password', type: 'password', auto: 'current-password' }]} onSubmit={async (v) => { await api('POST', '/account/mfa/off', { key: await key(v.pw) }); await acc.reload(); await refresh(); }} />
        : mfa ? <><p>In your authenticator app, add an account and choose “enter a setup key”. Type this key:</p><output className="secret">{mfa.secret.match(/.{1,4}/g)!.join(' ')}</output><p><a href={mfa.uri}>Or open it in an app on this phone</a></p><Form submit="Turn on" fields={[{ name: 'otp', label: '6-digit code from the app', auto: 'one-time-code' }]} done="Two-step sign-in is on" onSubmit={async (v) => { await api('POST', '/account/mfa/confirm', v); setMfa(null); await acc.reload(); await refresh(); }} /></>
        : <Form submit="Set up" fields={[{ name: 'pw', label: 'Your password', type: 'password', auto: 'current-password' }]} onSubmit={async (v) => setMfa(await api('POST', '/account/mfa/start', { key: await key(v.pw) }))} />}</Card>
    {me.features.outsideAlerts && <PhoneAlerts />}
    <Card title="Recovery codes" note={`${d.recoveryLeft} of 8 left. Making new ones cancels the old ones.`}><Form submit="Make new codes" fields={[{ name: 'pw', label: 'Your password', type: 'password', auto: 'current-password' }]} onSubmit={async (v) => setCodes((await api('POST', '/account/recovery', { key: await key(v.pw) })).recovery)} /></Card>
    <Card title="Change your password" note="Every other device is signed out."><Form submit="Change password" done="Your password is changed" fields={[{ name: 'pw', label: 'Your password now', type: 'password', auto: 'current-password' }, { name: 'next', label: 'New password', type: 'password', auto: 'new-password', hint: 'At least 10 characters.' }]} onSubmit={async (v) => { await api('POST', '/account/password', { key: await key(v.pw), newKey: await key(v.next) }); await acc.reload(); }} /></Card>
    <Card title="Where you are signed in"><ul className="list">{d.sessions.map((s: any) => <li key={s.id}><div><b>{s.label}</b><br /><span>Last used {ago(s.seen_at)}</span></div>{s.current ? <Tag tone="blue">This device</Tag> : <Act className="btn small" run={async () => { await api('DELETE', `/account/sessions/${s.id}`); await acc.reload(); }}>Sign out</Act>}</li>)}</ul></Card>
    <Card title="Account"><p>Signed in as {me.actor?.name}, {d.email}.</p><div className="row"><Act run={async () => { await api('POST', '/auth/logout'); await dropPush(); await refresh(); }}>Sign out</Act><Link className="btn quiet" to="/register-school">Register a school</Link><Link className="btn quiet" to="/platform">Admin panel</Link></div>
      <details><summary>Delete my account</summary><div className="stack"><p>This cannot be undone. If you set up a family that still has children in it, hand it over or erase their records first.</p><Form submit="Delete my account" fields={[{ name: 'pw', label: 'Your password', type: 'password', auto: 'current-password' }]} onSubmit={async (v) => { await api('POST', '/account/delete', { key: await key(v.pw) }); await refresh(); }} /></div></details></Card>
  </>}</Load></Page>;
}
