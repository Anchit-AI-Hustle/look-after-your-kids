import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, ApiError, Card, Form, Notice, Page, Tag, useMe } from '../lib';
import { heard, moved, type Level } from '../room-math';
import { Off } from './shared';

const W = 32, H = 24, LIMITS = [['0.04', 'Quiet sounds too'], ['0.08', 'Normal'], ['0.16', 'Only loud sounds']] as const;
interface Ears { stop: () => void; level: () => number; picture: () => Uint8Array | null }
/** Opens the microphone, and the camera only if asked. Everything is measured here and thrown away. */
async function listen(movement: boolean): Promise<Ears> {
  const media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: movement ? { width: 320, height: 240 } : false });
  const audio = new AudioContext(), ear = audio.createAnalyser(), buf = new Float32Array(ear.fftSize = 2048); audio.createMediaStreamSource(new MediaStream(media.getAudioTracks())).connect(ear); await audio.resume();
  const video = document.createElement('video'), ctx = Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d', { willReadFrequently: true })!;
  if (movement) { video.muted = true; video.playsInline = true; video.srcObject = media; await video.play(); }
  return {
    stop: () => { media.getTracks().forEach((t) => t.stop()); void audio.close(); video.srcObject = null; },
    level: () => { if (audio.state !== 'running' || media.getTracks().some((t) => t.readyState !== 'live')) return -1; ear.getFloatTimeDomainData(buf); return Math.sqrt(buf.reduce((a, v) => a + v * v, 0) / buf.length); },
    picture: () => { if (!movement) return null; ctx.drawImage(video, 0, 0, W, H); const d = ctx.getImageData(0, 0, W, H).data; return Uint8Array.from({ length: W * H }, (_, i) => (d[i * 4] + d[i * 4 + 1] * 2 + d[i * 4 + 2]) / 4); },
  };
}

export default function Room() {
  const { childId } = useParams(), { me } = useMe(), kid = me.children.find((c) => c.id === childId), base = `/children/${childId}/room`;
  const [on, setOn] = useState<{ room: string; movement: boolean; limit: number } | null>(null), [level, setLevel] = useState(0), [last, setLast] = useState(''), [trouble, setTrouble] = useState(''), ears = useRef<Ears>(null);
  useEffect(() => {
    if (!on) return;
    let levels: Level[] = [], before: Uint8Array | null = null, moves = 0, alive = true, toldAt = { sound: 0, movement: 0 }, lock: WakeLockSentinel | undefined;
    const keepAwake = async () => { try { if (!document.hidden && (!lock || lock.released)) lock = await navigator.wakeLock?.request('screen'); } catch { /* the page says to keep the screen on */ } };
    const fail = (e: unknown) => setTrouble(e instanceof ApiError && e.status ? e.message : 'No connection. Your family cannot be told about sounds until it is back.');
    const tell = async (kind: 'sound' | 'movement') => {
      if (Date.now() - toldAt[kind] < 60_000) return; toldAt[kind] = Date.now();
      try { await api('POST', base + '/cue', { kind }); setLast(`${kind === 'sound' ? 'Loud sound' : 'Movement'}, ${new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}. Your family was told.`); } catch (e) { toldAt[kind] = 0; fail(e); }
    };
    const beat = async () => {
      if ((ears.current?.level() ?? -1) < 0) { setTrouble('The microphone has stopped. Press Stop, then start again.'); return; } // no beat: the family hears that it stopped
      try { if (!(await api<{ running: boolean }>('POST', base + '/beat', {})).running && alive) await api('POST', base + '/start', { room: on.room, movement: on.movement }); setTrouble(''); } catch (e) { fail(e); }
    };
    const fast = setInterval(() => { const v = Math.max(0, ears.current?.level() ?? 0); levels = [...levels.slice(-24), { at: Date.now(), v }]; setLevel(v); if (heard(levels, on.limit)) void tell('sound'); }, 200);
    const slow = setInterval(() => { const now = ears.current?.picture() ?? null; if (now && before) { moves = moved(before, now) > 0.06 ? moves + 1 : 0; if (moves >= 2) void tell('movement'); } before = now; }, 1000);
    const pulse = setInterval(() => void beat(), 60_000); void keepAwake(); document.addEventListener('visibilitychange', keepAwake);
    return () => { alive = false; clearInterval(fast); clearInterval(slow); clearInterval(pulse); document.removeEventListener('visibilitychange', keepAwake); void lock?.release(); ears.current?.stop(); ears.current = null; void api('POST', base + '/stop', {}).catch(() => {}); };
  }, [on, base]);
  if (!kid) return <Page title="Room listener"><p>We could not find that page.</p><Link className="btn" to="/">Go to the overview</Link></Page>;
  return <Page title="Room listener" lead={`For a spare phone left near ${kid.name}.`}>
    {!me.features.room ? <Off what="The room listener">It needs a microphone, so the owner of this service decides first.</Off> : on
      ? <Card title={on.room} action={<Tag tone="green">Listening</Tag>} note="Keep this page open, the screen on and the phone plugged in."><div className="room">
        {trouble && <Notice tone="red">{trouble}</Notice>}
        <div className={'meter' + (level > on.limit ? ' loud' : '')} role="img" aria-label="How loud the room is now"><i style={{ width: `${Math.min(100, (level / on.limit) * 50)}%` }} /></div>
        <p role="status">{last || 'No loud sound so far.'}</p><p>{on.movement ? 'The microphone and the camera are on.' : 'The microphone is on. The camera is off.'} Nothing is recorded.</p>
        <button type="button" className="btn primary" onClick={() => { setOn(null); setLast(''); setTrouble(''); }}>Stop</button></div></Card>
      : <Card title="Start listening" note="Sound is measured on this phone and thrown away. Only “a loud sound” or “a movement” is sent to your family.">
        <Form submit="Start" fields={[{ name: 'room', label: 'Which room?', value: 'Bedroom' }, { name: 'limit', label: 'Tell me about', type: 'select', options: LIMITS, value: '0.08' }, { name: 'movement', label: 'Also tell me about movement, using the camera', type: 'check' }]} onSubmit={async (v) => {
          try { ears.current = await listen(!!v.movement); } catch { throw new Error('This phone did not allow the microphone or camera. Allow it in the browser’s settings for this site, then try again.'); }
          try { await api('POST', base + '/start', { room: v.room, movement: !!v.movement }); } catch (e) { ears.current.stop(); ears.current = null; throw e; }
          setOn({ room: v.room, movement: !!v.movement, limit: Number(v.limit) });
        }} /></Card>}
    <Notice tone="amber">This is a helper, not a medical device. It can miss things, and it cannot tell if a child is breathing or in danger. Look in often, and never leave a small child alone in the home.</Notice>
  </Page>;
}
