import { useState } from 'react';
import { Link, NavLink, Outlet, useOutletContext } from 'react-router';
import { Act, api, Card, Empty, Form, Load, Notice, Page, Tag, useLoad, useMe, when, words, type F } from '../lib';

type Panel = { d: any; reload: () => Promise<void> };
const usePanel = () => useOutletContext<Panel>();
export function AdminGate() {
  const { me, refresh } = useMe(), a = me.actor?.kind === 'adult' ? me.actor : null, r = useLoad(a?.platformAdmin && a.mfa ? '/platform/panel' : null, 30000);
  if (!a?.platformAdmin) return <Page title="Admin panel" lead="For the authority that runs this service."><Card title="Become an administrator"><Form submit="Continue" fields={[{ name: 'code', label: 'Administrator code', type: 'password' }]} onSubmit={async (v) => { await api('POST', '/platform/claim', v); await refresh(); }} /></Card></Page>;
  if (!a.mfa) return <Page title="Admin panel"><Notice tone="amber">Turn on two-step sign-in in <Link to="/settings">Settings</Link> first. Administrators cannot work without it.</Notice></Page>;
  return <><nav className="tabs" aria-label="Admin panel">{[['', 'Summary'], ['schools', 'Schools'], ['content', 'What users see'], ['modules', 'Modules'], ['log', 'Admin log']].map(([p, l]) => <NavLink key={p} end to={`/platform${p && '/' + p}`}>{l}</NavLink>)}</nav><Load of={r}>{(d) => <Outlet context={{ d, reload: r.reload } satisfies Panel} />}</Load></>;
}
export function Summary() {
  const { d } = usePanel(), t = d.totals;
  return <Page title="Admin panel" lead="You decide which schools may join and what people are shown. No page here opens a child’s, family’s or case record.">
    {t.waiting > 0 && <Notice tone="amber">{t.waiting} {t.waiting === 1 ? 'school is' : 'schools are'} waiting to be checked. <Link to="/platform/schools">Check now</Link></Notice>}
    {t.unanswered > 0 && <Notice tone="red">{t.unanswered} {t.unanswered === 1 ? 'emergency has' : 'emergencies have'} had no answer after two reminders. You cannot see whose, but it may mean families are not getting alerts.</Notice>}
    <dl className="counts">{[['Families', t.families], ['Children', t.children], ['Verified schools', t.schools], ['Schools waiting', t.waiting], ['Open emergencies', t.openEmergencies]].map(([l, n]) => <div key={l}><dt>{l}</dt><dd>{n}</dd></div>)}</dl>
    <Card title="Features that need the owner’s approval" note="These touch sensitive information, so they are changed in the service’s settings and not from this page."><ul className="list">{[['Live location during trips and SOS', d.switches.liveLocation], ['Pictures and files on reports', d.switches.evidence], ['Events from authorised school cameras', d.switches.vision]].map(([l, on]) => <li key={l as string}><b>{l}</b><Tag tone={on ? 'green' : ''}>{on ? 'On' : 'Off'}</Tag></li>)}</ul></Card></Page>;
}
export function Schools() {
  const r = useLoad<any[]>('/platform/schools');
  return <Page title="Schools" lead="Check each one yourself before you approve it. Approval lets its staff see children whose families link to it."><Load of={r}>{(l) => l.length ? <>{l.map((s) => <Card key={s.id} title={s.name} action={<Tag tone={s.status === 'verified' ? 'green' : s.status === 'pending' ? 'amber' : 'red'}>{words(s.status)}</Tag>} note={`${s.city}. Registered by ${s.contact ?? 'someone who left'}, ${when(s.created_at)}.`}>
    <Form submit={s.status === 'verified' ? 'Suspend' : 'Verify'} fields={[{ name: 'checked', label: s.status === 'verified' ? 'Why are you suspending it?' : 'How did you check it?', hint: s.status === 'verified' ? 'Staff lose access to children’s records at once.' : 'For example: called the number on the school’s own website and spoke to the principal.' }]} onSubmit={async (v) => { await api('POST', `/platform/schools/${s.id}`, { status: s.status === 'verified' ? 'suspended' : 'verified', ...v }); await r.reload(); }} /></Card>)}</> : <Card><Empty>No schools have registered yet.</Empty></Card>}</Load></Page>;
}
const WHO = [['everyone', 'Everyone'], ['families', 'Parents, guardians and caregivers'], ['children', 'Children'], ['schools', 'School staff']] as const;
const fields = (n?: any): F[] => [{ name: 'kind', label: 'Type', type: 'select', value: n?.kind, options: [['announcement', 'Announcement: at the top of their first page'], ['guidance', 'Guidance: stays in a list they can open']] }, { name: 'audience', label: 'Who sees it', type: 'select', value: n?.audience, options: WHO }, { name: 'title', label: 'Title', value: n?.title }, { name: 'body', label: 'Text', type: 'area', value: n?.body, hint: 'Short and plain. For children, write as you would speak to an eight-year-old.' }, { name: 'url', label: 'Link', optional: true, value: n?.url ?? '', hint: 'A full https:// address.' }, { name: 'live', label: 'Show it to people now', type: 'check', value: n ? !!n.live : false }];
export function Content() {
  const { d, reload } = usePanel(), { refresh } = useMe(), [edit, setEdit] = useState(''), after = async () => { await reload(); await refresh(); };
  return <Page title="What users see" lead="Announcements and safety guidance, shown inside the app to the people you choose.">
    <Card title="Notices">{d.notices.length ? <ul className="list">{d.notices.map((n: any) => <li key={n.id}>{edit === n.id ? <div className="grow"><Form submit="Save" done="Saved" fields={fields(n)} onSubmit={async (v) => { await api('PUT', `/platform/notices/${n.id}`, v); setEdit(''); await after(); }} /><button className="link" onClick={() => setEdit('')}>Cancel</button></div>
      : <><div><b>{n.title}</b> <Tag tone={n.live ? 'green' : ''}>{n.live ? 'Showing' : 'Hidden'}</Tag><br /><span>{words(n.kind)} for {WHO.find(([k]) => k === n.audience)![1].toLowerCase()}</span></div><div className="row"><Act className="btn small" label={`${n.live ? 'Hide' : 'Show'} ${n.title}`} run={async () => { await api('PUT', `/platform/notices/${n.id}`, { live: !n.live }); await after(); }}>{n.live ? 'Hide' : 'Show'}</Act><button className="btn small" aria-label={`Edit ${n.title}`} onClick={() => setEdit(n.id)}>Edit</button><Act className="btn small quiet" label={`Delete ${n.title}`} confirm={`Delete “${n.title}”?`} run={async () => { await api('DELETE', `/platform/notices/${n.id}`); await after(); }}>Delete</Act></div></>}</li>)}</ul> : <Empty>Nothing written yet.</Empty>}</Card>
    <Card title="Write a notice"><Form submit="Save notice" done="Saved" fields={fields()} onSubmit={async (v) => { await api('POST', '/platform/notices', v); await after(); }} /></Card></Page>;
}
const ABOUT: Record<string, [string, string]> = { wellbeing: ['Wellbeing check-ins', 'Children’s private notes and moods'], digital: ['Digital safety', 'Lessons and the link checker'], care: ['Daily care', 'Meals, sleep and medicine routines'], messages: ['School messages', 'Conversations between families and schools'] };
export function Modules() {
  const { d, reload } = usePanel(), { refresh } = useMe();
  return <Page title="Modules" lead="Switch an optional part off for everyone, for example while it is being reviewed. Nothing is deleted."><Card><ul className="list">{d.modules.map((m: any) => <li key={m.module}><div><b>{ABOUT[m.module][0]}</b> <Tag tone={m.on ? 'green' : 'amber'}>{m.on ? 'On' : 'Off'}</Tag><br /><span>{m.on ? ABOUT[m.module][1] : `Off: ${m.reason}`}</span></div>
    {m.on ? <details><summary>Switch off</summary><Form submit={`Switch off ${ABOUT[m.module][0].toLowerCase()}`} fields={[{ name: 'reason', label: 'Reason, for the record' }]} onSubmit={async (v) => { await api('PUT', `/platform/modules/${m.module}`, { on: false, ...v }); await reload(); await refresh(); }} /></details> : <Act className="btn small" label={`Switch on ${ABOUT[m.module][0]}`} run={async () => { await api('PUT', `/platform/modules/${m.module}`, { on: true }); await reload(); await refresh(); }}>Switch on</Act>}</li>)}</ul></Card>
    <Notice>SOS, trips, reports, emergency contacts, permissions and history are always on. Nobody can take them away from a family, including you.</Notice></Page>;
}
export function Log() {
  const { d } = usePanel();
  return <Page title="Admin log" lead="Everything administrators have done here."><Card>{d.actions.length ? <ul className="list">{d.actions.map((h: any) => <li key={h.id}><div><b>{h.who_name}</b> {h.action.replace('platform.', '').replace(/[._]/g, ' ')}{h.detail && <span>, {h.detail}</span>}</div><time>{when(h.at)}</time></li>)}</ul> : <Empty>Nothing yet.</Empty>}</Card></Page>;
}
