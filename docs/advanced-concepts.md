# Advanced PostgreSQL Indexing Notes

Companion to [`../README.md`](../README.md) and the auto-generated [`performance-experiments.md`](./performance-experiments.md).

## 1. How the Planner Decides: Seq Scan vs Index Scan

PostgreSQL uses a **cost-based optimizer**, not rules. It estimates:

- `seq_page_cost` (default 1.0) — sequential heap page read
- `random_page_cost` (default 4.0 on HDD; often tuned to 1.1 on SSD)
- `cpu_tuple_cost`, `cpu_index_tuple_cost`, `cpu_operator_cost`
- selectivity from `pg_statistic` (via `ANALYZE`)
- correlation between physical row order and index order (`pg_stats.correlation`)

An Index Scan on a low-selectivity predicate means many random heap fetches; once the estimated fraction approaches a few tens of percent, a single sequential pass wins. That is why `WHERE status = 'completed'` (~55% of rows) stays a **Seq Scan** even with indexes present, while `WHERE reference_code = ...` (1 row) uses an **Index Scan**.

Diagnostic commands:

```sql
EXPLAIN (ANALYZE, BUFFERS, VERBOSE, FORMAT JSON) <query>;
SHOW random_page_cost;
SELECT attname, correlation, n_distinct, most_common_vals FROM pg_stats WHERE tablename = 'orders';
```

`SET enable_seqscan = off` is a diagnostic trick for comparing plans, not a production fix (see our `seqscan_disabled_forced_index` phase).

## 2. Composite Index Column Ordering — Deeper Rules

1. **Equality columns first.** Put columns constrained by `=` before range/sort columns.
2. **Order equality columns by usefulness for prefixes.** Queries that filter only on the first column can use the index; queries filtering on the second alone cannot.
3. **Range column last.** Once a range condition is applied on column `k`, columns after `k` can still be used for `Index Cond` in some cases but cannot satisfy `ORDER BY` ordering across the whole range.
4. **Match `ORDER BY` direction and NULL ordering.** B-Trees can be scanned backwards, so `(created_at ASC)` supports `ORDER BY created_at DESC`, but mixed directions matter for multi-column sorts (`(a ASC, b DESC)` vs `(a ASC, b ASC)`).
5. **Avoid redundant indexes.** If `(a, b, c)` exists, an index on `(a)` or `(a, b)` is usually redundant.

## 3. Selectivity, Cardinality and Histograms

`ANALYZE` samples the table and stores most-common values and histograms. When statistics are stale (e.g. after bulk `COPY`), the planner may badly misestimate rows and choose a Seq Scan for a selective query or vice versa. Always run `ANALYZE orders;` after bulk loads. Increase `default_statistics_target` or use `CREATE STATISTICS` for correlated columns (`user_id, status`) when the planner assumes independence and underestimates/overestimates combined selectivity.

## 4. Write Overhead, MVCC and Index Bloat

PostgreSQL uses MVCC: an `UPDATE` inserts a new heap tuple and marks the old one dead; **every index on the table must also get a new entry**. Consequences:

- More indexes → slower `INSERT`, `UPDATE`, `DELETE`, more WAL, larger `shared_buffers` pressure.
- Updating an indexed column is more expensive than updating a non-indexed column (HOT updates are impossible if any index references the changed column).
- Dead index entries accumulate as **bloat**. `VACUUM` removes dead tuples and marks pages all-visible in the **visibility map** (needed for cheap Index Only Scans). Severe bloat is reclaimed with `REINDEX CONCURRENTLY` or `VACUUM FULL` (the latter takes an exclusive lock).

```sql
SELECT indexrelname,
       pg_size_pretty(pg_relation_size(indexrelid)) AS index_size,
       idx_scan
FROM pg_stat_user_indexes
WHERE schemaname = 'public'
ORDER BY pg_relation_size(indexrelid) DESC;
```

## 5. Concurrent Index Creation Details

`CREATE INDEX CONCURRENTLY` phases:

1. Starts a transaction to register the index as `INVALID`, commits (so other sessions see it).
2. First table scan, building the index while allowing concurrent writes.
3. Waits for all transactions that started before phase 2 to finish (so the index sees their changes).
4. Second table scan to catch changes made during phase 2, plus waits again.
5. Marks the index `VALID` in the catalog.

If a wait or constraint check fails (e.g. unique violation), the index remains **INVALID** and still costs write overhead — it must be dropped with `DROP INDEX CONCURRENTLY`. Migrations therefore set `migrationsTransactionMode: 'none'` and clean up invalid indexes in a `catch` block.

## 6. When NOT to Create an Index

- Tables with a few hundred rows (Seq Scan is faster).
- Low-cardinality columns with poor selectivity (`status` with 5 values over 1M rows) — unless a **partial index** targets a rare subset.
- Columns never used in `WHERE`, `JOIN`, `ORDER BY`, or `GROUP BY`.
- Columns updated on nearly every write.
- Duplicate indexes (same leading columns already covered by a composite index).
- `LIKE '%term%'` on plain B-Tree (needs `pg_trgm` GIN/GiST), or `lower(col)` predicates without a matching expression index.

## 7. Foreign Keys and Joins

PostgreSQL does not auto-index FK columns. Joining `orders.user_id = users.id` needs an index on `orders.user_id` for nested-loop lookups from `users`, and `ON DELETE CASCADE/RESTRICT` checks benefit too. Our leftmost prefix on `(user_id, created_at DESC)` and `(user_id, status, created_at DESC)` covers this without a redundant standalone `user_id` index.

## 8. Other Index Methods (Reference)

- **Hash**: equality only; can be smaller/faster for very large text/UUID keys, but not usable for sorting or ranges (PG 10+ WAL-logged).
- **GiST**: generalized search tree — geometric types, `range` types, `EXCLUDE` constraints, KNN `<->`.
- **SP-GiST**: space-partitioned trees for non-balanced data (IP prefixes, phone prefixes, quadtrees).
- **BRIN**: block-range min/max summaries; tiny and cheap to maintain on physically correlated append-only data.
- **GIN**: inverted index for composite values (arrays, JSONB keys/values, tsvector); supports `fastupdate` pending list and `gin_pending_list_limit` tuning.

## 9. Query Anti-Patterns That Defeat Indexes

- Wrapping an indexed column in a function (`WHERE created_at::date = ...`) unless an expression index matches.
- Implicit type casts (`user_id = '...'` with wrong type) or mismatched collation/operator class.
- Leading wildcards (`LIKE '%abc'`).
- `OR` across different columns that cannot be combined via BitmapOr.
- Statistics stale after bulk loads (`ANALYZE` missing).
- Predicate on a partial index not provably implied by the query's `WHERE`.
