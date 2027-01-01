import { z } from 'zod';
import './routes/auth';
import './routes/family';
import './routes/phone';
import './routes/platform';
import './routes/safety';
import './routes/school';
import './routes/wellbeing';
import { registry, route } from './core';

route('GET', '/health', 'open', 'Is the service and its database up', (x) => ({ ok: true, schema: x.db.get('SELECT max(v) v FROM schema_version')!.v, time: x.now }));
route('GET', '/docs.json', 'open', 'This list', () => ({
  about: 'Every route, who may call it and what it accepts. Generated from the code that enforces it.',
  routes: registry.map((r) => ({ method: r.method, path: '/api' + r.path, who: r.policy, about: r.about, body: r.body ? z.toJSONSchema(r.body, { io: 'input', unrepresentable: 'any' }) : undefined })),
}));
export { createApp, registry } from './core';
export { deliver } from './push';
export { sweep, nextWake } from './routes/safety';
