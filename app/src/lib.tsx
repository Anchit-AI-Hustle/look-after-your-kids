import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';

// ---- server -----------------------------------------------------------------------------------------------------
export class ApiError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
/** Codes for school-only reports live in memory only: closing or reloading the page forgets them. */
export const reportCodes = new globalThis.Map<string, string>();
export async function api<T = any>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api' + path, { method, headers: { 'x-layk': '1', ...(reportCodes.size && path.startsWith('/reports/') ? { 'x-report-code': reportCodes.get(path.split('/')[2]) ?? '' } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  } catch { throw new ApiError(0, 'offline', 'No connection. Check your internet and try again.'); }
  const data: any = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && data?.error?.code === 'signed_out') window.dispatchEvent(new Event('signed-out'));
    throw new ApiError(res.status, data?.error?.code ?? 'server_error', data?.error?.message ?? 'Something went wrong. Please try again.');
  }
  return data as T;
}
/** The password never leaves this device. Only this slow, one-way result is sent. */
export async function stretch(email: string, password: string) {
  const enc = new TextEncoder(), k = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 600_000, salt: enc.encode('layk:' + email.trim().toLowerCase()) }, k, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Loads from the server, keeps the last good answer if a refresh fails, and stops asking while the page is hidden. */
export function useLoad<T = any>(path: string | null, everyMs?: number) {
  const [s, set] = useState<{ path: string | null; data?: T; error?: ApiError }>({ path: null });
  const latest = useRef(path); latest.current = path;
  const reload = useCallback(async () => {
    if (!path) return;
    try { const data = await api<T>('GET', path); if (latest.current === path) set({ path, data }); }
    catch (e) { if (latest.current === path) set((p) => ({ path, data: p.path === path ? p.data : undefined, error: e as ApiError })); }
  }, [path]);
  useEffect(() => {
    void reload();
    if (!everyMs) return;
    const tick = () => { if (!document.hidden) void reload(); };
    const t = setInterval(tick, everyMs); document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, [reload, everyMs]);
  const fresh = s.path === path;
  return { data: fresh ? s.data : undefined, error: fresh ? s.error : undefined, reload };
}

// ---- who is signed in -------------------------------------------------------------------------------------------
export interface Kid { id: string; name: string; birth_year: number; family_id: string; access: 'guardian' | 'caregiver'; see_location: number }
export interface Note { id: string; kind: 'announcement' | 'guidance'; audience: string; title: string; body: string; url: string | null }
export interface Me {
  actor: null | { kind: 'child'; id: string; name: string } | { kind: 'adult'; id: string; name: string; mfa: boolean; platformAdmin: boolean };
  features: { liveLocation: boolean; evidence: boolean; vision: boolean; outsideAlerts: boolean; places: boolean; room: boolean };
  modulesOff?: string[]; notices?: Note[];
  families: { id: string; name: string; is_owner: number; relation: string }[]; children: Kid[]; schools: { id: string; name: string; city: string; status: string; roles: string[] }[];
}
export const MeContext = createContext<{ me: Me; refresh: () => Promise<void> }>(null!);
export const useMe = () => useContext(MeContext);

// ---- messages to the person -------------------------------------------------------------------------------------
const say = (text: string, bad = false) => window.dispatchEvent(new CustomEvent('say', { detail: { text, bad } }));
export { say };
export function Toasts() {
  const [m, set] = useState<{ text: string; bad: boolean } | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const on = (e: Event) => { set((e as CustomEvent).detail); clearTimeout(t); t = setTimeout(() => set(null), 6000); };
    window.addEventListener('say', on); return () => { window.removeEventListener('say', on); clearTimeout(t); };
  }, []);
  return <div className="toasts" role="status" aria-live="polite">{m && <div className={m.bad ? 'toast bad' : 'toast'}>{m.text}</div>}</div>;
}

// ---- small parts ------------------------------------------------------------------------------------------------
export const when = (t: number) => {
  const d = new Date(t), same = d.toDateString() === new Date().toDateString();
  return same ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
};
export const ago = (t: number, now = Date.now()) => { const m = Math.max(0, Math.round((now - t) / 60000)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} days ago`; };
export const words = (s: string) => { const t = s.replace(/_/g, ' '); return t[0].toUpperCase() + t.slice(1); };

export function Page({ title, lead, action, children }: { title: string; lead?: ReactNode; action?: ReactNode; children?: ReactNode }) {
  useEffect(() => { document.title = `${title} · Look After Your Kids`; }, [title]);
  return <><header className="page-head"><div><h1>{title}</h1>{lead && <p className="lead">{lead}</p>}</div>{action}</header>{children}</>;
}
export function Card({ title, note, action, children, tone }: { title?: ReactNode; note?: ReactNode; action?: ReactNode; children?: ReactNode; tone?: 'red' | 'amber' | 'plain' }) {
  return <section className={'card ' + (tone ?? '')}>{(title || action) && <div className="card-head">{title && <h2>{title}</h2>}{action}</div>}{note && <p className="note">{note}</p>}{children}</section>;
}
export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;
export const Tag = ({ children, tone = '' }: { children: ReactNode; tone?: '' | 'red' | 'amber' | 'green' | 'blue' }) => <span className={'tag ' + tone}>{children}</span>;
export const Notice = ({ children, tone = 'blue' }: { children: ReactNode; tone?: 'blue' | 'amber' | 'red' }) => <div className={'notice ' + tone}>{children}</div>;
export function Load<T>({ of, children }: { of: { data?: T; error?: ApiError; reload: () => void }; children: (d: T) => ReactNode }) {
  if (of.data !== undefined) return <>{of.error?.code === 'offline' && <Notice tone="amber">No connection. This is what we last knew.</Notice>}{children(of.data)}</>;
  if (of.error) return <Notice tone="amber">{of.error.message} <button className="link" onClick={of.reload}>Try again</button></Notice>;
  return <p className="loading" role="status">Loading…</p>;
}

/** A button that waits for the server, cannot be pressed twice, and always says what went wrong. */
export function Act({ run, done, children, className = 'btn', confirm, label }: { run: () => Promise<unknown>; done?: string; children: ReactNode; className?: string; confirm?: string; label?: string }) {
  const [busy, setBusy] = useState(false), [asking, setAsking] = useState(false);
  const go = async () => {
    setAsking(false); setBusy(true);
    try { await run(); if (done) say(done); } catch (e) { say((e as Error).message, true); } finally { setBusy(false); }
  };
  return <><button type="button" className={className} disabled={busy} aria-label={label} onClick={() => (confirm ? setAsking(true) : void go())}>{children}</button>
    {asking && <Dialog title="Are you sure?" onClose={() => setAsking(false)}><p>{confirm}</p><div className="row"><button className="btn danger" onClick={go}>Yes, go ahead</button><button className="btn quiet" onClick={() => setAsking(false)}>Cancel</button></div></Dialog>}</>;
}
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} aria-labelledby={id} onClose={onClose} onCancel={onClose}><h2 id={id}>{title}</h2>{children}</dialog>;
}

/** Written by the administrator. Announcements can be put away on this device; guidance stays. */
export function Notices({ kind, audience }: { kind: Note['kind']; audience?: string }) {
  const { me } = useMe(), [gone, setGone] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('notices-gone') ?? '[]'); } catch { return []; } });
  const list = (me.notices ?? []).filter((n) => n.kind === kind && !gone.includes(n.id) && (!audience || n.audience === audience || n.audience === 'everyone'));
  const hide = (id: string) => { const g = [...gone, id].slice(-50); setGone(g); try { localStorage.setItem('notices-gone', JSON.stringify(g)); } catch { /* it will show again next time */ } };
  if (!list.length) return null;
  const item = (n: Note) => <><p className="pre">{n.body}</p>{n.url && <p><a href={n.url} target="_blank" rel="noreferrer">Read more at {new URL(n.url).host}</a></p>}</>;
  return kind === 'guidance' ? <Card title="Guidance">{list.map((n) => <details key={n.id}><summary>{n.title}</summary><div className="stack">{item(n)}</div></details>)}</Card>
    : <>{list.map((n) => <div className="notice stack" key={n.id}><b>{n.title}</b>{item(n)}<button className="btn small quiet" onClick={() => hide(n.id)} aria-label={`Got it: ${n.title}`}>Got it</button></div>)}</>;
}

type Opt = readonly [value: string, label: string];
export interface F { name: string; label: string; type?: 'text' | 'email' | 'password' | 'tel' | 'number' | 'time' | 'date' | 'area' | 'select' | 'check'; options?: readonly Opt[]; hint?: string; value?: string | number | boolean; optional?: boolean; auto?: string; min?: number; max?: number; step?: number }
/** Labelled fields, one submit, server errors shown next to the button and read out. Values arrive as text, numbers or true/false by field type. */
export function Form({ fields, submit, onSubmit, reset = true, done, children, wide }: { fields: F[]; submit: string; onSubmit: (v: any) => Promise<unknown>; reset?: boolean; done?: string; children?: ReactNode; wide?: boolean }) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), id = useId();
  return <form className={wide ? 'form wide' : 'form'} onSubmit={async (e) => {
    e.preventDefault(); const form = e.currentTarget, d = new FormData(form), v: any = {};
    for (const f of fields) v[f.name] = f.type === 'check' ? d.get(f.name) === 'on' : f.type === 'number' ? (d.get(f.name) === '' ? null : Number(d.get(f.name))) : String(d.get(f.name) ?? '');
    setBusy(true); setError('');
    try { await onSubmit(v); if (reset) form.reset(); if (done) say(done); } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  }}>
    {fields.map((f) => {
      const fid = id + f.name, hint = f.hint ? fid + 'h' : undefined, base = { id: fid, name: f.name, 'aria-describedby': hint };
      if (f.type === 'check') return <div className="check" key={f.name}><input type="checkbox" {...base} defaultChecked={!!f.value} /><label htmlFor={fid}>{f.label}{f.hint && <small id={hint}>{f.hint}</small>}</label></div>;
      return <div className="field" key={f.name}><label htmlFor={fid}>{f.label}{f.optional && <span className="opt"> (optional)</span>}</label>{f.hint && <small id={hint}>{f.hint}</small>}
        {f.type === 'area' ? <textarea {...base} rows={4} required={!f.optional} defaultValue={f.value as string} maxLength={4000} />
          : f.type === 'select' ? <select {...base} defaultValue={f.value as string}>{f.options!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          : <input {...base} type={f.type ?? 'text'} required={!f.optional} defaultValue={f.value as string} autoComplete={f.auto ?? 'off'} min={f.min} max={f.max} step={f.step} minLength={f.type === 'password' && f.auto === 'new-password' ? 10 : undefined} />}</div>;
    })}
    {children}
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="btn primary" disabled={busy}>{busy ? 'Please wait…' : submit}</button>
  </form>;
}
/** A code someone has to read out or pass on. Shown once. */
export function CodeBox({ code, children }: { code: string; children?: ReactNode }) {
  return <div className="codebox"><output>{code.length === 8 ? code.slice(0, 4) + ' ' + code.slice(4) : code}</output><button type="button" className="btn small" onClick={() => navigator.clipboard.writeText(code).then(() => say('Copied'), () => say('Could not copy. Please write it down.', true))}>Copy</button>{children && <p>{children}</p>}</div>;
}
