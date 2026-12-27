import { DurableObject } from 'cloudflare:workers';
import { createApp, nextWake, sweep } from './app';
import type { Env } from './core';
import { Vault } from './crypto';
import { migrate, type Db } from './db';
import { migrations } from './schema';

interface Bindings extends Env { STORE: DurableObjectNamespace<Store>; ASSETS: Fetcher }

/** The whole product's data lives in this one object: one SQLite database, one writer, a timer for escalations. */
export class Store extends DurableObject<Bindings> {
  private db: Db;
  private app!: ReturnType<typeof createApp>;
  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    this.db = {
      all: (q, ...p) => sql.exec(q, ...(p as SqlStorageValue[])).toArray() as any,
      get: (q, ...p) => sql.exec(q, ...(p as SqlStorageValue[])).toArray()[0] as any,
      run: (q, ...p) => void sql.exec(q, ...(p as SqlStorageValue[])).toArray(),
      tx: (fn) => ctx.storage.transactionSync(fn),
    };
    ctx.blockConcurrencyWhile(async () => {
      migrate(this.db, migrations);
      this.app = createApp({ db: this.db, vault: await Vault.open(env.APP_KEY), env, afterWrite: () => this.plan() });
      if ((await ctx.storage.getAlarm()) === null) this.plan();
    });
  }
  private plan() {
    let at = Date.now() + 60_000; // if working out the time fails, look again in a minute rather than never
    try { at = nextWake(this.db, Date.now()); } catch (e) { console.error(JSON.stringify({ level: 'error', path: 'nextWake', message: String(e) })); }
    this.ctx.waitUntil(this.ctx.storage.setAlarm(at));
  }
  async alarm() { try { sweep(this.db, Date.now(), this.env.LIVE_LOCATION === 'on'); } finally { this.plan(); } }
  async fetch(req: Request) { return this.app.fetch(req); }
}

export default {
  async fetch(req: Request, env: Bindings): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    const headers = new Headers(req.headers);
    headers.set('x-public-host', url.host); // set here, so a caller cannot choose it
    return env.STORE.get(env.STORE.idFromName('main'), { locationHint: 'apac' }).fetch(new Request(req, { headers }));
  },
} satisfies ExportedHandler<Bindings>;
