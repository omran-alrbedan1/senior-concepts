# PostgreSQL Database Indexing — Practical Orders Management Laboratory

A self-contained NestJS + TypeORM + PostgreSQL project for learning how a senior backend engineer analyzes slow queries, chooses the right index, implements it through migrations, and measures the real impact with `EXPLAIN (ANALYZE, BUFFERS)`.

All performance numbers in this repository come from **actual runs** on a live PostgreSQL instance with **1,000,000 orders** and **5,000 users**. Raw plans are committed in [`docs/performance-experiments.md`](./docs/performance-experiments.md) and [`docs/performance-results.json`](./docs/performance-results.json).

---

## 1. Quick Start

```bash
cd database-indexing
cp .env.example .env.development          # set DB_PASSWORD; Docker port 5436
docker compose up -d                      # dedicated postgres:16-alpine + volume
npm install
npm run migration:run                     # creates schema + production + experimental objects
npm run seed -- --orders=1000000 --users=5000 --experimental --reset
npm run benchmark                         # generates docs/performance-experiments.md
npm run start:dev                         # http://localhost:3100
```

**Isolation:** dedicated database `database_indexing_db`, container `database-indexing-postgres`, host port `5436`, volume `database_indexing_data`. Existing project containers/ports (`5432`, `5433`, `5434`, `5435`) are untouched. `synchronize: false` everywhere; migrations are the single source of truth.

| Command | Purpose |
|---|---|
| `npm run migration:run` / `migration:revert` / `migration:show` | Manage schema via TypeORM migrations |
| `npm run seed -- --orders=1000000 --users=5000 --batch=10000 --days=365 --experimental --reset` | Bulk-seed via PostgreSQL `COPY ... FROM STDIN` (never per-row `save()`) |
| `npm run benchmark` | Run all index experiments and regenerate real `EXPLAIN ANALYZE` reports |
| `npm test` | Jest unit tests |
| `npm run test:e2e` | Jest integration tests against PostgreSQL (uses `.env.test`) |
| `npm run build` / `npm run lint` | Compile / lint |

### API Endpoints

| Method | Path | Notes |
|---|---|---|
| `POST` | `/orders` | Creates an order; validates FK and unique `reference_code` |
| `GET` | `/orders` | `limit`, `offset`, `status`, `userId`, `from`, `to`, `sortBy`, `sortOrder` |
| `GET` | `/orders/:id` | Primary key lookup |
| `GET` | `/orders/user/:userId` | Scenario 1 family (`idx_orders_user_created`) |
| `GET` | `/orders/user/:userId/completed` | Scenario 2/4 family (`idx_orders_user_status_created`) |
| `GET` | `/orders/analytics` | `GROUP BY status` aggregation over selected columns only |
| `GET` | `/orders/explain` | Lists available EXPLAIN scenarios |
| `GET` | `/orders/explain/:scenario?userId=...` | Runs live `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` |

Pagination uses `LIMIT (limit + 1)` to compute `hasMore` without an expensive `COUNT(*)`. Sorting columns are whitelisted in `SORT_COLUMN_MAP` to prevent SQL injection. Only needed columns are projected; analytics never does `SELECT *`.

---

## 2. What Is an Index and Why Do We Need One?

An index is a separate, sorted data structure (by default a **B-Tree**) that stores indexed key values together with pointers (TIDs) to table rows (heap tuples). Instead of reading every row of a 111 MB table, PostgreSQL can navigate a balanced tree in `O(log N)` and touch only the matching leaf pages.

**Without a secondary index**, Scenario 1 on 1,000,000 rows produced:

```text
Limit -> Gather Merge -> Sort (top-N heapsort) -> Seq Scan on orders
  Rows Removed by Filter: 331681
  Execution Time: 46.298 ms, buffers=shared hit=43260 read=13648
```

**With `idx_orders_user_created`:**

```text
Limit -> Index Scan on orders using idx_orders_user_created
  Execution Time: 0.069 ms, buffers=shared hit=20 read=6
```

That is a **~670x** measured reduction in execution time and **~2,600x** fewer buffer touches for this query.

- **Explanation:** indexes trade disk space and write overhead for faster reads.
- **SQL example:** `CREATE INDEX idx_orders_user_created ON orders (user_id, created_at DESC);`
- **Real-world use case:** "Show the last 10 orders for the logged-in customer" on every page load.
- **When to use:** selective predicates, `ORDER BY ... LIMIT`, joins on foreign keys.
- **When to avoid:** tiny tables, columns almost always updated, low-selectivity predicates on huge result sets, write-heavy tables with many unused indexes.

---

## 3. How PostgreSQL B-Tree Works

A B-Tree is a balanced, multi-level tree: a root page, internal branch pages, and leaf pages containing sorted keys plus row pointers (and for composite keys, all key columns). Leaf pages are linked for forward/backward range scans (`ORDER BY ... DESC` can scan the same index backwards — no separate descending index is required for single-column sorts).

```
                [root: user_id ranges]
              /          |           \
     [leaf: u1..u100] <-> [leaf: ...] <-> [leaf: u4900..u5000]
        key -> (heap TID)
```

- **SQL example:** `CREATE INDEX idx_orders_created_at ON orders (created_at);`
- **Real-world use case:** retrieving a narrow time window of recent orders from an append-only log.
- **When to use:** equality (`=`), ranges (`BETWEEN`, `<`, `>`), `IN`, `IS NULL`, sorting, `LIKE 'prefix%'`.
- **When to avoid:** `LIKE '%substring%'`, JSONB containment, full-text search, or uncorrelated very large ranges (use GIN / BRIN / Seq Scan instead).

---

## 4. PostgreSQL Index Types

| Type | Operator / Use | Example in this project |
|---|---|---|
| **B-Tree** (default) | `=`, `<`, `>`, `BETWEEN`, `ORDER BY` | `idx_orders_user_created`, all PKs/unique constraints |
| **Hash** | equality only (`=`), smaller than B-Tree for huge keys | discussed below, not added to `orders` |
| **GIN** | `@>` (JSONB), `@@` (tsvector), array overlap `&&` | `idx_exp_order_events_payload_gin`, `idx_exp_order_notes_search_gin` |
| **BRIN** | min/max summary per block range on physically correlated data | `idx_exp_order_events_occurred_at_brin` |
| **GiST / SP-GiST** | geometric, range types, nearest-neighbor, prefix trees | documented in `docs/advanced-concepts.md` |

### BRIN vs B-Tree (measured on 200,000 time-ordered events)

| Index | Size | Event range query |
|---|---|---|
| None | 0 | `40.995 ms`, Seq Scan, 6,928 blocks read, 65,333 rows removed by filter |
| BRIN `(occurred_at)` | **24 kB** | `0.585 ms`, Bitmap Index/Heap Scan, 112 blocks hit |
| B-Tree `(occurred_at)` | **4,408 kB** | `0.626 ms`, Index Scan, 84 blocks hit |

BRIN was **184x smaller** while delivering comparable latency because `occurred_at` increases monotonically with `id` (perfect physical correlation). If rows arrive out of order, BRIN summaries overlap and it degrades toward a sequential scan.

- **Real-world use case:** append-only event/telemetry tables with timestamp correlated to insertion order.
- **When to avoid BRIN:** randomly ordered data, small tables, queries needing exact single-row lookups.

### GIN (measured on experimental tables)

| Query | Without GIN | With GIN |
|---|---|---|
| `payload @> '{"channel":"web"}'` | `39.124 ms` Seq Scan, 50,000 rows removed by filter | `20.489 ms` Bitmap Index/Heap Scan |
| `search_vector @@ to_tsquery('english','delayed')` | `5.895 ms` Seq Scan, 40,000 rows removed by filter | `2.609 ms` Bitmap Index/Heap Scan |

- **SQL example:** `CREATE INDEX idx_exp_order_notes_search_gin ON exp_order_notes USING GIN (search_vector);`
- **Real-world use case:** order notes / ticket full-text search; filtering JSONB event payloads.
- **When to avoid GIN:** tables with frequent updates (GIN maintenance is expensive), tiny datasets, simple scalar equality predicates.

---

## 5. Single-Column vs Composite Indexes

Measured on 1,000,000 rows (single-column B-Trees on `user_id`, `status`, `created_at` added temporarily and then dropped):

| Scenario | No secondary index | Single-column B-Trees | Production composite indexes |
|---|---:|---:|---:|
| Scenario 1 (`user_id`, `ORDER BY created_at DESC LIMIT 10`) | 46.298 ms | 1.550 ms (`idx_exp_orders_created_at`, 1,992 rows removed by filter) | **0.069 ms** (`idx_orders_user_created`, 0 rows removed) |
| Scenario 2 (`user_id + status`, `LIMIT 10`) | 48.850 ms | 1.889 ms (3,897 rows removed by filter) | **0.072 ms** (`idx_orders_user_status_created`, 0 rows removed) |
| Scenario 3 (`created_at BETWEEN ...`) | 140.767 ms | 9.975 ms (Bitmap Heap Scan) | **10.839 ms** (Bitmap Heap Scan) |
| Scenario 4 (`user_id + status`, `LIMIT 20`) | 46.311 ms | 2.813 ms (8,398 rows removed by filter) | **0.035 ms** (`idx_orders_user_status_created`, 0 rows removed) |

An important, real planner insight: with only single-column indexes, PostgreSQL chose `idx_exp_orders_created_at` for Scenarios 1/2/4, scanning in date order and discarding thousands of rows (`Rows Removed by Filter`) until `LIMIT` was satisfied. A composite index that encodes **equality columns first, sort column last** eliminates both the sort and the discarded rows.

- **SQL example:** `CREATE INDEX idx_orders_user_status_created ON orders (user_id, status, created_at DESC);`
- **Real-world use case:** customer order history filtered by status and sorted by date.
- **When to use:** queries with multiple `WHERE` columns plus `ORDER BY`.
- **When to avoid:** when every possible column combination gets its own composite index — index count explodes and writes slow down.

---

## 6. Composite Index Column Ordering & Leftmost Prefix

Rule of thumb: **equality columns first (most selective first), then range / sort columns**. A B-Tree on `(a, b, c)` can serve predicates on `(a)`, `(a, b)`, and `(a, b, c)`, but **not** `(b)` or `(c)` alone — this is the *leftmost prefix principle*.

We tested alternative orders on the same 1,000,000 rows:

| Index order | Scenario 1 (`user_id` only) | Scenario 4 (`user_id + status`, `ORDER BY created_at DESC LIMIT 20`) |
|---|---|---|
| `(user_id, status, created_at DESC)` — production | `0.031 ms`, 0 rows removed | `0.035 ms`, 0 rows removed |
| `(status, user_id, created_at DESC)` | could not use (fell back to `idx_orders_user_created`) | `0.032 ms`, 0 rows removed |
| `(created_at DESC, user_id, status)` | could not use | `0.053 ms` via other index, 20 rows removed by filter |

**Nuance:** when a query has equality predicates on *all* leading columns (`status = 'completed' AND user_id = $1`), swapping the equality columns does not hurt that specific query — the tree is sorted by `status` then `user_id` then `created_at`, so within `(status, user_id)` the dates are still sorted. The order matters for **prefix queries** (e.g. `WHERE user_id = $1` without `status`) and for **range columns** (a range on an early column prevents efficient use of later columns for sorting).

- **Real-world use case:** multi-tenant SaaS where every query starts with `tenant_id`/`user_id`.
- **When to avoid:** putting a range/sort column (`created_at`) before equality columns (`user_id`).

---

## 7. Selectivity and Cardinality

- **Cardinality** = number of distinct values in a column (`orders.user_id`: 5,000; `orders.status`: 5; `orders.reference_code`: 1,000,000).
- **Selectivity** = fraction of rows matching a predicate (`status = 'completed'` ≈ 55% → low selectivity; `reference_code = 'ORD-000000000001'` → 1 row, selectivity 0.0001% → very high).

PostgreSQL's cost-based planner uses `pg_statistic` (refreshed by `ANALYZE`) to estimate selectivity. Measured proof:

- `SELECT * FROM orders WHERE reference_code = 'ORD-000000000001'` → `0.127 ms` Index Scan on `idx_orders_reference_code`.
- `SELECT * FROM orders WHERE status = 'completed'` → `81.966 ms` **Seq Scan**, even though `idx_orders_created_at` (partial) exists. Reading ~55% of 111 MB sequentially with sequential I/O is cheaper than millions of random heap fetches through an index.
- With `SET enable_seqscan = off`, the same query is forced into a Bitmap Heap/Index Scan: `78.042 ms`, 17,182 buffer hits — still not faster. **An existing index is not guaranteed to be used**, and `enable_seqscan = off` only adds a cost penalty, it does not literally disable sequential scans.

- **SQL example:** `SELECT status, COUNT(*) FROM orders GROUP BY status;` then `ANALYZE orders;`
- **Real-world use case:** deciding whether a `status` index is worthwhile (usually not for a 5-value low-cardinality column; a **partial index** for rare statuses is often better).
- **When to avoid indexing:** low-cardinality columns that match a large fraction of the table.

---

## 8. Sequential Scan vs Index Scan (and Other Plan Nodes)

| Node | What happens | When the planner picks it |
|---|---|---|
| **Seq Scan** | Reads every heap page in order, applies filter (`Rows Removed by Filter`) | Small tables, low selectivity, or when most pages must be touched |
| **Index Scan** | Traverses B-Tree, fetches each heap tuple in index order | Selective predicate; `ORDER BY ... LIMIT` matching index order |
| **Index Only Scan** | Reads index entries only, consults visibility map; `Heap Fetches: 0` when all pages are all-visible | Query columns fully contained in index (key + `INCLUDE`) + up-to-date visibility map |
| **Bitmap Index Scan + Bitmap Heap Scan** | Builds a bitmap of matching TIDs, sorts by heap block, then fetches pages once | Moderately selective predicate or combining multiple indexes via BitmapAnd/BitmapOr |
| **Sort** | Explicit sort in memory (`quicksort`) or disk (`external merge`) | When no index provides the requested order |

Inspect the actual plans and `Rows Removed by Filter` in [`docs/performance-experiments.md`](./docs/performance-experiments.md).

---

## 9. EXPLAIN vs EXPLAIN ANALYZE

```sql
EXPLAIN SELECT * FROM orders WHERE created_at BETWEEN '2026-12-17' AND '2026-12-24';
-- Estimates only: plan rows, widths, cost. Zero execution, no side effects.

EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE created_at BETWEEN '2026-12-17' AND '2026-12-24';
-- Actually executes the query: actual rows, actual time, loops, Rows Removed by Filter,
-- shared hit/read/written blocks, I/O timings.
```

`FORMAT JSON` returns structured data consumed by `ExplainService` (`GET /orders/explain/:scenario`).

- **Real-world use case:** diagnosing a production slow query. Start with `EXPLAIN`, then `EXPLAIN (ANALYZE, BUFFERS)` on a safe/replica environment (it *does* execute writes for `INSERT`/`UPDATE`/`DELETE` — wrap in a rolled-back transaction if needed).
- **When to avoid:** running `EXPLAIN ANALYZE` on destructive statements outside a transaction.

---

## 10. Primary Key & Unique Indexes (A, D)

PostgreSQL automatically creates a unique B-Tree index for every `PRIMARY KEY` and `UNIQUE` constraint:

- `orders_pkey` (38 MB), `users_pkey` (200 kB), `uq_users_email` (352 kB) — created by migration `1700000000001`.
- `CREATE UNIQUE INDEX idx_orders_reference_code ON orders (reference_code)` (39 MB) — created by migration `1700000000002`; enforces uniqueness *and* accelerates `WHERE reference_code = $1` (`0.127 ms`).
- Nullable unique columns permit multiple `NULL`s in PostgreSQL (NULL != NULL); `UNIQUE NULLS NOT DISTINCT` (PG 15+) changes that.

- **SQL example:** `CREATE UNIQUE INDEX idx_orders_reference_code ON orders (reference_code);`
- **Real-world use case:** idempotency keys, order reference numbers, user emails.
- **When to avoid:** a separate unique index when a `UNIQUE` constraint already covers the same column — that would duplicate the index.

---

## 11. Partial Indexes (E)

```sql
CREATE INDEX idx_completed_orders_user_created
ON orders (user_id, created_at DESC)
WHERE status = 'completed';
```

A partial index contains only rows satisfying the predicate. In our measurements, `SELECT user_id, created_at FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 20` used this index via **Index Only Scan** in `0.064 ms` (2 hit + 6 read blocks, `Heap Fetches: 0`), versus `0.072 ms` with the full 55 MB composite index.

Migration `1700000000004` also creates a production-oriented partial index concurrently:

```sql
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_orders_completed_created_at
ON orders (created_at DESC)
WHERE status = 'completed';
```

Measured: recent completed orders query → `0.032 ms`, 12 MB instead of indexing all 1,000,000 rows.

- **Real-world use case:** "pending" or "failed" job queues (small fraction of rows); active sessions; completed-order history.
- **When to use:** query predicates are stable, literal, and match a small, well-defined subset.
- **When to avoid:** the predicate varies per query or matches most rows; PostgreSQL will ignore a partial index whose predicate cannot be proven from the `WHERE` clause.

---

## 12. Covering Indexes & Index-Only Scans (F)

```sql
CREATE INDEX idx_orders_user_covering
ON orders (user_id)
INCLUDE (status, total);
```

`INCLUDE` adds non-key payload columns to the leaf pages only (not the branch tree), so they do not affect tree ordering or key comparisons. `SELECT user_id, status, total FROM orders WHERE user_id = $1` used **Index Only Scan** (`0.947 ms`, 1 hit + 37 read blocks, `Heap Fetches: 0`).

**Limitations:** Index Only Scan depends on the **visibility map**. After updates/deletes, pages are not marked all-visible, so PostgreSQL must perform heap fetches to check tuple visibility (`Heap Fetches > 0`). `VACUUM` updates the visibility map and restores cheap index-only scans. `INCLUDE` also enlarges the index and adds write overhead.

- **Real-world use case:** hot dashboards/count queries reading a few columns for many rows.
- **When to use:** a narrow, frequent query reads only a few columns; adding `INCLUDE` avoids heap lookups.
- **When to avoid:** `SELECT *`, large `TEXT`/`JSONB` payloads, frequently updated columns.

---

## 13. Expression Indexes (G)

```sql
CREATE INDEX idx_orders_lower_reference_code ON orders (lower(reference_code));
```

The query **must** use the exact expression `WHERE lower(reference_code = $1)`; plain `WHERE reference_code = 'ORD-...'` uses `idx_orders_reference_code` instead. Measured expression lookup: `0.062 ms` Index Scan (vs `145.900 ms` Seq Scan without an expression index).

In `exp_order_events` we also created `idx_exp_order_events_lower_type_expr ON exp_order_events (lower(event_type))` (`10.199 ms` Bitmap Heap Scan) and `idx_exp_order_events_created_date_expr ON exp_order_events (((occurred_at AT TIME ZONE 'UTC')::date))` (`0.080 ms` Index Scan).

**Immutable requirement (learned live):** `CREATE INDEX ... ON exp_order_events ((occurred_at::date))` failed with `ERROR: functions in index expression must be marked IMMUTABLE`, because casting `timestamptz` to `date` depends on the session `TimeZone`. Fixing the expression to `(occurred_at AT TIME ZONE 'UTC')::date` is immutable and valid.

- **Real-world use case:** case-insensitive email/reference lookup; grouping by UTC calendar day.
- **When to avoid:** expressions whose result changes with session settings, or when a generated stored column is clearer and reusable.

---

## 14. Concurrent Index Creation

```sql
-- Must NOT run inside a normal transaction block:
CREATE INDEX CONCURRENTLY idx_orders_completed_created_at
ON orders (created_at DESC)
WHERE status = 'completed';
```

`CREATE INDEX CONCURRENTLY` takes two table scans and **waits for existing transactions** to finish twice so the index is consistent with concurrent writes without blocking them. A normal transaction holds locks/snapshot state that those waits would depend on, so PostgreSQL rejects it with `SQLSTATE 25001: CREATE INDEX CONCURRENTLY cannot run inside a transaction block` (verified in `test/orders.e2e-spec.ts`).

Therefore `data-source.ts` sets `migrationsTransactionMode: 'none'`, and migration `1700000000004` explicitly cleans up an `INVALID` index in its `catch` block before rethrowing. `down` uses `DROP INDEX CONCURRENTLY`.

- **Real-world use case:** adding an index to a live multi-million-row production table with zero write downtime.
- **When to avoid:** quick schema setup on an empty/dev database (plain `CREATE INDEX` is faster); during a migration window where brief table locks are acceptable.

---

## 15. Index Maintenance, Overhead, Bloat, VACUUM & ANALYZE

Every additional index must be updated on `INSERT`, `UPDATE` (especially when indexed columns change), and `DELETE`, and consumes disk + WAL + cache. Measured on our 1,000,000-row dataset:

- `orders` heap: **111 MB**
- Production indexes: `idx_orders_user_status_created` 55 MB, `idx_orders_user_created` 39 MB, `idx_orders_reference_code` 39 MB, `orders_pkey` 38 MB, `idx_orders_created_at` 21 MB, `idx_orders_completed_created_at` 12 MB → **~204 MB of indexes (~1.8x the table size)**

Deleting an unused index immediately saves space and speeds up writes. Monitor usage with:

```sql
SELECT indexrelname, pg_size_pretty(pg_relation_size(indexrelid)) AS size,
       idx_scan, idx_tup_read, idx_tup_fetch
FROM pg_stat_user_indexes
ORDER BY pg_relation_size(indexrelid) DESC;

SELECT relname, n_live_tup, n_dead_tup, last_vacuum, last_analyze, seq_scan, idx_scan
FROM pg_stat_user_tables;
```

**Index bloat:** repeated updates/deletes leave dead index tuples; `VACUUM` (or `VACUUM FULL` / `REINDEX CONCURRENTLY` for severe cases) reclaims them. **`ANALYZE`** refreshes planner statistics (`pg_statistic`) after bulk loads — the seeder runs `ANALYZE` at the end, and the benchmark runs `VACUUM (ANALYZE) orders`.

- **When to avoid an index:** unused indexes (drop them), low-cardinality columns with high match rates, small tables (Seq Scan is faster), heavily written columns not used in read predicates, and duplicating a leftmost prefix already covered by another composite index (e.g. no separate `orders(user_id)` index is needed because `(user_id, created_at DESC)` and `(user_id, status, created_at DESC)` start with `user_id`).

### Foreign Key Indexing Considerations

PostgreSQL does **not** automatically index foreign key columns. `orders.user_id` references `users.id`, so queries filtering/joining by `user_id` (and `ON DELETE RESTRICT` checks) benefit from an index whose **leftmost column is `user_id`**. We do not create a redundant single-column `orders(user_id)` index because our two composite indexes already satisfy the leftmost prefix.

---

## 16. How TypeORM Manages Indexes (Decorators vs Migrations)

1. **`@Index()` decorators** on `Order` declare names and column lists for readability and `migration:generate`:
   ```ts
   @Entity('orders')
   @Index('idx_orders_user_created', ['userId', 'createdAt'])
   @Index('idx_orders_user_status_created', ['userId', 'status', 'createdAt'])
   @Index('idx_orders_created_at', ['createdAt'])
   @Index('idx_orders_reference_code', ['referenceCode'], { unique: true })
   export class Order {}
   ```
   TypeORM's `@Index` cannot express per-column `DESC`, `INCLUDE`, `WHERE`, `USING BRIN/GIN`, or `CONCURRENTLY`. **Migrations are the source of truth** for the exact production SQL (`created_at DESC`, partial predicates, `CONCURRENTLY`).
2. **Migrations** (`src/database/migrations/`) create/drop every index explicitly with `IF NOT EXISTS` / `IF EXISTS`, and are the only mechanism that changes the production schema (`synchronize: false`, validated by Joi as `valid(false)`).
3. **No duplicates:** index names are unique and shared between decorators and migrations; experimental indexes are created/dropped inside `scripts/benchmark.ts` or isolated on `exp_*` tables in migration `1700000000003`, never left duplicated on `orders`.

### Production Best Practices Checklist

1. Measure first with `EXPLAIN (ANALYZE, BUFFERS)` on realistic data volume.
2. Design composite indexes from actual `WHERE` + `ORDER BY` patterns (equality → range/sort).
3. Prefer partial / covering indexes for narrow, frequent workloads.
4. Use `CREATE INDEX CONCURRENTLY` on live tables with `migrationsTransactionMode: 'none'`.
5. Keep `synchronize: false`; make all schema changes reversible migrations.
6. Monitor `pg_stat_user_indexes`; drop unused indexes to reduce write amplification and bloat.
7. Run `ANALYZE` after bulk loads and schedule `VACUUM` to keep visibility maps fresh.
8. Never add an index "just in case" — every index is a bet that read savings exceed write cost.

---

## 17. Project Structure

```text
database-indexing/
├── docker-compose.yml                       # isolated PG 16 container, port 5436, own volume
├── .env.example                             # DB creds + port; synchronize=false
├── src/
│   ├── config/                              # configuration.ts + Joi validation.schema.ts
│   ├── database/
│   │   ├── database.module.ts               # TypeOrmModule.forRootAsync (synchronize: false)
│   │   ├── data-source.ts                   # CLI/scripts DataSource, migrationsTransactionMode: 'none'
│   │   ├── explain/                         # live EXPLAIN (ANALYZE, BUFFERS) service
│   │   └── migrations/
│   │       ├── 1700000000001-CreateSchema.ts                       # baseline: PK/FK/CHECK/unique only
│   │       ├── 1700000000002-CreateProductionIndexes.ts            # recommended production indexes
│   │       ├── 1700000000003-CreateExperimentalIndexes.ts          # isolated exp_* BRIN/GIN/expression
│   │       └── 1700000000004-CreatePartialIndexConcurrently.ts     # CONCURRENTLY partial index
│   ├── orders/                              # entity (@Index), DTOs, service (QueryBuilder), controller
│   ├── users/                               # User entity + existence check service
│   ├── app.module.ts
│   └── main.ts
├── scripts/
│   ├── seed.ts                              # configurable bulk COPY seeder (1M+ orders)
│   └── benchmark.ts                         # 14-phase real EXPLAIN ANALYZE experiment runner
├── test/orders.e2e-spec.ts                  # PostgreSQL integration tests
├── docs/
│   ├── performance-experiments.md           # auto-generated actual plans & summary table
│   ├── performance-results.json             # machine-readable raw results
│   ├── index-experiments.sql                # copy-paste SQL for manual study
│   └── advanced-concepts.md                 # deep dives: planner, bloat, FK indexing, etc.
└── README.md
```

## 18. Measured Environment

- PostgreSQL 18.7 (local) — Docker Compose uses `postgres:16-alpine`; all B-Tree/BRIN/GIN/index-only behavior described applies identically to PG 16+.
- Dataset: 1,000,000 orders, 5,000 users, 200,000 `exp_order_events`, 50,000 `exp_order_notes`.
- Full plans, buffer counts, index inventory and `pg_stat` snapshots: [`docs/performance-experiments.md`](./docs/performance-experiments.md).
