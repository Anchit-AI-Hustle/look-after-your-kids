import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { Act, ago, api, ApiError, Card, CodeBox, Dialog, Empty, Form, Load, Notice, Notices, Page, Tag, useLoad, useMe, when, words, type F, type Kid } from '../lib';
import { careTips, lessons } from '../lessons';
import { AlertList, IncidentRow, Map, Off } from './shared';
import { statusTag } from './report';

const relationField: F = { name: 'relation', label: 'Relation to the child', hint: 'For example mother, father, grandmother.' };
const day = (v: string) => (v ? new Date(v + 'T23:59:59').getTime() : null);
export const useKid = () => { const { childId } = useParams(), { me } = useMe(); return me.children.find((c) => c.id === childId)!; };

export function Overview() {
  const { me } = useMe(), inc = useLoad<any[]>('/incidents', 20000), latest = useLoad<any[]>('/notifications', 30000), open = inc.data?.filter((i) => i.status !== 'resolved') ?? [];
  if (!me.families.length && !me.children.length) return <FirstFamily />;
  return <Page title="Overview"><Notices kind="announcement" audience="families" />
    {open.length > 0 && <Card tone="red" title="Emergencies now"><ul className="list">{open.map((i) => <IncidentRow key={i.id} i={i} />)}</ul></Card>}
    {me.children.length ? <div className="cards">{me.children.map((c) => <KidCard key={c.id} c={c} />)}</div> : <Card title="Add your first child"><p>Then connect their phone and add emergency contacts.</p><Link className="btn primary" to="/children">Add a child</Link></Card>}
    <Card title="Latest" action={<Link to="/notifications">See all</Link>}><Load of={latest}>{(l) => l.length ? <ul className="list">{l.slice(0, 4).map((n) => <li key={n.id}><Link to={n.link}>{n.title}</Link><time>{when(n.created_at)}</time></li>)}</ul> : <Empty>Nothing yet.</Empty>}</Load></Card>
    {me.actor?.kind === 'adult' && !me.actor.mfa && <Notice tone="amber">Protect this account with <Link to="/settings">two-step sign-in</Link>. It opens a child’s record.</Notice>}
    <Notices kind="guidance" audience="families" />
  </Page>;
}
function KidCard({ c }: { c: Kid }) {
  const { me } = useMe();
  const r = useLoad(`/children/${c.id}`), trips = useLoad<any[]>(`/children/${c.id}/journeys`, 30000), care = useLoad<any[]>(me.modulesOff?.includes('care') ? null : `/children/${c.id}/care`, 60000), trip = trips.data?.find((t) => t.status === 'active'), due = care.data?.filter((k) => k.state === 'due' || k.state === 'soon') ?? [];
  return <Card title={<Link to={`/children/${c.id}`}>{c.name}</Link>}>
    {trip ? <p><Tag tone={trip.overdue ? 'red' : 'blue'}>{trip.overdue ? 'Late' : 'On a trip'}</Tag> {trip.name}, expected {when(trip.expectedAt)}</p> : <p>No trip right now.</p>}
    {due.map((k) => <p key={k.id}><Tag tone="amber">{k.state === 'due' ? 'Likely due' : 'Due soon'}</Tag> {k.title}</p>)}
    <Load of={r}>{(d) => { const todo = c.access === 'guardian' ? [!d.contacts.length && ['Add an emergency contact', 'contacts'], !d.devices.length && ['Connect their phone', 'permissions'], !d.school && ['Link their school', 'school']].filter(Boolean) as [string, string][] : []; return todo.length ? <ul className="todo">{todo.map(([t, p]) => <li key={p}><Link to={`/children/${c.id}/${p}`}>{t}</Link></li>)}</ul> : null; }}</Load>
    <div className="row"><Link className="btn small" to={`/children/${c.id}/journeys`}>{trip ? 'See trip' : 'Start a trip'}</Link>{c.access === 'guardian' && <Link className="btn small" to={`/children/${c.id}/school`}>School</Link>}</div>
  </Card>;
}
function FirstFamily() {
  const { me, refresh } = useMe();
  return <Page title={`Welcome, ${me.actor?.name}`} lead="Set up your family, or use a code someone gave you."><Card title="Set up a family"><Form submit="Create family" fields={[{ name: 'name', label: 'Family name', hint: 'For example “The Raos”. Only people you invite see it.' }, relationField]} onSubmit={async (v) => { await api('POST', '/families', v); await refresh(); }} /></Card>
    <Card title="I have an invitation code"><Link className="btn" to="/join">Accept an invitation</Link></Card><Card title="I work at a school"><Link className="btn" to="/register-school">Register a school</Link></Card></Page>;
}

export function Children() {
  const { me, refresh } = useMe(), nav = useNavigate(), y = new Date().getFullYear();
  return <Page title="Children"><Card>{me.children.length ? <ul className="list">{me.children.map((c) => <li key={c.id}><Link to={`/children/${c.id}`}><b>{c.name}</b></Link><span>{c.access === 'caregiver' ? 'You are a caregiver' : `Born ${c.birth_year}`}</span></li>)}</ul> : <Empty>No children yet.</Empty>}</Card>
    {me.families.map((f) => <Card key={f.id} title={`Add a child to ${f.name}`}><Form submit="Add child" fields={[{ name: 'name', label: 'First name or nickname', hint: 'We do not need their full name.' }, { name: 'birthYear', label: 'Birth year', type: 'number', min: y - 18, max: y }, { name: 'consent', label: 'I am this child’s parent or legal guardian, and I agree to this service keeping their record', type: 'check' }]} onSubmit={async (v) => { const r = await api('POST', `/families/${f.id}/children`, v); await refresh(); nav(`/children/${r.id}`); }} /></Card>)}
    {!me.families.length && <Card><Link className="btn" to="/family">Set up a family first</Link></Card>}</Page>;
}

export function Family() {
  const { me, refresh } = useMe();
  if (!me.families.length) return <FirstFamily />;
  return <Page title="Family" lead="Everyone here sees and can change everything about the children in the family.">{me.families.map((f) => <OneFamily key={f.id} id={f.id} owner={!!f.is_owner} refresh={refresh} />)}</Page>;
}
function OneFamily({ id, owner, refresh }: { id: string; owner: boolean; refresh: () => Promise<void> }) {
  const { me } = useMe(), r = useLoad(`/families/${id}`), [code, setCode] = useState(''), [ask, setAsk] = useState<{ g: any; why: string } | null>(null);
  const remove = async (g: any, phones: string) => { await api('DELETE', `/families/${id}/guardians/${g.id}${phones && '?phones=' + phones}`); setAsk(null); await refresh(); await r.reload(); };
  return <Load of={r}>{(d) => <Card title={d.name}>{ask && <Dialog title={`Phones ${ask.g.name} connected`} onClose={() => setAsk(null)}><p>{ask.why.replace(' Say whether to keep or disconnect.', '')}</p><p>If it is really the child’s phone, keep it, or their SOS button stops working. If you are not sure, disconnect it and connect the child’s phone again.</p><div className="row"><Act className="btn" run={() => remove(ask.g, 'keep')}>Keep it, remove {ask.g.name}</Act><Act className="btn danger" run={() => remove(ask.g, 'disconnect')}>Disconnect it too</Act><button className="btn quiet" onClick={() => setAsk(null)}>Cancel</button></div></Dialog>}<ul className="list">{d.guardians.map((g: any) => <li key={g.id}><div><b>{g.name}</b> <span>{g.relation}</span><br /><span>{g.email}</span></div><div className="row"><Tag tone={g.mfa ? 'green' : 'amber'}>{g.mfa ? 'Two-step on' : 'Two-step off'}</Tag>{!g.is_owner && (owner || g.id === me.actor?.id) && <Act className="btn small" confirm={`${g.name} will lose access to every child in this family at once.`} run={async () => { try { await remove(g, ''); } catch (e) { if ((e as ApiError).code !== 'phones') throw e; setAsk({ g, why: (e as Error).message }); } }}>{g.id === me.actor?.id ? 'Leave' : 'Remove'}</Act>}{!g.is_owner && owner && <Act className="btn small quiet" label={`Hand over the family to ${g.name}`} confirm={`${g.name} will run this family. They can then remove you, and erase records.`} run={async () => { await api('POST', `/families/${id}/owner`, { userId: g.id }); await refresh(); await r.reload(); }}>Hand over</Act>}</div></li>)}</ul>
    <h3>Invite another parent or guardian</h3>{code ? <CodeBox code={code}>Send this to them yourself. They create an account and enter it. It works once, for 7 days.</CodeBox> : <Form submit="Make invitation code" fields={[relationField]} onSubmit={async (v) => setCode((await api('POST', `/families/${id}/invite`, v)).code)} />}</Card>}</Load>;
}

// ---- one child ---------------------------------------------------------------------------------------------------
export function ChildHome() {
  const c = useKid(), r = useLoad(`/children/${c.id}`);
  const { me } = useMe();
  return <Load of={r}>{(d) => <Page title={c.name} lead={c.access === 'caregiver' ? 'You help look after this child. You see emergencies, contacts, medical notes and trips.' : undefined}>
    {!me.modulesOff?.includes('care') && <Care c={c} />}
    {me.features.room && <Card title="Room listener" action={<a className="btn small" href={`/room/${c.id}`}>Open on this device</a>} note="Leave a spare phone near a small child. It tells you about a loud sound. Nothing is recorded, and no sound or picture leaves that phone." />}
    <Card title="Medical note for emergencies">{c.access === 'guardian' ? <Form key={d.medical} submit="Save" reset={false} done="Saved" fields={[{ name: 'medical', label: 'Allergies, conditions, medicines', type: 'area', optional: true, value: d.medical, hint: 'Only what someone would need in an emergency. Caregivers see this. A school sees it only if you choose to share it.' }]} onSubmit={async (v) => { await api('PUT', `/children/${c.id}`, v); await r.reload(); }} /> : <p className="pre">{d.medical || 'Nothing written.'}</p>}</Card>
    {c.access === 'caregiver' && <Card title="Emergency contacts"><div className="calls">{d.contacts.map((k: any) => <a className="btn" key={k.id} href={`tel:${k.phone.replace(/[^+\d]/g, '')}`}>{k.name} ({k.relation})</a>)}</div></Card>}
  </Page>}</Load>;
}
function Care({ c }: { c: Kid }) {
  const r = useLoad<any[]>(`/children/${c.id}/care`, 60000), [add, setAdd] = useState(false), tone = { due: 'amber', soon: 'blue', fine: 'green', no_log: '' } as const;
  return <Card title="Daily care" note="Useful for small children. When someone notes a meal, sleep or medicine, everyone sees when the next is likely due. After four notes it follows your child’s own rhythm. Medicine always stays at the time you set." action={c.access === 'guardian' && <button className="btn small" onClick={() => setAdd(!add)}>{add ? 'Close' : 'Add a routine'}</button>}>
    {add && <Form submit="Add" fields={[{ name: 'kind', label: 'Type', type: 'select', options: ['meal', 'water', 'sleep', 'medicine', 'nappy', 'other'].map((k) => [k, words(k)] as const) }, { name: 'title', label: 'Name', hint: 'For example “Milk” or “Afternoon nap”.' }, { name: 'everyHours', label: 'Usually every how many hours?', type: 'number', min: 0.5, max: 72, step: 0.5, value: 4 }]} onSubmit={async (v) => { await api('POST', `/children/${c.id}/care`, v); setAdd(false); await r.reload(); }} />}
    <Load of={r}>{(l) => l.length ? <ul className="list">{l.map((k) => <li key={k.id}><div><b>{k.title}</b> <Tag tone={tone[k.state as keyof typeof tone]}>{{ due: 'Likely due now', soon: 'Due soon', fine: 'Fine for now', no_log: 'No notes yet' }[k.state as string]}</Tag><br /><span>{k.last ? `Last: ${when(k.last.at)} by ${k.last.by_name}. Next about ${when(k.dueAt)}. ${k.lastDay} in the last 24 hours.` : `Every ${k.everyHours} hours`}</span>{k.learned && k.usualHours !== k.everyHours && <><br /><span>Your notes show about every {k.usualHours} hours, so we use that. You set {k.everyHours}.</span></>}
      {(k.state === 'due' || k.state === 'soon') && careTips[k.kind] && <details><summary>Tips for this</summary><ul>{careTips[k.kind].map((t) => <li key={t}>{t}</li>)}</ul></details>}
      {k.logs.length > 1 && <details><summary>Earlier notes</summary><ul>{k.logs.slice(1).map((g: any) => <li key={g.id}>{when(g.at)}, {g.by_name}</li>)}</ul></details>}</div><div className="row"><Act className="btn small primary" label={`${k.title}: done now`} run={async () => { await api('POST', `/children/${c.id}/care/${k.id}/log`, {}); await r.reload(); }}>Done now</Act>{c.access === 'guardian' && <Act className="btn small quiet" label={`Remove ${k.title}`} confirm={`Remove “${k.title}” and its notes?`} run={async () => { await api('DELETE', `/children/${c.id}/care/${k.id}`); await r.reload(); }}>Remove</Act>}</div></li>)}</ul> : <Empty>No routines yet.</Empty>}</Load></Card>;
}

export function Journeys() {
  const c = useKid(), { me } = useMe(), g = c.access === 'guardian', r = useLoad<any[]>(`/children/${c.id}/journeys`, 15000), z = useLoad<any[]>(g ? `/children/${c.id}/zones` : null), d = useLoad(g ? `/children/${c.id}` : null), live = me.features.liveLocation;
  const [path, setPath] = useState<[number, number][]>([]), [draw, setDraw] = useState(false);
  const zones = (z.data ?? []).map((k) => ({ name: k.name, at: [k.lat, k.lng] as [number, number], radius: k.radius_m }));
  return <Page title="Live location and trips" lead={`${c.name}’s position is only ever used during a trip or an SOS, and their phone says so the whole time.`}>
    {!live && <Off what="Live location">Trips still work: you hear when they tap “I’m here”, and when they are late.</Off>}
    {live && g && d.data && !d.data.consents.location && <Notice tone="amber">You have not agreed to location sharing for {c.name}. You can change that in <Link to={`/children/${c.id}/permissions`}>Permissions</Link>. Talk to them about it first.</Notice>}
    <Load of={r}>{(l) => { const t = l.find((x) => x.status === 'active'), old = l.filter((x) => x.status !== 'active'); return <>
      {t ? <Card title={t.name} action={<Tag tone={t.overdue ? 'red' : 'blue'}>{t.overdue ? 'Late' : 'On the way'}</Tag>}><p>Started {when(t.startedAt)}, expected {when(t.expectedAt)}{t.to ? ` at ${t.to}` : ''}.</p>
        {t.place ? <><Map point={t.place} trail={t.trail} path={t.path} zones={zones} label={`Map of ${c.name}’s trip`} /><p className="note">Position from {ago(t.fixAt)}. Phone positions can be wrong by a street or more.</p></> : live && c.see_location ? <p className="note">No position received yet.</p> : null}
        {g && <div className="row"><Act run={async () => { await api('POST', `/children/${c.id}/journeys/${t.id}/end`, { arrived: true }); await r.reload(); }}>They arrived</Act><Act className="btn quiet" run={async () => { await api('POST', `/children/${c.id}/journeys/${t.id}/end`, { arrived: false }); await r.reload(); }}>Cancel trip</Act></div>}</Card>
        : g && <Card title="Start a trip"><Form submit="Start trip" fields={[{ name: 'name', label: 'Name', hint: 'For example “Walk to school”.' }, { name: 'minutes', label: 'Expected minutes', type: 'number', min: 1, max: 600, value: 20 }, { name: 'zoneId', label: 'Ends at', type: 'select', options: [['', 'No set place'], ...(z.data ?? []).map((k) => [k.id, k.name] as const)] }]} onSubmit={async (v) => { await api('POST', `/children/${c.id}/journeys`, { ...v, zoneId: v.zoneId || null, path }); setPath([]); setDraw(false); await r.reload(); }}>
          {live && <div>{draw ? <><p className="note">Tap along the usual way, from start to end. We warn you if they are more than 300 m from it.</p><Map path={path} zones={zones} onPick={(p) => setPath([...path, p])} label="Map to draw the usual way" /><div className="row"><button type="button" className="btn small" onClick={() => setPath(path.slice(0, -1))}>Undo last point</button><span>{path.length} points</span></div></> : <button type="button" className="btn small" onClick={() => setDraw(true)}>Draw the usual way (optional)</button>}</div>}</Form></Card>}
      <Card title="Earlier trips">{old.length ? <ul className="list">{old.map((x) => <li key={x.id}><div><b>{x.name}</b><br /><span>{when(x.startedAt)}{x.endedAt ? ` to ${when(x.endedAt)}` : ''}</span></div><Tag tone={x.status === 'arrived' ? 'green' : ''}>{words(x.status)}{x.overdue ? ', late' : ''}</Tag></li>)}</ul> : <Empty>No trips yet.</Empty>}</Card></>; }}</Load>
  </Page>;
}

function FindPlace({ childId, onFound }: { childId: string; onFound: (p: [number, number]) => void }) {
  const [list, setList] = useState<{ name: string; lat: number; lng: number }[] | null>(null), [picked, setPicked] = useState('');
  return <div className="stack"><Form submit="Find" fields={[{ name: 'q', label: 'Find a place by name', hint: 'A landmark, school or area. Leave out your door number: the words go to OpenStreetMap, without your name.' }]} onSubmit={async (v) => { setPicked(''); setList(await api('GET', `/children/${childId}/places?q=${encodeURIComponent(v.q)}`)); }} />
    <div role="status">{picked ? <p>Showing {picked}. Tap the map to move it.</p> : list && !list.length ? <p>Nothing found. Try a bigger landmark or the area name.</p> : null}</div>
    {list && list.length > 0 && <ul className="list">{list.map((p) => <li key={`${p.lat},${p.lng}`}><span>{p.name}</span><button type="button" className="btn small" aria-label={`Use ${p.name}`} onClick={() => { onFound([+p.lat.toFixed(6), +p.lng.toFixed(6)]); setPicked(p.name); setList(null); }}>Use</button></li>)}</ul>}</div>;
}

export function Zones() {
  const c = useKid(), { me } = useMe(), r = useLoad<any[]>(`/children/${c.id}/zones`), [at, setAt] = useState<[number, number] | null>(null), [radius, setRadius] = useState(150);
  return <Page title="Safe zones" lead="Places like home, school or a grandparent’s house. A trip can end at one, and you can hear when your child arrives or leaves during a trip.">
    {!me.features.liveLocation && <Off what="Live location">You can save places now. Arrival and leaving alerts start working once it is on.</Off>}
    <Card title="Your places"><Load of={r}>{(l) => l.length ? <ul className="list">{l.map((z) => <li key={z.id}><div><b>{z.name}</b><br /><span>{z.radius_m} m around. {[z.on_enter && 'Tells you on arrival', z.on_exit && 'Tells you on leaving'].filter(Boolean).join('. ') || 'No alerts'}</span></div><Act className="btn small" label={`Remove ${z.name}`} run={async () => { await api('DELETE', `/children/${c.id}/zones/${z.id}`); await r.reload(); }}>Remove</Act></li>)}</ul> : <Empty>No places yet.</Empty>}</Load></Card>
    <Card title="Add a place" note="Tap the map to set the middle, or type the numbers from any map app.">{me.features.places && <FindPlace childId={c.id} onFound={setAt} />}<Map point={at} radius={radius} onPick={setAt} label="Map to choose a place" />
      <div className="row"><button type="button" className="btn small" onClick={() => navigator.geolocation?.getCurrentPosition((p) => setAt([+p.coords.latitude.toFixed(6), +p.coords.longitude.toFixed(6)]))}>I am there now</button></div>
      <Form key={at?.join() ?? 'none'} submit="Save place" done="Saved" fields={[{ name: 'name', label: 'Name' }, { name: 'lat', label: 'Latitude', type: 'number', step: 0.000001, min: -90, max: 90, value: at?.[0] }, { name: 'lng', label: 'Longitude', type: 'number', step: 0.000001, min: -180, max: 180, value: at?.[1] }, { name: 'onEnter', label: 'Tell me when they arrive', type: 'check', value: true }, { name: 'onExit', label: 'Tell me when they leave', type: 'check', value: true }]} onSubmit={async (v) => { await api('POST', `/children/${c.id}/zones`, { ...v, radius }); setAt(null); await r.reload(); }}>
        <label className="field">How far around, {radius} m<input type="range" min="75" max="1000" step="25" value={radius} onChange={(e) => setRadius(+e.target.value)} /></label></Form></Card>
  </Page>;
}

export function Emergencies() {
  const { me } = useMe(), nav = useNavigate(), r = useLoad<any[]>('/incidents', 15000), mine = me.children.filter((c) => c.access === 'guardian');
  return <Page title="Emergency SOS" lead="An SOS here always means a person pressed a button. Warnings worked out by the app are kept apart, under Safety alerts.">
    <Card title="Emergencies"><Load of={r}>{(l) => l.length ? <ul className="list">{l.map((i) => <IncidentRow key={i.id} i={i} />)}</ul> : <Empty>None. If your child presses SOS, it shows here and at the top of every page.</Empty>}</Load></Card>
    {mine.length > 0 && <Card title="I can’t find my child" note="Tells every guardian and caregiver, and the school if you say so, and opens a checklist. If you think they are in danger, call 112 first."><div className="calls"><a className="btn danger" href="tel:112">Call 112</a><a className="btn" href="tel:1098">Childline 1098</a></div>
      <Form submit="Start the missing-child steps" fields={[{ name: 'child', label: 'Who?', type: 'select', options: mine.map((c) => [c.id, c.name] as const) }, { name: 'note', label: 'Where and when were they last seen? What are they wearing?', type: 'area', optional: true }, { name: 'tellSchool', label: 'Tell their school too', type: 'check', value: true }]} onSubmit={async ({ child, ...v }) => { const i = await api('POST', `/children/${child}/missing`, v); nav(`/incidents/${i.id}`); }} /></Card>}
    <Card title="Agree on this together"><p>Show your child the red button and let them press it once while you watch. Then close it as “pressed by mistake”. Keep this page open or check it often: alerts show inside the app only, so your phone will not ring if it is closed.</p></Card>
  </Page>;
}
export function Alerts() {
  const c = useKid(), r = useLoad<any[]>(`/children/${c.id}/alerts`, 20000);
  return <Page title="Safety alerts" lead="Warnings worked out from written rules, such as being late or off the usual way. There may be a simple reason, so call first."><AlertList of={r} review={(id, status) => api('POST', `/children/${c.id}/alerts/${id}`, { status })} /></Page>;
}

export function School() {
  const c = useKid(), rec = useLoad(`/children/${c.id}`), life = useLoad(`/children/${c.id}/school-life`, 30000);
  return <Page title="School"><Load of={rec}>{(d) => !d.school ? <Card title="Link a school" note="Ask the school office for its code. The school must accept before it can see anything."><Form submit="Ask the school" fields={[{ name: 'code', label: 'School code' }, { name: 'className', label: 'Class', hint: 'For example 5B.' }, { name: 'shareMedical', label: 'Share the medical note with school staff', type: 'check' }]} onSubmit={async (v) => { await api('POST', `/children/${c.id}/school`, v); await rec.reload(); await life.reload(); }} /></Card>
    : <><Card title={d.school.name} action={<Tag tone={d.school.status === 'active' ? 'green' : 'amber'}>{d.school.status === 'active' ? 'Linked' : 'Waiting for the school'}</Tag>}><p>Class {d.school.class_name}. {d.school.share_medical ? 'Medical note shared.' : 'Medical note not shared.'}</p><Act className="btn quiet" confirm="The school will stop seeing this child at once." run={async () => { await api('DELETE', `/children/${c.id}/school`); await rec.reload(); await life.reload(); }}>End this link</Act></Card>
      {d.school.status === 'active' && <><Load of={life}>{(s) => <><Card title="Attendance">{s.attendance?.length ? <ul className="days">{s.attendance.map((a: any) => <li key={a.day} className={a.status}><time>{new Date(a.day + 'T00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</time>{words(a.status)}</li>)}</ul> : <Empty>Not marked yet.</Empty>}</Card>
        <Card title="Pickups">{s.releases?.length ? <ul className="list">{s.releases.map((x: any) => <li key={x.at}><span>{when(x.at)}</span><span>{x.outcome === 'refused' ? `Refused: ${x.person}` : `Collected by ${x.person}`}</span></li>)}</ul> : <Empty>None yet.</Empty>}</Card></>}</Load>
      <Thread path={`/children/${c.id}/messages`} mine="family" who="the school" /></>}</>}</Load></Page>;
}
export function Thread({ path, mine, who }: { path: string; mine: string; who: string }) {
  const r = useLoad<any[]>(path, 20000), { me } = useMe();
  if (me.modulesOff?.includes('messages')) return null;
  return <Card title={`Messages with ${who}`} note="Every guardian in the family, and the school’s administrators and teachers, can read these. For a worry about safety, make a report instead."><Load of={r}>{(l) => l.length ? <ol className="thread">{l.map((m) => <li key={m.id} className={m.side === mine ? 'mine' : ''}><span>{m.author}, {when(m.at)}</span><p className="pre">{m.text}</p></li>)}</ol> : <Empty>No messages yet.</Empty>}</Load><Form submit="Send" fields={[{ name: 'text', label: 'Message', type: 'area' }]} onSubmit={async (v) => { await api('POST', path, v); await r.reload(); }} /></Card>;
}
export function Transport() {
  const c = useKid(), { me } = useMe(), r = useLoad(`/children/${c.id}/school-life`, 15000);
  return <Page title="School transport">{!me.features.liveLocation && <Off what="Live bus position">You still hear when the bus starts, when {c.name} gets on and off, and when it is late.</Off>}<Load of={r}>{(s) => s.buses?.length ? s.buses.map((b: any) => <Card key={b.name} title={b.name} action={<Tag tone={b.trip ? 'blue' : ''}>{b.trip ? 'Running now' : `Leaves ${b.departs}`}</Tag>}>
    <p>{b.direction === 'to_school' ? 'To school' : 'From school'}, stop: {b.stop}. {b.vehicle ? `${b.vehicle}, ${b.registration}.` : ''} {b.driver ? `Driver: ${b.driver}.` : ''}</p>
    {b.delay_min > 0 && <Notice tone="amber">About {b.delay_min} minutes late. {b.delay_note}</Notice>}
    {b.events.length > 0 && <ol className="timeline">{b.events.map((e: any) => <li key={e.at + e.kind}><time>{when(e.at)}</time> {{ boarded: 'Got on', absent: 'Did not get on', dropped: 'Got off' }[e.kind as string]}{e.handed_to ? `, handed to ${e.handed_to}` : ''}</li>)}</ol>}
    {b.place && <><Map point={b.place} label={`Map of ${b.name}`} /><p className="note">Position from {ago(b.fix_at)}.</p></>}</Card>) : <Card><Empty>{c.name} is not on a school bus route. The school adds children to routes.</Empty></Card>}</Load></Page>;
}

export function Reports() {
  const c = useKid(), nav = useNavigate(), r = useLoad<any[]>(`/children/${c.id}/reports`), rec = useLoad(`/children/${c.id}`), linked = rec.data?.school?.status === 'active';
  return <Page title="Bullying and abuse reports" lead="Your child can also write from their own phone, and can choose to tell only their school. If they do, this page will not show it.">
    <Card title="Reports"><Load of={r}>{(l) => l.length ? <ul className="list">{l.map((x) => <li key={x.id}><div><Link to={`/reports/${x.id}`}><b>{words(x.category)}</b></Link><br /><span>{x.by_kind === 'child' ? `From ${c.name}` : 'From an adult'}, {when(x.created_at)}</span></div>{statusTag(x.status)}</li>)}</ul> : <Empty>None shared with you.</Empty>}</Load></Card>
    <Card title="Make a report"><Form key={String(linked)} submit="Send report" fields={[{ name: 'category', label: 'About', type: 'select', options: ['bullying', 'threat', 'violence', 'harassment', 'online', 'unwanted_touch', 'support', 'other'].map((k) => [k, k === 'support' ? 'Asking the school for support' : words(k)] as const) }, { name: 'audience', label: 'Who should read it', type: 'select', options: [...(linked ? [['both', 'The school’s safeguarding lead and our family'], ['school', 'Only the school’s safeguarding lead']] as [string, string][] : []), ['family', 'Keep it in our family']] }, { name: 'text', label: 'What happened', type: 'area', hint: 'Use your child’s own words where you can. Write what was seen or said, not who is to blame.' }, { name: 'dangerNow', label: 'Someone is in danger right now', type: 'check' }]} onSubmit={async (v) => { const x = await api('POST', `/children/${c.id}/reports`, v); nav(`/reports/${x.id}`); }} /></Card>
    <Notice>For cybercrime against a child you can also report at <a href="https://cybercrime.gov.in" target="_blank" rel="noreferrer">cybercrime.gov.in</a> or call 1930. For abuse, Childline is 1098.</Notice>
  </Page>;
}
export function Digital() {
  const c = useKid(), rec = useLoad(`/children/${c.id}`), links = useLoad<any[]>(`/children/${c.id}/links`), done = useLoad<any[]>(`/children/${c.id}/lessons`);
  return <Page title="Digital safety" lead="Habits you agree on together. This app never reads messages or watches a phone.">
    <Load of={rec}>{(d) => <Card title="Our screen plan" note={`${c.name} sees this on their own page. It is an agreement, so the app does not block anything.`}><Form key={JSON.stringify(d.prefs)} submit="Save plan" reset={false} done="Saved" fields={[{ name: 'dailyScreenMinutes', label: 'Minutes a day', type: 'number', optional: true, min: 0, max: 1440, value: d.prefs.dailyScreenMinutes ?? '' }, { name: 'screensOffAt', label: 'Screens off at', type: 'time', optional: true, value: d.prefs.screensOffAt ?? '' }, { name: 'filterLevel', label: 'New sites and apps', type: 'select', value: d.prefs.filterLevel, options: [['talk', 'Talk about anything that feels odd'], ['ask_first', 'Ask before opening something new'], ['approved_only', 'Only what we have agreed']] }]} onSubmit={async (v) => { await api('PUT', `/children/${c.id}`, { prefs: { ...v, screensOffAt: v.screensOffAt || null } }); await rec.reload(); }} /></Card>}</Load>
    <Card title="Links they asked about"><Load of={links}>{(l) => l.length ? <ul className="list">{l.map((x) => <li key={x.id}><div><code>{x.url}</code><br /><span>{x.signs.length ? x.signs.join('. ') : 'No warning signs found in the address'}</span></div><time>{when(x.at)}</time></li>)}</ul> : <Empty>None yet.</Empty>}</Load></Card>
    <Card title="Lessons"><Load of={done}>{(l) => <ul className="list">{lessons.map((x) => { const f = l.find((y) => y.lesson === x.id); return <li key={x.id}><span>{x.title} <small>from about age {x.from}</small></span>{f ? <Tag tone="green">Done</Tag> : <Tag>Not yet</Tag>}</li>; })}</ul>}</Load></Card>
    <Card title="Scams that target children"><ul className="points"><li>Free game coins or skins that ask for a sign-in.</li><li>Someone “from the bank” or “from school” who wants an OTP.</li><li>A new online friend who asks for photos, secrets or a meeting.</li><li>Threats to share a picture unless they pay. Do not pay. Save the messages, call 1930 and tell your child it is not their fault.</li></ul></Card>
    <Card title="Screen time from the phone itself"><p>Not connected. Android’s Family Link and Apple’s Screen Time do not let a website read their numbers, so we do not show any.</p></Card></Page>;
}
export function Wellbeing() {
  const c = useKid(), rec = useLoad(`/children/${c.id}`), r = useLoad<any[]>(`/children/${c.id}/checkins`);
  return <Page title="Wellbeing" lead={`You see only what ${c.name} chose to share. They can also keep notes that only they can read.`}>
    <Card title="Shared with you"><Load of={r}>{(l) => l.length ? <ul className="list">{l.map((x) => <li key={x.id}><div><b>{words(x.mood)}</b>{x.note && <p className="pre">{x.note}</p>}</div><time>{when(x.at)}</time></li>)}</ul> : <Empty>Nothing shared yet. That is fine, and it is not a sign of anything.</Empty>}</Load></Card>
    <Load of={rec}>{(d) => <Card title="Check-ins on their phone"><p>{d.prefs.wellbeing ? 'On. They can write when they want to. We never remind them or count days.' : 'Off.'}</p><Act run={async () => { await api('PUT', `/children/${c.id}`, { prefs: { wellbeing: !d.prefs.wellbeing } }); await rec.reload(); }}>{d.prefs.wellbeing ? 'Switch off' : 'Switch on'}</Act></Card>}</Load>
    <Card title="Talking about it"><ul className="points"><li>Say what you noticed, not what you think it means: “You were quiet at dinner.”</li><li>Listen before you fix. “Do you want help, or do you want me to listen?”</li><li>If they share something hard, thank them.</li></ul></Card>
    <Card title="When to get help"><p>If your child talks about hurting themselves, or a change in sleep, eating or mood lasts more than two weeks, speak to a doctor. Tele-MANAS (14416) and Childline (1098) are free. This app does not diagnose anything.</p><Link className="btn" to={`/children/${c.id}/reports`}>Ask the school for support</Link></Card></Page>;
}

export function Contacts() {
  const c = useKid(), r = useLoad(`/children/${c.id}`), [code, setCode] = useState<{ code: string; person: string } | null>(null);
  return <Page title="Emergency contacts"><Load of={r}>{(d) => <>
    <Card title="Who to call" note="Shown on your child’s SOS page and to anyone handling an emergency. They are not contacted automatically.">{d.contacts.length ? <ul className="list">{d.contacts.map((k: any) => <li key={k.id}><div><b>{k.name}</b> <span>{k.relation}</span><br /><a href={`tel:${k.phone.replace(/[^+\d]/g, '')}`}>{k.phone}</a></div><Act className="btn small" label={`Remove ${k.name}`} run={async () => { await api('DELETE', `/children/${c.id}/contacts/${k.id}`); await r.reload(); }}>Remove</Act></li>)}</ul> : <Empty>No contacts yet.</Empty>}
      <Form submit="Add contact" fields={[{ name: 'name', label: 'Name' }, { name: 'relation', label: 'Relation' }, { name: 'phone', label: 'Phone', type: 'tel', hint: 'With the country code, for example +91 98765 43210.' }, { name: 'priority', label: 'Call order', type: 'number', min: 1, max: 9, value: Math.min(9, d.contacts.length + 1) }]} onSubmit={async (v) => { await api('POST', `/children/${c.id}/contacts`, v); await r.reload(); }} /></Card>
    <Card title="Who may collect them from school" note="School staff see these names. For extra safety, make a one-time code and give it to the person collecting.">{d.pickup.length ? <ul className="list">{d.pickup.map((p: any) => <li key={p.id}><div><b>{p.name}</b> <span>{p.relation}</span>{p.valid_until && <><br /><span>Until {when(p.valid_until)}</span></>}</div><div className="row"><Act className="btn small" label={`Make a pickup code for ${p.name}`} run={async () => setCode(await api('POST', `/children/${c.id}/pickup/${p.id}/code`))}>Pickup code</Act><Act className="btn small" label={`Remove ${p.name}`} run={async () => { await api('DELETE', `/children/${c.id}/pickup/${p.id}`); await r.reload(); }}>Remove</Act></div></li>)}</ul> : <Empty>Nobody yet. School staff will not be able to release {c.name} to anyone through the app.</Empty>}
      {code && <CodeBox code={code.code}>For {code.person}. Works once, for 12 hours.</CodeBox>}
      <Form submit="Add person" fields={[{ name: 'name', label: 'Full name, as on their ID' }, { name: 'relation', label: 'Relation' }, { name: 'until', label: 'Only until', type: 'date', optional: true }]} onSubmit={async (v) => { await api('POST', `/children/${c.id}/pickup`, { name: v.name, relation: v.relation, validUntil: day(v.until) }); await r.reload(); }} /></Card>
  </>}</Load></Page>;
}

export function Permissions() {
  const c = useKid(), { me, refresh } = useMe(), nav = useNavigate(), r = useLoad(`/children/${c.id}`), [pair, setPair] = useState(''), [inv, setInv] = useState('');
  return <Page title="Permissions" lead={`Who and what can reach ${c.name}’s record. ${c.name} can see this list too.`}><Load of={r}>{(d) => <>
    <Card title={`${c.name}’s phone`} note="Their own page has the SOS button, trips and a way to tell someone.">{d.devices.length ? <ul className="list">{d.devices.map((s: any) => <li key={s.id}><div><b>{s.label}</b><br /><span>Last used {ago(s.seen_at)}{s.paired_by ? `. Connected by ${s.paired_by}` : ''}</span></div><Act className="btn small" confirm="The SOS button on that phone will stop working." run={async () => { await api('DELETE', `/children/${c.id}/devices/${s.id}`); await r.reload(); }}>Disconnect</Act></li>)}</ul> : <Empty>No phone connected.</Empty>}
      {pair ? <CodeBox code={pair}>On their phone, open this site and choose “This is my child’s phone”. The code works once, for 10 minutes.</CodeBox> : <Act run={async () => setPair((await api('POST', `/children/${c.id}/pair`)).code)}>Connect a phone</Act>}</Card>
    <Card title="Location" action={<Tag tone={d.consents.location ? 'green' : ''}>{d.consents.location ? 'You agreed' : 'Not agreed'}</Tag>} note="Used only during a trip or an SOS. Their phone shows a message the whole time. Erased after 7 days.">{!me.features.liveLocation && <Off what="Live location">Your choice is saved for later.</Off>}
      <Act confirm={d.consents.location ? 'This also erases every stored position now.' : undefined} run={async () => { await api('PUT', `/children/${c.id}/consents/location`, { granted: !d.consents.location }); await r.reload(); }}>{d.consents.location ? 'Withdraw and erase positions' : `I have talked to ${c.name}, and I agree`}</Act></Card>
    <Card title="In an emergency"><Form key={JSON.stringify(d.prefs)} submit="Save" done="Saved" reset={false} fields={[{ name: 'escalateMin', label: 'Remind everyone again after (minutes)', type: 'number', min: 1, max: 15, value: d.prefs.escalateMin }, { name: 'sosNotifySchool', label: 'Tell the school’s emergency staff when they press SOS', type: 'check', value: d.prefs.sosNotifySchool }, { name: 'childSeesContacts', label: 'Show contacts’ phone numbers on their SOS page', type: 'check', value: d.prefs.childSeesContacts }]} onSubmit={async (v) => { await api('PUT', `/children/${c.id}`, { prefs: v }); await r.reload(); }} /></Card>
    <Card title="Caregivers" note="Someone who helps with this child only. They get emergencies, contacts, medical notes and trips. They cannot see reports, check-ins or settings.">{d.caregivers.length ? <ul className="list">{d.caregivers.map((g: any) => <li key={g.id}><div><b>{g.name}</b> <span>{g.relation}</span><br /><span>{g.see_location ? 'Can see location during trips' : 'Cannot see location'}{g.expires_at ? `, until ${when(g.expires_at)}` : ''}</span></div><Act className="btn small" run={async () => { await api('DELETE', `/children/${c.id}/caregivers/${g.id}`); await r.reload(); }}>Stop access</Act></li>)}</ul> : <Empty>None.</Empty>}
      {inv ? <CodeBox code={inv}>Send this to them yourself. It works once, for 7 days.</CodeBox> : <Form submit="Make invitation code" fields={[{ name: 'relation', label: 'Relation' }, { name: 'until', label: 'Access ends on', type: 'date', optional: true }, { name: 'seeLocation', label: 'May see location during trips', type: 'check' }]} onSubmit={async (v) => setInv((await api('POST', `/children/${c.id}/caregivers`, { relation: v.relation, seeLocation: v.seeLocation, until: day(v.until) })).code)} />}</Card>
    <Card title="Their record"><div className="row"><Act run={async () => { const x = await api('GET', `/children/${c.id}/export`), a = document.createElement('a'), u = URL.createObjectURL(new Blob([JSON.stringify(x, null, 2)], { type: 'application/json' })); a.href = u; a.download = 'child-record.json'; a.click(); setTimeout(() => URL.revokeObjectURL(u), 10000); }}>Download a copy</Act></div>
      <h3>Erase for good</h3><p>Removes {c.name} and everything about them for the whole family. This cannot be undone. A report made only to a school stays with that school.</p><Form submit="Erase this record" fields={[{ name: 'confirmName', label: `Type “${c.name}” to confirm` }]} onSubmit={async (v) => { await api('DELETE', `/children/${c.id}`, v); await refresh(); nav('/'); }} /></Card>
  </>}</Load></Page>;
}
export function History() {
  const c = useKid();
  return <Page title="History" lead={`Who opened or changed something about ${c.name}.`}><Card><HistoryPages path={`/children/${c.id}/history`} size={50} /></Card></Page>;
}
/** Newest first, a page at a time. */
export function HistoryPages({ path, size }: { path: string; size: number }) {
  const r = useLoad<any[]>(path), [more, setMore] = useState<any[]>([]), [end, setEnd] = useState(false);
  return <Load of={r}>{(l) => { const all = [...l, ...more]; return <><HistoryList l={all} />{l.length === size && !end && <Act className="btn small" run={async () => { const next = await api<any[]>('GET', `${path}?before=${all.at(-1).id}`); setMore([...more, ...next]); if (next.length < size) setEnd(true); }}>Show older</Act>}</>; }}</Load>;
}
export const HistoryList = ({ l }: { l: any[] }) => l.length ? <ul className="list">{l.map((h) => <li key={h.id}><div><b>{h.who_name}</b> {h.action.replace(/[._]/g, ' ')}{h.child ? ` (${h.child})` : ''}{h.detail ? <span>, {h.detail}</span> : ''}</div><time>{when(h.at)}</time></li>)}</ul> : <Empty>Nothing yet.</Empty>;
export const GuardianOnly = ({ children }: { children: React.ReactNode }) => { const c = useKid(); return c?.access === 'guardian' ? <>{children}</> : <Navigate to={c ? `/children/${c.id}` : '/'} replace />; };
