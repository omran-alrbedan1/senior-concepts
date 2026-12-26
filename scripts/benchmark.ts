import { config as loadEnv } from 'dotenv';
import { Client } from 'pg';
import { writeFileSync } from 'fs';
import { join } from 'path';
import configuration from '../src/config/configuration';

loadEnv({ path: `.env.${process.env.NODE_ENV ?? 'development'}` });
loadEnv({ path: '.env' });

const { database } = configuration();

interface PlanNode {
  'Node Type': string;
  'Relation Name'?: string;
  'Index Name'?: string;
  'Scan Direction'?: string;
  'Plan Rows'?: number;
  'Actual Rows'?: number;
  'Actual Loops'?: number;
  'Actual Startup Time'?: number;
  'Actual Total Time'?: number;
  'Rows Removed by Filter'?: number;
  'Heap Fetches'?: number;
  'Sort Method'?: string;
  'Shared Hit Blocks'?: number;
  'Shared Read Blocks'?: number;
  'Shared Written Blocks'?: number;
  Plans?: PlanNode[];
}

interface ExplainResult {
  sql: string;
  parameters: unknown[];
  executionTimeMs: number;
  planningTimeMs: number;
  plan: PlanNode;
  formattedPlan: string;
  scanTypes: string[];
  indexNames: string[];
  rowsRemovedByFilter: number;
  totalSharedHitBlocks: number;
  totalSharedReadBlocks: number;
}

interface PhaseResult {
  phase: string;
  description: string;
  explains: ExplainResult[];
}

const SCENARIO_SQL = {
  scenario1:
    'SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10',
  scenario2:
    "SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 10",
  scenario3: 'SELECT * FROM orders WHERE created_at BETWEEN $1 AND $2',
  scenario4:
    "SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 20",
  userCount:
    'SELECT COUNT(*) FROM orders WHERE user_id = $1',
  completedPartial:
    "SELECT user_id, created_at FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 20",
  covering:
    'SELECT user_id, status, total FROM orders WHERE user_id = $1',
  expression:
    'SELECT id, total FROM orders WHERE lower(reference_code) = $1',
  uniqueLookup:
    'SELECT id, total FROM orders WHERE reference_code = $1',
  lowSelectivity:
    "SELECT * FROM orders WHERE status = 'completed'",
  partialConcurrent:
    "SELECT id, user_id, total, created_at FROM orders WHERE status = 'completed' ORDER BY created_at DESC LIMIT 20",
  brinRange:
    'SELECT * FROM exp_order_events WHERE occurred_at BETWEEN $1 AND $2',
  brinRangeCorrelated:
    'SELECT * FROM exp_order_events WHERE id BETWEEN $1 AND $2',
  ginJsonb:
    "SELECT COUNT(*) FROM exp_order_events WHERE payload @> '{\"channel\":\"web\"}'::jsonb",
  ginFullText:
    "SELECT COUNT(*) FROM exp_order_notes WHERE search_vector @@ to_tsquery('english', 'delayed')",
  expExpression:
    "SELECT COUNT(*) FROM exp_order_events WHERE lower(event_type) = 'paid'",
  expDateExpression:
    "SELECT COUNT(*) FROM exp_order_events WHERE (occurred_at AT TIME ZONE 'UTC')::date = $1::date",
};

function flatten(node: PlanNode): PlanNode[] {
  return [node, ...(node.Plans ?? []).flatMap(flatten)];
}

function formatPlan(node: PlanNode, indent = 0): string {
  const prefix = '  '.repeat(indent);
  const parts = [`${prefix}->  ${node['Node Type']}`];
  if (node['Relation Name']) parts.push(`on ${node['Relation Name']}`);
  if (node['Index Name']) parts.push(`using ${node['Index Name']}`);
  if (node['Scan Direction']) parts.push(`(${node['Scan Direction']})`);

  const metrics: string[] = [];
  if (node['Actual Startup Time'] !== undefined && node['Actual Total Time'] !== undefined) {
    metrics.push(
      `actual time=${node['Actual Startup Time'].toFixed(3)}..${node['Actual Total Time'].toFixed(3)}`,
    );
  }
  if (node['Actual Rows'] !== undefined) {
    metrics.push(`rows=${node['Actual Rows'].toFixed(0)}`);
  }
  if (node['Actual Loops'] !== undefined) {
    metrics.push(`loops=${node['Actual Loops']}`);
  }
  const hit = node['Shared Hit Blocks'] ?? 0;
  const read = node['Shared Read Blocks'] ?? 0;
  const written = node['Shared Written Blocks'] ?? 0;
  if (hit || read || written) {
    metrics.push(`buffers=shared hit=${hit} read=${read} written=${written}`);
  }
  if (metrics.length) parts.push(`(${metrics.join(' ')})`);

  let line = parts.join(' ');
  if (node['Rows Removed by Filter'] !== undefined) {
    line += `\n${prefix}    Rows Removed by Filter: ${node['Rows Removed by Filter']}`;
  }
  if (node['Heap Fetches'] !== undefined) {
    line += `\n${prefix}    Heap Fetches: ${node['Heap Fetches']}`;
  }
  if (node['Sort Method']) {
    line += `\n${prefix}    Sort Method: ${node['Sort Method']}`;
  }
  for (const child of node.Plans ?? []) {
    line += `\n${formatPlan(child, indent + 1)}`;
  }
  return line;
}

async function runExplain(
  client: Client,
  label: string,
  sql: string,
  parameters: unknown[] = [],
): Promise<ExplainResult> {
  const rows = await client.query<{ 'QUERY PLAN': Array<{ Plan: PlanNode; 'Execution Time': number; 'Planning Time': number }> }>(
    `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`,
    parameters,
  );
  const raw = rows.rows[0]['QUERY PLAN'][0];
  const nodes = flatten(raw.Plan);

  return {
    sql: `[${label}] ${sql}`,
    parameters,
    executionTimeMs: Number(raw['Execution Time']),
    planningTimeMs: Number(raw['Planning Time']),
    plan: raw.Plan,
    formattedPlan: formatPlan(raw.Plan),
    scanTypes: nodes.map((n) => n['Node Type']),
    indexNames: nodes
      .map((n) => n['Index Name'])
      .filter((name): name is string => Boolean(name)),
    rowsRemovedByFilter: nodes.reduce(
      (sum, n) => sum + (n['Rows Removed by Filter'] ?? 0),
      0,
    ),
    totalSharedHitBlocks: nodes.reduce(
      (sum, n) => sum + (n['Shared Hit Blocks'] ?? 0),
      0,
    ),
    totalSharedReadBlocks: nodes.reduce(
      (sum, n) => sum + (n['Shared Read Blocks'] ?? 0),
      0,
    ),
  };
}

async function dropSecondaryOrderIndexes(client: Client): Promise<void> {
  const result = await client.query<{ indexname: string }>(`
    SELECT indexname FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'orders'
      AND indexname <> 'orders_pkey'
  `);
  for (const row of result.rows) {
    await client.query(`DROP INDEX IF EXISTS "${row.indexname}"`);
  }
  await client.query('ANALYZE orders');
}

async function createProductionIndexes(client: Client): Promise<void> {
  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_orders_user_created
    ON orders (user_id, created_at DESC)
  `);
  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_orders_user_status_created
    ON orders (user_id, status, created_at DESC)
  `);
  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_orders_created_at
    ON orders (created_at)
  `);
  await client.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_reference_code
    ON orders (reference_code)
  `);
  await client.query(`
    CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_orders_completed_created_at
    ON orders (created_at DESC)
    WHERE status = 'completed'
  `);
  await client.query('ANALYZE orders');
}

interface Fixtures {
  userId: string;
  referenceCode: string;
  from: string;
  to: string;
  eventIdFrom: number;
  eventIdTo: number;
  eventDate: string;
  orderCount: number;
}

async function loadFixtures(client: Client): Promise<Fixtures> {
  const heavyUser = await client.query<{ user_id: string; count: string }>(`
    SELECT user_id, COUNT(*)::text AS count
    FROM orders GROUP BY user_id ORDER BY COUNT(*) DESC LIMIT 1
  `);
  const bounds = await client.query<{ min_date: Date; max_date: Date; total: string }>(`
    SELECT MIN(created_at) AS min_date, MAX(created_at) AS max_date, COUNT(*)::text AS total
    FROM orders
  `);

  const maxDate = new Date(bounds.rows[0].max_date);
  const minDate = new Date(bounds.rows[0].min_date);
  const rangeMs = maxDate.getTime() - minDate.getTime();
  const from = new Date(maxDate.getTime() - rangeMs * 0.02);
  const to = new Date(from.getTime() + rangeMs * 0.02);

  const reference = await client.query<{ reference_code: string }>(
    'SELECT reference_code FROM orders ORDER BY reference_code LIMIT 1',
  );
  const eventBounds = await client.query<{ min_id: string; max_id: string; occurred_at: Date }>(`
    SELECT MIN(id)::text AS min_id, MAX(id)::text AS max_id,
           MIN(occurred_at) AS occurred_at FROM exp_order_events
  `);
  const minEventId = Number(eventBounds.rows[0].min_id);
  const maxEventId = Number(eventBounds.rows[0].max_id);

  return {
    userId: heavyUser.rows[0].user_id,
    referenceCode: reference.rows[0].reference_code,
    from: from.toISOString(),
    to: to.toISOString(),
    eventIdFrom: minEventId,
    eventIdTo: minEventId + Math.floor((maxEventId - minEventId) * 0.02),
    eventDate: eventBounds.rows[0].occurred_at.toISOString().slice(0, 10),
    orderCount: Number(bounds.rows[0].total),
  };
}

async function main(): Promise<void> {
  const client = new Client({
    host: database.host,
    port: database.port,
    user: database.username,
    password: database.password,
    database: database.database,
  });
  await client.connect();

  const results: PhaseResult[] = [];
  const fixtures = await loadFixtures(client);

  console.log('Fixtures:', fixtures);

  try {
    console.log('Phase 1: baseline (no secondary indexes on orders)');
    await dropSecondaryOrderIndexes(client);
    results.push({
      phase: 'baseline',
      description:
        'Only the automatic primary key index (orders_pkey) and unique constraint indexes exist. No secondary indexes on orders.',
      explains: [
        await runExplain(client, 'Scenario 1', SCENARIO_SQL.scenario1, [fixtures.userId]),
        await runExplain(client, 'Scenario 2', SCENARIO_SQL.scenario2, [fixtures.userId]),
        await runExplain(client, 'Scenario 3', SCENARIO_SQL.scenario3, [fixtures.from, fixtures.to]),
        await runExplain(client, 'Scenario 4', SCENARIO_SQL.scenario4, [fixtures.userId]),
        await runExplain(client, 'Low-selectivity status filter', SCENARIO_SQL.lowSelectivity),
        await runExplain(client, 'Expression lookup (no expression index)', SCENARIO_SQL.expression, [
          fixtures.referenceCode.toLowerCase(),
        ]),
      ],
    });

    console.log('Phase 2: single-column B-Tree indexes');
    await client.query('CREATE INDEX idx_exp_orders_user_id ON orders (user_id)');
    await client.query('CREATE INDEX idx_exp_orders_status ON orders (status)');
    await client.query('CREATE INDEX idx_exp_orders_created_at ON orders (created_at)');
    await client.query('ANALYZE orders');
    results.push({
      phase: 'single_column_btree',
      description:
        'Isolated single-column B-Tree indexes on user_id, status and created_at. Shows Bitmap Index/Heap Scan and remaining Sort nodes.',
      explains: [
        await runExplain(client, 'Scenario 1', SCENARIO_SQL.scenario1, [fixtures.userId]),
        await runExplain(client, 'Scenario 2', SCENARIO_SQL.scenario2, [fixtures.userId]),
        await runExplain(client, 'Scenario 3', SCENARIO_SQL.scenario3, [fixtures.from, fixtures.to]),
        await runExplain(client, 'Scenario 4', SCENARIO_SQL.scenario4, [fixtures.userId]),
        await runExplain(client, 'Count by user', SCENARIO_SQL.userCount, [fixtures.userId]),
      ],
    });
    await client.query(
      'DROP INDEX idx_exp_orders_user_id, idx_exp_orders_status, idx_exp_orders_created_at',
    );

    console.log('Phase 3: recommended production composite/partial/unique indexes');
    await createProductionIndexes(client);
    results.push({
      phase: 'production_indexes',
      description:
        'Recommended production indexes from migrations: (user_id, created_at DESC), (user_id, status, created_at DESC), (created_at), UNIQUE(reference_code), and concurrently-created partial index.',
      explains: [
        await runExplain(client, 'Scenario 1', SCENARIO_SQL.scenario1, [fixtures.userId]),
        await runExplain(client, 'Scenario 2', SCENARIO_SQL.scenario2, [fixtures.userId]),
        await runExplain(client, 'Scenario 3', SCENARIO_SQL.scenario3, [fixtures.from, fixtures.to]),
        await runExplain(client, 'Scenario 4', SCENARIO_SQL.scenario4, [fixtures.userId]),
        await runExplain(client, 'Unique index lookup', SCENARIO_SQL.uniqueLookup, [
          fixtures.referenceCode,
        ]),
        await runExplain(client, 'Concurrently-created partial index query', SCENARIO_SQL.partialConcurrent),
        await runExplain(client, 'Low-selectivity status filter (planner ignores index)', SCENARIO_SQL.lowSelectivity),
      ],
    });

    console.log('Phase 4: composite index column ordering');
    await client.query('DROP INDEX idx_orders_user_status_created');
    await client.query(
      'CREATE INDEX idx_exp_status_user_created ON orders (status, user_id, created_at DESC)',
    );
    await client.query('ANALYZE orders');
    results.push({
      phase: 'status_first_composite_order',
      description:
        'Alternative order (status, user_id, created_at DESC). Because Scenario 2/4 constrain BOTH status and user_id with equality, this order is equally efficient there. However the leftmost prefix no longer starts with user_id, so Scenario 1 (user_id only) cannot use it.',
      explains: [
        await runExplain(client, 'Scenario 1 (user_id only)', SCENARIO_SQL.scenario1, [fixtures.userId]),
        await runExplain(client, 'Scenario 2 (user_id + status)', SCENARIO_SQL.scenario2, [fixtures.userId]),
        await runExplain(client, 'Scenario 4 (user_id + status, limit 20)', SCENARIO_SQL.scenario4, [fixtures.userId]),
      ],
    });
    await client.query('DROP INDEX idx_exp_status_user_created');
    await client.query(
      'CREATE INDEX idx_exp_created_user_status ON orders (created_at DESC, user_id, status)',
    );
    await client.query('ANALYZE orders');
    results.push({
      phase: 'date_first_composite_order',
      description:
        'Column order (created_at DESC, user_id, status). The leading created_at column cannot be constrained by equality, so the planner must scan many date-ordered entries and filter user_id/status.',
      explains: [
        await runExplain(client, 'Scenario 1 (user_id only)', SCENARIO_SQL.scenario1, [fixtures.userId]),
        await runExplain(client, 'Scenario 4 (user_id + status)', SCENARIO_SQL.scenario4, [fixtures.userId]),
      ],
    });
    await client.query('DROP INDEX idx_exp_created_user_status');
    await client.query(
      'CREATE INDEX idx_orders_user_status_created ON orders (user_id, status, created_at DESC)',
    );
    await client.query('ANALYZE orders');

    console.log('Phase 5: partial, covering and expression indexes');
    await client.query(`
      CREATE INDEX idx_completed_orders_user_created
      ON orders (user_id, created_at DESC)
      WHERE status = 'completed'
    `);
    await client.query(`
      CREATE INDEX idx_orders_user_covering
      ON orders (user_id)
      INCLUDE (status, total)
    `);
    await client.query(`
      CREATE INDEX idx_orders_lower_reference_code
      ON orders (lower(reference_code))
    `);
    await client.query('ANALYZE orders');
    results.push({
      phase: 'specialized_indexes',
      description:
        'Partial index (completed orders), covering index with INCLUDE for Index Only Scan, and expression index on lower(reference_code).',
      explains: [
        await runExplain(client, 'Partial index scenario', SCENARIO_SQL.completedPartial, [
          fixtures.userId,
        ]),
        await runExplain(client, 'Covering index scenario', SCENARIO_SQL.covering, [
          fixtures.userId,
        ]),
        await runExplain(client, 'Expression index scenario', SCENARIO_SQL.expression, [
          fixtures.referenceCode.toLowerCase(),
        ]),
      ],
    });
    await client.query(
      'DROP INDEX idx_completed_orders_user_created, idx_orders_user_covering, idx_orders_lower_reference_code',
    );

    console.log('Phase 6: planner choice and index-only scan after VACUUM');
    await client.query('SET enable_seqscan = off');
    results.push({
      phase: 'seqscan_disabled_forced_index',
      description:
        'enable_seqscan = off does not remove Seq Scan, it only adds a large cost penalty. Demonstrates that an existing index is not guaranteed to be used.',
      explains: [
        await runExplain(client, 'Forced plan for low-selectivity query', SCENARIO_SQL.lowSelectivity),
      ],
    });
    await client.query('RESET enable_seqscan');
    await client.query('VACUUM (ANALYZE) orders');
    await client.query(`
      CREATE INDEX idx_orders_user_covering
      ON orders (user_id)
      INCLUDE (status, total)
    `);
    await client.query('ANALYZE orders');
    results.push({
      phase: 'after_vacuum_analyze',
      description:
        'After VACUUM (ANALYZE), the visibility map is up to date so Index Only Scan can avoid heap fetches with a covering index.',
      explains: [
        await runExplain(client, 'Index Only Scan with covering index', SCENARIO_SQL.covering, [
          fixtures.userId,
        ]),
      ],
    });
    await client.query('DROP INDEX idx_orders_user_covering');

    console.log('Phase 7: isolated BRIN, GIN and expression indexes (exp_* tables)');
    await client.query('DROP INDEX IF EXISTS idx_exp_order_events_occurred_at_brin');
    await client.query('DROP INDEX IF EXISTS idx_exp_order_events_occurred_at_btree');
    results.push({
      phase: 'brin_without_index',
      description: 'exp_order_events with BRIN dropped (sequential scan baseline).',
      explains: [
        await runExplain(client, 'Event time range without BRIN', SCENARIO_SQL.brinRange, [
          fixtures.from,
          fixtures.to,
        ]),
        await runExplain(client, 'Correlated id range (PK baseline)', SCENARIO_SQL.brinRangeCorrelated, [
          fixtures.eventIdFrom,
          fixtures.eventIdTo,
        ]),
      ],
    });
    await client.query(
      'CREATE INDEX idx_exp_order_events_occurred_at_brin ON exp_order_events USING BRIN (occurred_at) WITH (pages_per_range = 32)',
    );
    await client.query('ANALYZE exp_order_events');
    const brin = await runExplain(client, 'Event time range with BRIN', SCENARIO_SQL.brinRange, [
      fixtures.from,
      fixtures.to,
    ]);
    const brinCorrelated = await runExplain(
      client,
        'Correlated id range (PK, BRIN present)',
      SCENARIO_SQL.brinRangeCorrelated,
      [fixtures.eventIdFrom, fixtures.eventIdTo],
    );
    const brinSize = (
      await client.query(
        "SELECT pg_size_pretty(pg_relation_size('idx_exp_order_events_occurred_at_brin')) AS size",
      )
    ).rows[0].size;
    await client.query('DROP INDEX IF EXISTS idx_exp_order_events_occurred_at_brin');
    await client.query(
      'CREATE INDEX IF NOT EXISTS idx_exp_order_events_occurred_at_btree ON exp_order_events (occurred_at)',
    );
    await client.query('ANALYZE exp_order_events');
    const btreeSize = (
      await client.query(
        "SELECT pg_size_pretty(pg_relation_size('idx_exp_order_events_occurred_at_btree')) AS size",
      )
    ).rows[0].size;
    results.push({
      phase: 'brin_vs_btree',
      description: `BRIN on time-correlated append-only events vs B-Tree on the same column. BRIN is tiny (${brinSize}) but rechecks rows; B-Tree (${btreeSize}) stores exact row pointers.`,
      explains: [
        brin,
        brinCorrelated,
        await runExplain(client, 'Event time range with B-Tree', SCENARIO_SQL.brinRange, [
          fixtures.from,
          fixtures.to,
        ]),
      ],
    });
    await client.query('DROP INDEX IF EXISTS idx_exp_order_events_occurred_at_btree');
    await client.query(
      'CREATE INDEX IF NOT EXISTS idx_exp_order_events_occurred_at_brin ON exp_order_events USING BRIN (occurred_at) WITH (pages_per_range = 32)',
    );

    await client.query('DROP INDEX IF EXISTS idx_exp_order_events_payload_gin');
    await client.query('DROP INDEX IF EXISTS idx_exp_order_notes_search_gin');
    await client.query('ANALYZE exp_order_events, exp_order_notes');
    results.push({
      phase: 'gin_without_index',
      description: 'GIN indexes dropped on experimental JSONB and full-text columns.',
      explains: [
        await runExplain(client, 'JSONB containment without GIN', SCENARIO_SQL.ginJsonb),
        await runExplain(client, 'Full-text search without GIN', SCENARIO_SQL.ginFullText),
      ],
    });
    await client.query(
      'CREATE INDEX IF NOT EXISTS idx_exp_order_events_payload_gin ON exp_order_events USING GIN (payload)',
    );
    await client.query(
      'CREATE INDEX IF NOT EXISTS idx_exp_order_notes_search_gin ON exp_order_notes USING GIN (search_vector)',
    );
    await client.query('ANALYZE exp_order_events, exp_order_notes');
    results.push({
      phase: 'gin_with_index',
      description:
        'GIN indexes on jsonb payload and generated tsvector column enable containment and full-text search via Bitmap Index Scan.',
      explains: [
        await runExplain(client, 'JSONB containment with GIN', SCENARIO_SQL.ginJsonb),
        await runExplain(client, 'Full-text search with GIN', SCENARIO_SQL.ginFullText),
      ],
    });

    results.push({
      phase: 'expression_indexes_exp',
      description:
        'Expression indexes on exp_order_events for lower(event_type) and (occurred_at::date). Query must match the exact expression.',
      explains: [
        await runExplain(client, 'lower(event_type) expression', SCENARIO_SQL.expExpression),
        await runExplain(client, 'date cast expression', SCENARIO_SQL.expDateExpression, [
          fixtures.eventDate,
        ]),
      ],
    });

    console.log('Phase 8: EXPLAIN (estimate only) vs EXPLAIN ANALYZE');
    const estimateRows = await client.query<{ 'QUERY PLAN': Array<{ Plan: PlanNode }> }>(
      `EXPLAIN (FORMAT JSON) ${SCENARIO_SQL.scenario3}`,
      [fixtures.from, fixtures.to],
    );
    results.push({
      phase: 'explain_vs_explain_analyze',
      description:
        'EXPLAIN only estimates rows/cost without executing the query. EXPLAIN ANALYZE executes it and reports actual rows, time and buffers.',
      explains: [
        {
          sql: `[EXPLAIN only] ${SCENARIO_SQL.scenario3}`,
          parameters: [fixtures.from, fixtures.to],
          executionTimeMs: 0,
          planningTimeMs: 0,
          plan: estimateRows.rows[0]['QUERY PLAN'][0].Plan,
          formattedPlan: formatPlan(estimateRows.rows[0]['QUERY PLAN'][0].Plan),
          scanTypes: flatten(estimateRows.rows[0]['QUERY PLAN'][0].Plan).map(
            (n) => n['Node Type'],
          ),
          indexNames: [],
          rowsRemovedByFilter: 0,
          totalSharedHitBlocks: 0,
          totalSharedReadBlocks: 0,
        },
      ],
    });

    const indexInventory = await client.query(`
      SELECT
        schemaname,
        tablename,
        indexname,
        indexdef
      FROM pg_indexes
      WHERE schemaname = 'public'
      ORDER BY tablename, indexname
    `);
    const indexSizes = await client.query(`
      SELECT
        relname AS table_name,
        indexrelname AS index_name,
        pg_size_pretty(pg_relation_size(indexrelid)) AS index_size,
        idx_scan,
        idx_tup_read,
        idx_tup_fetch
      FROM pg_stat_user_indexes
      ORDER BY pg_relation_size(indexrelid) DESC
    `);
    const tableStats = await client.query(`
      SELECT
        relname AS table_name,
        pg_size_pretty(pg_relation_size(relid)) AS table_size,
        seq_scan,
        idx_scan,
        n_tup_ins,
        n_tup_upd,
        n_tup_del,
        n_live_tup,
        n_dead_tup,
        last_vacuum,
        last_autovacuum,
        last_analyze,
        last_autoanalyze
      FROM pg_stat_user_tables
      ORDER BY relname
    `);

    const output = {
      generatedAt: new Date().toISOString(),
      postgresVersion: (await client.query('SELECT version()')).rows[0].version,
      fixtures,
      phases: results,
      indexInventory: indexInventory.rows,
      indexSizes: indexSizes.rows,
      tableStats: tableStats.rows,
    };

    writeFileSync(
      join(__dirname, '..', 'docs', 'performance-results.json'),
      JSON.stringify(output, null, 2),
    );
    writeMarkdown(output);
    console.log(
      `Benchmark complete: ${results.length} phases written to docs/performance-results.json and docs/performance-experiments.md`,
    );
  } finally {
    await createProductionIndexes(client);
    await client.query('DROP INDEX IF EXISTS idx_exp_order_events_occurred_at_btree');
    await client.query(
      'CREATE INDEX IF NOT EXISTS idx_exp_order_events_occurred_at_brin ON exp_order_events USING BRIN (occurred_at) WITH (pages_per_range = 32)',
    );
    await client.query(
      'CREATE INDEX IF NOT EXISTS idx_exp_order_events_payload_gin ON exp_order_events USING GIN (payload)',
    );
    await client.query(
      'CREATE INDEX IF NOT EXISTS idx_exp_order_notes_search_gin ON exp_order_notes USING GIN (search_vector)',
    );
    await client.end();
  }
}

interface Report {
  generatedAt: string;
  postgresVersion: string;
  fixtures: Fixtures;
  phases: PhaseResult[];
  indexInventory: Array<{ tablename: string; indexname: string; indexdef: string }>;
  indexSizes: Array<Record<string, unknown>>;
  tableStats: Array<Record<string, unknown>>;
}

function writeMarkdown(report: Report): void {
  const lines: string[] = [
    '# Real EXPLAIN ANALYZE Results',
    '',
    `Generated on ${report.generatedAt} against ${report.postgresVersion}.`,
    `Dataset: ${report.fixtures.orderCount.toLocaleString()} orders; heavy test user \`${report.fixtures.userId}\`; date window \`${report.fixtures.from}\` .. \`${report.fixtures.to}\`.`,
    '',
    'All numbers below were produced by running `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` on the live database. No measurements are fabricated. Re-run `npm run seed -- --reset` followed by `npm run benchmark` to reproduce on your machine.',
    '',
    '## Summary Table',
    '',
    '| Phase | Query | Execution Time (ms) | Scan / Join Nodes | Indexes Used | Shared Hit / Read Blocks | Rows Removed by Filter |',
    '|---|---|---:|---|---|---:|---:|',
  ];

  for (const phase of report.phases) {
    for (const explain of phase.explains) {
      lines.push(
        `| ${phase.phase} | ${explain.sql.split(']')[0].replace('[', '')} | ${explain.executionTimeMs.toFixed(3)} | ${explain.scanTypes.join(', ')} | ${explain.indexNames.join(', ') || '-'} | ${explain.totalSharedHitBlocks} / ${explain.totalSharedReadBlocks} | ${explain.rowsRemovedByFilter} |`,
      );
    }
  }

  lines.push('', '## Detailed Plans', '');
  for (const phase of report.phases) {
    lines.push(`### ${phase.phase}`, '', phase.description, '');
    for (const explain of phase.explains) {
      lines.push(
        `#### ${explain.sql}`,
        '',
        '```sql',
        explain.sql.replace(/^\[[^\]]+\]\s*/, ''),
        '```',
        '',
        `Parameters: \`${JSON.stringify(explain.parameters)}\``,
        '',
        `Execution Time: **${explain.executionTimeMs.toFixed(3)} ms**, Planning Time: ${explain.planningTimeMs.toFixed(3)} ms`,
        '',
        '```text',
        explain.formattedPlan,
        '```',
        '',
      );
    }
  }

  lines.push(
    '## Index Inventory (pg_indexes)',
    '',
    '| Table | Index | Definition |',
    '|---|---|---|',
  );
  for (const idx of report.indexInventory) {
    lines.push(`| ${idx.tablename} | ${idx.indexname} | \`${idx.indexdef}\` |`);
  }
  lines.push('', '## Index Sizes and Usage (pg_stat_user_indexes)', '');
  lines.push('```text', JSON.stringify(report.indexSizes, null, 2), '```');
  lines.push('', '## Table Statistics (pg_stat_user_tables)', '');
  lines.push('```text', JSON.stringify(report.tableStats, null, 2), '```');
  lines.push('');

  writeFileSync(
    join(__dirname, '..', 'docs', 'performance-experiments.md'),
    lines.join('\n'),
  );
}

main().catch((error: unknown) => {
  console.error('Benchmark failed:', error);
  process.exitCode = 1;
});
