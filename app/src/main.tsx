import '@fontsource-variable/atkinson-hyperlegible-next';
import './app.css';
import { Component, lazy, StrictMode, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import { Bell, Menu, X } from 'lucide-react';
import { api, ApiError, Load, MeContext, Toasts, useLoad, useMe, type Me } from './lib';
import * as Pub from './pages/public';
import * as P from './pages/parent';
import * as S from './pages/shared';
import { ReportPage } from './pages/report';
const Child = lazy(() => import('./pages/child')), Disconnected = lazy(() => import('./pages/child').then((m) => ({ default: m.Disconnected })));
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } } };
/** A child's phone opens its SOS page at once from what it last knew, then checks with the server. */
const lastChild = (): Me | null => { try { const k = JSON.parse(store.get('child-home') ?? 'null'); return k && { actor: { kind: 'child', id: k.id ?? '', name: k.name }, features: { liveLocation: false, evidence: false, vision: false, outsideAlerts: false, places: false, room: false }, families: [], children: [], schools: [] }; } catch { return null; } };
const school = <K extends keyof typeof import('./pages/school')>(k: K) => lazy(() => import('./pages/school').then((m) => ({ default: m[k] as () => ReactNode })));
const Sch = { Overview: school('SchoolOverview'), Students: school('Students'), Student: school('Student'), Messages: school('Messages'), Transport: school('Transport'), Crew: school('Crew'), Attendance: school('Attendance'), Pickup: school('Pickup'), Cases: school('Cases'), Emergency: school('Emergency'), Reports: school('SafetyReports'), People: school('People'), Audit: school('Audit'), Register: school('RegisterSchool') };

const admin = <K extends keyof typeof import('./pages/admin')>(k: K) => lazy(() => import('./pages/admin').then((m) => ({ default: m[k] as () => ReactNode })));
const Adm = { Gate: admin('AdminGate'), Summary: admin('Summary'), Schools: admin('Schools'), Content: admin('Content'), Modules: admin('Modules'), Log: admin('Log') };
const Room = lazy(() => import('./pages/room'));
const MODULE_OF: Record<string, string> = { wellbeing: 'wellbeing', digital: 'digital', messages: 'messages' };

const CHILD: [string, string, boolean][] = [['', 'About', false], ['journeys', 'Live location', false], ['school', 'School', true], ['transport', 'School transport', true], ['zones', 'Safe zones', true], ['alerts', 'Safety alerts', true], ['reports', 'Bullying and abuse reports', true], ['digital', 'Digital safety', true], ['wellbeing', 'Wellbeing', true], ['contacts', 'Emergency contacts', true], ['permissions', 'Permissions', true], ['history', 'History', true]];
const SCHOOL: [string, string, string[]][] = [['', 'School overview', []], ['students', 'Student management', []], ['messages', 'Parent communication', ['admin', 'teacher']], ['attendance', 'Attendance', ['admin', 'teacher']], ['pickup', 'Pickup and drop-off', []], ['transport', 'Transport management', ['admin', 'transport']], ['crew', 'Drivers and attendants', ['admin', 'transport']], ['emergency', 'Emergency centre', ['admin', 'safeguarding']], ['cases', 'Safeguarding cases', ['safeguarding']], ['reports', 'Safety reports', []], ['people', 'Access permissions', ['admin']], ['audit', 'Audit logs', ['admin']]];

function Frame() {
  const { me } = useMe(), loc = useLocation(), nav = useNavigate(), pulse = useLoad<{ unread: number; urgent: any[] }>('/pulse', 10000), [open, setOpen] = useState(false), main = useRef<HTMLElement>(null), first = useRef(true);
  const sid = loc.pathname.match(/^\/school\/([^/]+)/)?.[1], cid = loc.pathname.match(/^\/children\/([^/]+)/)?.[1], [lastKid, setLastKid] = useState('');
  const kid = me.children.find((c) => c.id === (cid ?? lastKid)) ?? me.children[0], sc = me.schools.find((s) => s.id === sid) ?? (!me.families.length && !me.children.length ? me.schools[0] : undefined), section = cid ? loc.pathname.split('/')[3] ?? '' : '';
  useEffect(() => { if (cid) setLastKid(cid); }, [cid]);
  useEffect(() => { setOpen(false); if (first.current) { first.current = false; return; } window.scrollTo(0, 0); main.current?.focus({ preventScroll: true }); }, [loc.pathname]);
  useEffect(() => { const f = () => void pulse.reload(); window.addEventListener('refresh-pulse', f); return () => window.removeEventListener('refresh-pulse', f); }, [pulse.reload]);
  const off = (p: string) => !!me.modulesOff?.includes(MODULE_OF[p]);
  const urgent = pulse.data?.urgent ?? [], unread = pulse.data?.unread ?? 0;
  return <div className={'frame' + (open ? ' open' : '')}>
    <a className="skip" href="#main">Skip to the page</a>
    <header className="top"><button className="icon" aria-expanded={open} aria-controls="menu" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button><Pub.Brand /><Link className="icon bell" to="/notifications" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}><Bell />{unread > 0 && <b>{unread > 99 ? '99+' : unread}</b>}</Link></header>
    <nav id="menu" aria-label="Main">
      {sc ? <><p className="group">{sc.name}</p>{(sc.status === 'verified' ? SCHOOL : SCHOOL.slice(0, 1)).filter(([p, , r]) => (!r.length || sc.roles.some((x) => r.includes(x))) && !off(p)).map(([p, l]) => <NavLink key={p} end={!p} to={`/school/${sc.id}${p && '/' + p}`}>{l}</NavLink>)}</>
        : <><p className="group">Family</p><NavLink end to="/">Overview</NavLink><NavLink end to="/children">Children</NavLink><NavLink to="/family">Family</NavLink><NavLink to="/emergencies">Emergency SOS</NavLink>
          {kid && <><label className="group" htmlFor="kid">About</label><select id="kid" value={kid.id} onChange={(e) => nav(`/children/${e.target.value}/${section}`)}>{me.children.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>{CHILD.filter(([p, , g]) => (!g || kid.access === 'guardian') && !off(p)).map(([p, l]) => <NavLink key={p} end to={`/children/${kid.id}${p && '/' + p}`}>{p ? l : `About ${kid.name}`}</NavLink>)}</>}</>}
      <p className="group">You</p>{sc && (me.families.length > 0 || me.children.length > 0) && <NavLink end to="/">My family</NavLink>}{me.schools.filter((s) => s.id !== sc?.id).map((s) => <NavLink key={s.id} to={`/school/${s.id}`}>{s.name}</NavLink>)}<NavLink to="/join">Accept an invitation</NavLink>{me.actor?.kind === 'adult' && me.actor.platformAdmin && <NavLink to="/platform">Admin panel</NavLink>}<NavLink to="/settings">Settings</NavLink>
    </nav>
    <main id="main" ref={main} tabIndex={-1}>
      <div aria-live="assertive">{urgent.map((u) => loc.pathname !== `/incidents/${u.id}` && <Link key={u.id} className={'urgent ' + u.status} to={`/incidents/${u.id}`}><b>{u.kind === 'sos' ? `SOS from ${u.child_name}` : u.kind === 'missing' ? `${u.child_name} is missing` : `Bus emergency: ${u.child_name}`}</b><span>{u.status === 'open' ? 'Nobody has answered yet. Open now' : 'Being dealt with. Open'}</span></Link>)}</div>
      {pulse.error?.code === 'offline' && <p className="notice amber">No connection. New emergencies will not show until you are back online.</p>}
      <Suspense fallback={<p className="loading">Loading…</p>}><Outlet /></Suspense>
    </main></div>;
}
const Home = () => { const { me } = useMe(); return !me.families.length && !me.children.length && me.schools.length ? <Navigate to={`/school/${me.schools[0].id}`} replace /> : <P.Overview />; };
const KidGate = () => P.useKid() ? <Outlet /> : <NotHere />;
const SchoolGate = () => { const { schoolId } = useParams(), { me } = useMe(); return me.schools.some((s) => s.id === schoolId) ? <Outlet /> : <NotHere />; };
const NotHere = () => <><h1>We could not find that page</h1><p>It may have been removed, or you may not have access to it.</p><Link className="btn" to="/">Go to the overview</Link></>;
const NeedSignIn = () => { const l = useLocation(); return <Navigate to={`/sign-in?next=${encodeURIComponent(l.pathname + l.search)}`} replace />; };
const JoinOut = () => { const l = useLocation(); return <Navigate to={'/sign-up' + l.search} replace />; };

function App() {
  const [me, setMe] = useState<Me | null>(lastChild), [gone, setGone] = useState(() => store.get('child-gone') === '1'), [error, setError] = useState<ApiError>();
  const refresh = useCallback(async () => {
    try {
      const m = await api<Me>('GET', '/me');
      if (!m.actor && store.get('child-home')) { store.set('child-gone', '1'); setGone(true); }
      if (m.actor) { store.set('child-gone', null); setGone(false); }
      if (m.actor?.kind !== 'child') store.set('child-home', null);
      setMe(m); setError(undefined);
    } catch (e) { if (!lastChild()) setError(e as ApiError); }
  }, []);
  useEffect(() => { void refresh(); const out = () => void refresh(); window.addEventListener('signed-out', out); return () => window.removeEventListener('signed-out', out); }, [refresh]);
  if (!me) return <main className="narrow"><Load of={{ data: undefined, error, reload: refresh }}>{() => null}</Load></main>;
  const a = me.actor;
  if (gone && !a) return <Suspense fallback={<p className="loading">Loading…</p>}><Disconnected onDone={() => { store.set('child-gone', null); store.set('sos-queue', null); setGone(false); }} /></Suspense>;
  return <MeContext.Provider value={{ me, refresh }}><Suspense fallback={<p className="loading">Loading…</p>}>{a?.kind === 'child' ? <Child /> : <Routes>
    <Route path="/privacy" element={<Pub.Privacy />} />
    {!a ? <><Route path="/" element={<Pub.Landing />} /><Route path="/sign-in" element={<Pub.SignIn />} /><Route path="/sign-up" element={<Pub.SignUp />} /><Route path="/recover" element={<Pub.Recover />} /><Route path="/pair" element={<Pub.Pair />} /><Route path="/join" element={<JoinOut />} /><Route path="*" element={<NeedSignIn />} /></>
      : <Route element={<Frame />}><Route path="/" element={<Home />} /><Route path="/children" element={<P.Children />} /><Route path="/family" element={<P.Family />} /><Route path="/room/:childId" element={<Room />} /><Route path="/emergencies" element={<P.Emergencies />} /><Route path="/incidents/:id" element={<S.Incident />} /><Route path="/reports/:id" element={<ReportPage />} /><Route path="/notifications" element={<Notes />} /><Route path="/settings" element={<S.Settings />} /><Route path="/join" element={<Pub.Join />} /><Route path="/platform" element={<Adm.Gate />}><Route index element={<Adm.Summary />} /><Route path="schools" element={<Adm.Schools />} /><Route path="content" element={<Adm.Content />} /><Route path="modules" element={<Adm.Modules />} /><Route path="log" element={<Adm.Log />} /></Route><Route path="/register-school" element={<Sch.Register />} />
        <Route path="/children/:childId" element={<KidGate />}><Route index element={<P.ChildHome />} /><Route path="journeys" element={<P.Journeys />} />{([['school', P.School], ['transport', P.Transport], ['zones', P.Zones], ['alerts', P.Alerts], ['reports', P.Reports], ['digital', P.Digital], ['wellbeing', P.Wellbeing], ['contacts', P.Contacts], ['permissions', P.Permissions], ['devices', P.Permissions], ['history', P.History]] as const).map(([p, C]) => <Route key={p} path={p} element={<P.GuardianOnly><C /></P.GuardianOnly>} />)}</Route>
        <Route path="/school/:schoolId" element={<SchoolGate />}><Route index element={<Sch.Overview />} /><Route path="students" element={<Sch.Students />} /><Route path="students/:childId" element={<Sch.Student />} /><Route path="messages" element={<Sch.Messages />} /><Route path="transport" element={<Sch.Transport />} /><Route path="crew" element={<Sch.Crew />} /><Route path="attendance" element={<Sch.Attendance />} /><Route path="pickup" element={<Sch.Pickup />} /><Route path="cases" element={<Sch.Cases />} /><Route path="emergency" element={<Sch.Emergency />} /><Route path="reports" element={<Sch.Reports />} /><Route path="people" element={<Sch.People />} /><Route path="audit" element={<Sch.Audit />} /></Route>
        {['/sign-in', '/sign-up', '/recover', '/pair'].map((p) => <Route key={p} path={p} element={<Pub.AfterAuth />} />)}<Route path="*" element={<NotHere />} /></Route>}
  </Routes>}</Suspense><Toasts /></MeContext.Provider>;
}
const Notes = () => <S.Notifications onRead={() => window.dispatchEvent(new Event('refresh-pulse'))} />;
class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() { return this.state.broken ? <main className="narrow"><h1>This page stopped working</h1><p>If you need help now, call <a href="tel:112">112</a> or Childline on <a href="tel:1098">1098</a>.</p><button className="btn primary" onClick={() => location.assign('/')}>Start again</button></main> : this.props.children; }
}
createRoot(document.getElementById('root')!).render(<StrictMode><Guard><BrowserRouter><App /></BrowserRouter></Guard></StrictMode>);
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then(async () => {
  // The first visit loads its files before the worker is in charge. Ask for them once more, so they are all kept for a day without signal.
  await new Promise((ok) => setTimeout(ok, 1500));
  if (!navigator.serviceWorker.controller) return;
  for (const e of performance.getEntriesByType('resource')) if (new URL(e.name).pathname.startsWith('/assets/')) void fetch(e.name).catch(() => {});
}).catch(() => {});
