import { useEffect, useRef, useState } from 'react';
import { Link, Route, Routes, useNavigate, useParams } from 'react-router';
import { api, ApiError, Act, Form, Load, Notice, Notices, reportCodes, say, useLoad, useMe, when, words } from '../lib';
import { lessons } from '../lessons';
import { ReportPage } from './report';

interface Press { ref: string; childId: string | null; type: string; said?: string; pressedAt: number; failed?: string }
const read = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? '') as T; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: the queue still works until the page closes */ } };
const position = () => new Promise<{ at: [number, number]; accuracy: number } | null>((ok) => { if (!navigator.geolocation) return ok(null); navigator.geolocation.getCurrentPosition((p) => ok({ at: [p.coords.latitude, p.coords.longitude], accuracy: p.coords.accuracy }), () => ok(null), { enableHighAccuracy: true, timeout: 6000, maximumAge: 30000 }); });

/** Presses wait here until the server has them, across lost signal and closed pages. Each has its own number, so a retry never opens a second emergency. */
function useSos(childId: string | null, shareLocation: boolean, onSent: () => void) {
  const [queue, setQueue] = useState<Press[]>(() => read('sos-queue', [])), q = useRef(queue), busy = useRef(false);
  const save = (n: Press[]) => { q.current = n; write('sos-queue', n); setQueue(n); };
  const flush = async () => {
    if (busy.current || !q.current.length) return;
    busy.current = true;
    try {
      for (let p; (p = q.current.find((x) => !x.failed)); ) {
        const { ref, type, pressedAt, said } = p, mine = (x: Press) => x.ref === ref;
        try { await api('POST', '/child/sos', { ref, type, pressedAt, ...(p.childId ? { childId: p.childId } : {}) }); save(q.current.filter((x) => !mine(x))); if (said) say('Added: ' + said); onSent(); }
        catch (e) {
          // No signal, a busy server or a disconnected phone: keep it and try again. Anything else will never go through, so say so instead of dropping it.
          if (!(e instanceof ApiError) || e.status < 400 || e.status >= 500 || e.status === 429 || e.status === 401) return;
          const why = e.message; save(q.current.map((x) => (mine(x) ? { ...x, failed: why } : x)));
        }
      }
    } finally { busy.current = false; }
  };
  useEffect(() => { void flush(); const t = setInterval(flush, 3000); window.addEventListener('online', flush); return () => { clearInterval(t); window.removeEventListener('online', flush); }; }, []);
  const press = (type: string, said?: string) => {
    save([...q.current, { ref: crypto.randomUUID(), childId, type, said, pressedAt: Date.now() }]); void flush(); // send first, look for a position after
    if (shareLocation) void position().then((p) => p && api('POST', '/child/location', p).catch(() => {}));
  };
  return { waiting: queue.some((p) => !p.failed), failed: queue.find((p) => p.failed), clearFailed: () => save(q.current.filter((p) => !p.failed)), press };
}

function useTripLocation(on: boolean) {
  useEffect(() => {
    if (!on || !navigator.geolocation) return;
    let last = 0;
    const id = navigator.geolocation.watchPosition((p) => { if (Date.now() - last < 15000) return; last = Date.now(); void api('POST', '/child/location', { at: [p.coords.latitude, p.coords.longitude], accuracy: p.coords.accuracy }).catch(() => { last = 0; }); }, () => {}, { enableHighAccuracy: true, maximumAge: 10000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [on]);
}

export default function ChildApp() {
  const live = useLoad('/child/home', 10000), [cache] = useState(() => read<any>('child-home', null));
  useEffect(() => { if (live.data) write('child-home', live.data); }, [live.data]);
  const d = live.data ?? cache;
  const offline = !!live.error; // what we hold may be old, so nothing on this page may promise that someone is coming
  const sos = useSos(d?.id ?? null, !!d?.location.on, live.reload);
  useTripLocation(!!d?.location.on && !!(d.journey || d.sos));
  if (!d) return <main id="main" className="kid"><Load of={live}>{() => null}</Load><Helplines /></main>;
  const home = <Home d={d} sos={sos} offline={offline} reload={live.reload} />;
  return <main id="main" className="kid">
    {offline && <Notice tone="amber">We cannot reach the internet right now. The red button will keep trying, and you can call.</Notice>}
    {d.location.on && (d.journey || d.sos) && <Notice>Your phone is sharing where you are until this {d.sos ? 'is over' : 'trip ends'}.</Notice>}
    <Routes>
      <Route path="/" element={home} />
      <Route path="/tell" element={<Tell d={d} />} /><Route path="/reports/:id" element={<div className="kid-page"><Back /><ReportPage /></div>} />
      <Route path="/feel" element={<Feel />} /><Route path="/learn" element={<Learn d={d} />} /><Route path="/learn/:id" element={<OneLesson reload={live.reload} />} />
      <Route path="/link" element={<CheckLink />} /><Route path="/who" element={<Who d={d} />} /><Route path="*" element={home} />
    </Routes>
  </main>;
}
const Back = () => <Link to="/" className="back" onClick={() => reportCodes.clear()}>Back</Link>;
const Helplines = () => <div className="row calls"><a className="btn red-outline" href="tel:112">Call 112</a><a className="btn" href="tel:1098">Childline 1098</a></div>;

function Home({ d, sos, offline, reload }: { d: any; sos: ReturnType<typeof useSos>; offline: boolean; reload: () => void }) {
  const { me } = useMe(), off = me.modulesOff ?? [];
  const active = (d.sos && !offline) || sos.waiting, waiting = sos.waiting, helped = d.sos?.status === 'acknowledged';
  useEffect(() => { document.title = 'Look After Your Kids'; reportCodes.clear(); }, []); // the phone’s own Back button leads here too
  return <>
    <h1>Hi {d.name}</h1>{!active && <Notices kind="announcement" />}
    {sos.failed && <div role="alert"><Notice tone="red"><b>Your SOS did not send.</b> {sos.failed.failed} Call someone now.<p><button className="btn small" onClick={sos.clearFailed}>I have called</button></p></Notice></div>}
    {active ? <section className="sos-on" aria-live="assertive">
      <h2>{waiting ? 'Not sent yet' : helped ? `${d.sos.ack_name} is helping you` : 'Your SOS is in their app'}</h2>
      <p>{waiting ? 'We keep trying. Nobody has seen it yet, so call someone now if you can.' : helped ? 'Stay where it is safe. Keep your phone with you.' : 'Their phone may not ring, so call them too. We keep reminding them until someone answers.'}</p>
      <Calls d={d} />
      <h3>What is wrong? Tap one</h3>
      <div className="chips">{[['lost', 'I am lost'], ['hurt', 'I am hurt'], ['unsafe', 'I feel unsafe'], ['followed', 'Someone is following me']].map(([t, l]) => <button key={t} className="btn" onClick={() => sos.press(t, l)}>{l}</button>)}</div>
      {!waiting && <button className="btn danger" onClick={() => sos.press('help', 'I need help again')}>I need help again</button>}
      {d.sos && !waiting && <Act className="btn" run={async () => { await api('POST', `/child/sos/${d.sos.id}/ok`); reload(); }} done="We put that in their app. A grown-up will check with you.">I am OK now</Act>}
    </section> : <section className="sos-off">
      <button className="sos" onClick={() => sos.press('help')}><b>SOS</b><span>I need help</span></button>
      {offline && d.sos && <p><b>Before we lost the internet:</b> {helped ? `${d.sos.ack_name} said they were helping you.` : 'nobody had answered yet.'} Press again if you need help now.</p>}
      <p>One tap puts it in your grown-ups’ app. You will not be in trouble for using it.</p>
      <Calls d={d} />
    </section>}
    <Trip d={d} reload={reload} />
    <nav className="tiles" aria-label="Things you can do">
      <Link to="/tell"><b>Tell someone</b><span>Something is wrong or worrying you</span></Link>
      {d.wellbeing && !off.includes('wellbeing') && <Link to="/feel"><b>How I feel</b><span>Only for you, unless you share</span></Link>}
      {!off.includes('digital') && <><Link to="/learn"><b>Learn</b><span>{d.lessons.length} of {lessons.length} done</span></Link>
      <Link to="/link"><b>Check a link</b><span>Before you open it</span></Link></>}
      <Link to="/who"><b>Who can see what</b><span>And your screen plan</span></Link>
    </nav>
    <Notices kind="guidance" />
  </>;
}
const Calls = ({ d }: { d: any }) => <div className="calls">{d.contacts.slice(0, 4).map((c: any) => <a key={c.id} className="btn" href={`tel:${c.phone.replace(/[^+\d]/g, '')}`}>Call {c.name}</a>)}<a className="btn red-outline" href="tel:112">Call 112</a><a className="btn" href="tel:1098">Childline 1098</a></div>;

function Trip({ d, reload }: { d: any; reload: () => void }) {
  const [open, setOpen] = useState(false);
  if (d.journey) return <section className="trip"><div><h2>{d.journey.name}</h2><p>They expect you by {when(d.journey.expected_at)}.</p></div><Act className="btn primary" run={async () => { await api('POST', `/child/journeys/${d.journey.id}/arrived`); reload(); }} done="Great. They can see you arrived.">I’m here</Act></section>;
  return <section className="trip">{open ? <Form submit="Start" fields={[{ name: 'name', label: 'Where are you going?' }, { name: 'minutes', label: 'How many minutes will it take?', type: 'number', min: 1, max: 600, value: 20 }]} onSubmit={async (v) => { await api('POST', '/child/journeys', v); setOpen(false); reload(); }} />
    : <><div><h2>Going somewhere?</h2><p>Your grown-ups hear when you arrive, or if you are late.</p></div><button className="btn" onClick={() => setOpen(true)}>Start a trip</button></>}</section>;
}

function Tell({ d }: { d: any }) {
  const nav = useNavigate(), list = useLoad<any[]>('/child/reports'), [sent, setSent] = useState<{ id: string; code: string } | null>(null);
  const who: [string, string][] = [['family', 'My family'], ...(d.school ? [['school', `Only my school (${d.school})`], ['both', 'My family and my school']] as [string, string][] : [])];
  if (sent) return <div className="kid-page"><h1>Your school has it</h1><p>Thank you for telling them. Someone trained to help will read it.</p>
    <div className="codebox"><output>{sent.code}</output><p>This phone will not show what you wrote, in case someone else picks it up. To read a reply, come back to “Tell someone” and type this code. Remember it, or write it somewhere only you look.</p></div>
    <div className="row"><Link className="btn" to={`/reports/${sent.id}`}>Read it once more</Link><Link className="btn primary" to="/" onClick={() => reportCodes.clear()}>Done</Link></div><Helplines /></div>;
  return <div className="kid-page"><Back /><h1>Tell someone</h1><p>It is brave to say something. This is not your fault, and you can stop at any time.</p>
    <Form submit="Send it" fields={[
      { name: 'category', label: 'What is it about?', type: 'select', options: [['bullying', 'Someone is mean to me again and again'], ['threat', 'Someone threatened me'], ['violence', 'Someone hit or hurt me'], ['unwanted_touch', 'Someone touched me in a way I did not like'], ['harassment', 'Someone keeps bothering me'], ['online', 'Something online'], ['other', 'Something else']] },
      { name: 'audience', label: 'Who should hear this?', type: 'select', options: who, hint: d.school ? 'If you pick only your school, your family will not see it here. One trained person at school reads it, and they may need to tell someone to keep you safe.' : 'Your family will be able to read it.' },
      { name: 'text', label: 'What happened?', type: 'area', hint: 'A few words is enough.' }, { name: 'dangerNow', label: 'I am in danger right now', type: 'check', hint: 'They may not see this quickly. Press SOS or call 112 as well.' }]}
      onSubmit={async (v) => { const r = await api('POST', '/child/reports', v); if (r.code) { reportCodes.set(r.id, r.code); setSent(r); } else nav(`/reports/${r.id}`); }} />
    <Helplines />
    {d.school && <details><summary>I have a code</summary><Form submit="Open" fields={[{ name: 'code', label: 'Code' }]} onSubmit={async (v) => { const r = await api('POST', '/child/reports/open', v); reportCodes.set(r.id, r.code); nav(`/reports/${r.id}`); }} /></details>}
    <Load of={list}>{(l) => l.length ? <><h2>What you told us before</h2><ul className="list">{l.map((r) => <li key={r.id}><Link to={`/reports/${r.id}`}>{words(r.category)}</Link><span>{r.status === 'new' ? 'Sent' : r.status === 'resolved' ? 'Closed' : 'Someone is working on it'}</span></li>)}</ul></> : null}</Load>
  </div>;
}

const MOODS: [string, string][] = [['great', 'Great'], ['good', 'Good'], ['okay', 'Okay'], ['low', 'Low'], ['rough', 'Really rough']];
function Feel() {
  const list = useLoad<any[]>('/child/checkins');
  return <div className="kid-page"><Back /><h1>How I feel</h1><p>Write here when you want to. There is no streak and nobody is counting.</p>
    <Form submit="Save" done="Saved" fields={[{ name: 'mood', label: 'Right now I feel', type: 'select', options: MOODS, value: 'okay' }, { name: 'note', label: 'Anything you want to write', type: 'area', optional: true }, { name: 'share', label: 'Show this one to my grown-ups', type: 'check' }]} onSubmit={async (v) => { await api('POST', '/child/checkins', v); void list.reload(); }} />
    <p>If you feel very low or want to hurt yourself, please tell a grown-up now or call Childline on <a href="tel:1098">1098</a>. They listen, and it is free.</p>
    <Load of={list}>{(l) => l.length ? <><h2>Before</h2><ul className="list">{l.map((c) => <li key={c.id}><div><b>{words(c.mood)}</b> <span>{when(c.at)}{c.shared ? ', shared' : ', only you'}</span>{c.note && <p>{c.note}</p>}</div><Act className="link" label={`Delete check-in from ${when(c.at)}`} run={async () => { await api('DELETE', `/child/checkins/${c.id}`); await list.reload(); }}>Delete</Act></li>)}</ul></> : null}</Load>
  </div>;
}
function Learn({ d }: { d: any }) {
  return <div className="kid-page"><Back /><h1>Learn</h1><nav className="tiles" aria-label="Lessons">{lessons.filter((l) => l.from <= Math.max(d.age, 4)).map((l) => <Link key={l.id} to={`/learn/${l.id}`}><b>{l.title}</b><span>{d.lessons.includes(l.id) ? 'Done' : 'About 2 minutes'}</span></Link>)}</nav></div>;
}
function OneLesson({ reload }: { reload: () => void }) {
  const l = lessons.find((x) => x.id === useParams().id), [pick, setPick] = useState<number | null>(null);
  if (!l) return <Back />;
  return <div className="kid-page"><Link to="/learn" className="back">All lessons</Link><h1>{l.title}</h1><ul className="points">{l.points.map((p) => <li key={p}>{p}</li>)}</ul><h2>{l.ask}</h2>
    <div className="chips">{l.options.map((o, i) => <button key={o} className={'btn' + (pick === i ? (i === l.right ? ' yes' : ' no') : '')} aria-pressed={pick === i} onClick={() => { setPick(i); if (i === l.right) void api('POST', `/child/lessons/${l.id}`).then(reload, () => {}); }}>{o}</button>)}</div>
    <p role="status">{pick !== null && (pick === l.right ? `Yes. ${l.why}` : 'Not the safest choice. Have another go.')}</p></div>;
}
function CheckLink() {
  const [r, setR] = useState<{ signs: string[] } | null>(null);
  return <div className="kid-page"><Back /><h1>Check a link</h1><p>Paste a link someone sent you. We look at the address only. We do not open it.</p>
    <Form submit="Check it" reset={false} fields={[{ name: 'url', label: 'Link' }]} onSubmit={async (v) => setR(await api('POST', '/child/links', v))} />
    <div role="status">{r && (r.signs.length ? <Notice tone="amber"><b>Do not open it yet.</b><ul>{r.signs.map((s) => <li key={s}>{s}</li>)}</ul>Your grown-ups can see you checked this. That was the right thing to do.</Notice> : <Notice><b>We found no warning signs in the address.</b> That does not prove it is safe. If a page asks for a password, an OTP or money, close it and ask someone.</Notice>)}</div></div>;
}
function Who({ d }: { d: any }) {
  const s = d.screens;
  return <div className="kid-page"><Back /><h1>Who can see what</h1><ul className="list">{d.whoCanSee.map((w: any) => <li key={w.name + w.as}><div><b>{w.name}</b> <span>{w.as}</span><p>{w.sees}</p></div></li>)}</ul>
    <p>What you write in “How I feel” only opens on this phone, unless you share it. What you tell only your school does not show up for your family here.</p>
    <h2>Phones that open your page</h2><ul className="list">{(d.devices ?? []).map((p: any) => <li key={p.label + p.since}><div><b>{p.label}</b>{p.thisOne ? ' (this phone)' : ''}<p>Connected {when(p.since)}. Last used {when(p.used)}.</p></div></li>)}</ul>{(d.devices ?? []).length > 1 && <p>If one of these is not yours, ask a grown-up you trust to disconnect it.</p>}
    <p>{d.location.on ? 'Your phone shares where you are only during a trip or an SOS. You will always see a message when it does.' : 'Your phone is not sharing where you are.'}</p>
    <h2>Your screen plan</h2><p>{s.minutes ? `About ${s.minutes} minutes a day. ` : ''}{s.offAt ? `Screens off at ${s.offAt}. ` : ''}{s.links === 'approved_only' ? 'Only open sites your grown-ups have agreed.' : s.links === 'ask_first' ? 'Ask before you open something new.' : 'Talk about anything that feels odd.'}</p><p>This is an agreement with your grown-ups. The app does not watch your phone.</p></div>;
}

/** A child's phone that was disconnected, or not used for months. It must say so plainly: the SOS button is gone. */
export function Disconnected({ onDone }: { onDone: () => void }) {
  const unsent = read<Press[]>('sos-queue', []).length > 0;
  return <main id="main" className="kid"><h1>This phone is not connected any more</h1>{unsent && <div role="alert"><Notice tone="red"><b>Your SOS did not send.</b> Call someone now.</Notice></div>}
    <p>The SOS button does not work here until a grown-up connects this phone again. If you need help now, call.</p><Helplines />
    <div className="row"><Link className="btn primary" to="/pair" onClick={onDone}>Connect it again</Link><button className="btn quiet" onClick={onDone}>This is not a child’s phone</button></div></main>;
}
