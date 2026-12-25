import { useParams } from 'react-router';
import { Act, api, Card, Empty, Form, Load, Notice, Page, say, Tag, useLoad, useMe, when, words } from '../lib';

const toBase64 = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(f); });
export const statusTag = (s: string) => <Tag tone={s === 'resolved' ? 'green' : s === 'new' ? 'amber' : 'blue'}>{s === 'new' ? 'New' : s === 'resolved' ? 'Closed' : 'In progress'}</Tag>;
export function ReportPage() {
  const { id } = useParams(), { me } = useMe(), r = useLoad(`/reports/${id}`), kid = me.actor?.kind === 'child';
  return <Load of={r}>{(d) => {
    const owns = d.side === 'school' || (d.side === 'family' && d.audience === 'family');
    return <Page title={words(d.category)} lead={kid ? 'You told us about this.' : <>About {d.child}. Sent {when(d.createdAt)} by {d.by === 'child' ? 'the child' : d.by === 'school' ? 'school staff' : 'a guardian'}.</>} action={statusTag(d.status)}>
      {d.dangerNow && d.status !== 'resolved' && <Notice tone="red">They said there was danger right then. If there still is, call 112.</Notice>}
      {d.side === 'school' && d.audience === 'school' && <Notice tone="amber"><b>Keep this inside the safeguarding team.</b> They chose not to tell their family here. Do not mention it to guardians until you have thought about whether that is safe, and follow your school’s child protection policy.</Notice>}
      {d.side === 'family' && d.by === 'child' && <Notice>Thank them for telling you. Listen first, do not promise to keep it secret, and do not confront anyone before you have a plan.</Notice>}
      <Card title="What happened"><p className="pre">{d.text}</p></Card>
      {owns && <Card title="Manage this"><div className="row">
        {d.side === 'school' && <label className="inline">Assigned to <select value={d.assignedTo ?? ''} onChange={(e) => api('PUT', `/reports/${id}`, { assignedTo: e.target.value || null }).then(r.reload, (x) => say(x.message, true))}><option value="">Nobody yet</option>{d.leads.map((l: any) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}
        {d.status !== 'in_progress' && <Act run={async () => { await api('PUT', `/reports/${id}`, { status: 'in_progress' }); await r.reload(); }}>{d.status === 'resolved' ? 'Open again' : 'Start working on it'}</Act>}
        {d.status !== 'resolved' && <Act run={async () => { await api('PUT', `/reports/${id}`, { status: 'resolved' }); await r.reload(); }} confirm="Close this only when the child is safe and knows what happened next.">Close it</Act>}
      </div></Card>}
      <Card title="Progress">{d.updates.length ? <ol className="timeline">{d.updates.map((u: any) => <li key={u.id}><b>{u.who}</b> <time>{when(u.at)}</time>{!u.shared && <Tag tone="amber">Team only</Tag>}<p className="pre">{u.text}</p></li>)}</ol> : <Empty>{kid ? 'Replies will show here.' : 'Nothing added yet.'}</Empty>}
        <Form submit="Add" fields={[{ name: 'text', label: kid ? 'Add something' : 'Add a note or reply', type: 'area' }, ...(d.side === 'school' ? [{ name: 'shared', label: 'Show this to the person who reported it', type: 'check' as const, hint: 'Leave off for notes that stay in the safeguarding team.' }] : [])]} onSubmit={async (v) => { await api('POST', `/reports/${id}/updates`, v); await r.reload(); }} /></Card>
      <Card title="Pictures and files">{d.evidence.length ? <ul className="list">{d.evidence.map((e: any) => <li key={e.id}><span>{e.name}</span><Act className="btn small" run={async () => {
        const f = await api('GET', `/reports/${id}/evidence/${e.id}`), url = URL.createObjectURL(new Blob([Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))], { type: f.mime })), a = document.createElement('a');
        a.href = url; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
      }}>Download</Act></li>)}</ul> : <Empty>None.</Empty>}
        {me.features.evidence ? <label className="field"><span>Add a picture or PDF, under 700 KB</span><input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={async (e) => {
          const el = e.currentTarget, f = el.files?.[0]; if (!f) return;
          try { if (f.size > 700_000) throw new Error('That file is over 700 KB. Try a screenshot of the important part.'); await api('POST', `/reports/${id}/evidence`, { name: f.name, mime: f.type, base64: await toBase64(f) }); say('Added'); await r.reload(); } catch (x) { say((x as Error).message, true); } finally { el.value = ''; }
        }} /></label> : <p className="note">Adding pictures is built but switched off until the owner of this service approves it. Describe what you have in words for now.</p>}</Card>
    </Page>;
  }}</Load>;
}
