export type Val = string | number | null | Uint8Array | ArrayBuffer;
export type Row = Record<string, any>;

/** The only way application code reaches SQL. Values are always bound, never interpolated. */
export interface Db {
  all<T = Row>(sql: string, ...params: Val[]): T[];
  get<T = Row>(sql: string, ...params: Val[]): T | undefined;
  run(sql: string, ...params: Val[]): void;
  tx<T>(fn: () => T): T;
}

export function insert(db: Db, table: string, row: Record<string, Val>) {
  const cols = Object.keys(row);
  db.run(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...Object.values(row));
}

export function migrate(db: Db, migrations: string[][]) {
  db.run('CREATE TABLE IF NOT EXISTS schema_version (v INTEGER PRIMARY KEY, at INTEGER NOT NULL)');
  const done = db.get<{ v: number | null }>('SELECT max(v) v FROM schema_version')?.v ?? 0;
  migrations.forEach((statements, i) => {
    if (i + 1 <= done) return;
    db.tx(() => {
      for (const s of statements) db.run(s);
      db.run('INSERT INTO schema_version VALUES (?, ?)', i + 1, Date.now());
    });
  });
}
