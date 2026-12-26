import type { DatabaseSync } from "node:sqlite";

type Row = Record<string, string | number | null>;
type Replayed = { state: Row; meta: Row; versions: Map<unknown, Row> };

/**
 * F-HIST-6: 履歴だけを古い順に適用して全エントリの状態を組み立て、実際の状態との食い違いを返す。
 * アプリの読み書きの誤りを見逃さないよう、アプリのコードを使わず SQL で直接読む。
 */
export function integrityProblems(db: DatabaseSync): string[] {
  const problems: string[] = [];
  const changesOf = db.prepare(
    "SELECT field, before, after FROM history_changes WHERE history_id = ?",
  );
  const replayed = new Map<number, Replayed>();
  const history = db.prepare("SELECT * FROM history WHERE target_type = 'entry' ORDER BY id").all();
  for (const row of history as Row[]) {
    const id = row.target_id as number;
    const entry: Replayed = replayed.get(id) ?? { state: {}, meta: {}, versions: new Map() };
    replayed.set(id, entry);
    const label = `エントリ ${id} の履歴 ${row.id}（${row.operation}）`;
    const changes = changesOf.all(row.id as number) as Row[];
    for (const { field, before, after } of changes) {
      if ((entry.state[field as string] ?? null) !== before)
        problems.push(`${label}: ${field} の変更前が、直前の状態と違う`);
      if (after === null) delete entry.state[field as string];
      else entry.state[field as string] = after as string;
    }
    if (["create", "update", "restore"].includes(row.operation as string)) {
      if (row.version !== ((entry.meta.version as number) ?? 0) + 1)
        problems.push(`${label}: バージョンが連続していない`);
      entry.meta = { version: row.version, updated_at: row.at, updated_by: row.actor } as Row;
      entry.versions.set(row.version, { body: entry.state.body, saved_at: row.at } as Row);
    } else {
      if (row.version !== entry.meta.version)
        problems.push(`${label}: 内容を変えない操作でバージョンが変わった`);
      if (changes.length === 0) problems.push(`${label}: 変更の記録がない`);
    }
  }

  const entries = db
    .prepare(
      `SELECT e.*, p.version AS published_version, p.body AS published_body, p.saved_at,
         h.target_id AS publisher FROM entries e
       LEFT JOIN publications p ON p.entry_id = e.id LEFT JOIN history h ON h.id = p.history_id`,
    )
    .all() as Row[];
  const alive = new Set(entries.map((entry) => entry.id));
  for (const [id, { state }] of replayed)
    if (!alive.has(id) && Object.keys(state).length > 0)
      problems.push(`エントリ ${id}: 履歴では存在するのに、本体がない`);
  for (const entry of entries) {
    const expected = replayed.get(entry.id as number);
    const actual: Row = {
      name: entry.name as string,
      slug: entry.slug as string,
      description: entry.description as string,
      body: entry.body as string,
      outputFormat: entry.output_format as string,
      outputEnvelope: String(entry.output_envelope === 1),
      owner: entry.owner as string,
    };
    if (entry.published_version !== null) actual.publishedVersion = String(entry.published_version);
    const { version, updated_at, updated_by } = entry;
    const compare = (what: string, a: Row, b: Row | undefined) => {
      const normalize = (row: Row = {}) => JSON.stringify(Object.entries(row).sort());
      if (normalize(a) !== normalize(b)) problems.push(`エントリ ${entry.id}: ${what}が履歴と違う`);
    };
    compare("状態", actual, expected?.state);
    compare("版と更新者", { version, updated_at, updated_by } as Row, expected?.meta);
    if (entry.published_version !== null) {
      const { published_body: body, saved_at, published_version, publisher } = entry;
      compare("公開版", { body, saved_at } as Row, expected?.versions.get(published_version));
      if (publisher !== entry.id) problems.push(`エントリ ${entry.id}: 公開した履歴が違う`);
    }
  }
  return problems;
}
