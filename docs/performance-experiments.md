# Real EXPLAIN ANALYZE Results

Generated on 2026-12-24T11:02:04.298Z against PostgreSQL 18.7 on x86_64-windows, compiled by msvc-19.44.35229, 64-bit.
Dataset: 1,000,000 orders; heavy test user `6c0358ff-40de-4009-93d0-e7cb2bf1e0f8`; date window `2026-12-17T03:41:29.436Z` .. `2026-12-24T10:53:28.149Z`.

All numbers below were produced by running `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` on the live database. No measurements are fabricated. Re-run `npm run seed -- --reset` followed by `npm run benchmark` to reproduce on your machine.

## Summary Table

| Phase | Query | Execution Time (ms) | Scan / Join Nodes | Indexes Used | Shared Hit / Read Blocks | Rows Removed by Filter |
|---|---|---:|---|---|---:|---:|
| baseline | Scenario 1 | 46.298 | Limit, Gather Merge, Sort, Seq Scan | - | 43260 / 13648 | 331681 |
| baseline | Scenario 2 | 48.850 | Limit, Gather Merge, Sort, Seq Scan | - | 44388 / 12520 | 332450 |
| baseline | Scenario 3 | 140.767 | Gather, Seq Scan | - | 22644 / 5696 | 326708 |
| baseline | Scenario 4 | 46.311 | Limit, Gather Merge, Sort, Seq Scan | - | 46268 / 10640 | 332450 |
| baseline | Low-selectivity status filter | 84.400 | Seq Scan | - | 11665 / 2505 | 449820 |
| baseline | Expression lookup (no expression index) | 145.900 | Gather, Seq Scan | - | 23518 / 4822 | 333333 |
| single_column_btree | Scenario 1 | 1.550 | Limit, Index Scan | idx_exp_orders_created_at | 3980 / 42 | 1992 |
| single_column_btree | Scenario 2 | 1.889 | Limit, Index Scan | idx_exp_orders_created_at | 7822 / 20 | 3897 |
| single_column_btree | Scenario 3 | 9.975 | Bitmap Heap Scan, Bitmap Index Scan | idx_exp_orders_created_at | 10750 / 115 | 0 |
| single_column_btree | Scenario 4 | 2.813 | Limit, Index Scan | idx_exp_orders_created_at | 16888 / 0 | 8398 |
| single_column_btree | Count by user | 0.490 | Aggregate, Index Only Scan | idx_exp_orders_user_id | 2 / 16 | 0 |
| production_indexes | Scenario 1 | 0.069 | Limit, Index Scan | idx_orders_user_created | 20 / 6 | 0 |
| production_indexes | Scenario 2 | 0.072 | Limit, Index Scan | idx_orders_user_status_created | 20 / 6 | 0 |
| production_indexes | Scenario 3 | 10.839 | Bitmap Heap Scan, Bitmap Index Scan | idx_orders_created_at | 10755 / 110 | 0 |
| production_indexes | Scenario 4 | 0.035 | Limit, Index Scan | idx_orders_user_status_created | 46 / 0 | 0 |
| production_indexes | Unique index lookup | 0.127 | Index Scan | idx_orders_reference_code | 0 / 4 | 0 |
| production_indexes | Concurrently-created partial index query | 0.032 | Limit, Index Scan | idx_orders_completed_created_at | 46 / 0 | 0 |
| production_indexes | Low-selectivity status filter (planner ignores index) | 81.966 | Seq Scan | - | 13953 / 217 | 449820 |
| status_first_composite_order | Scenario 1 (user_id only) | 0.031 | Limit, Index Scan | idx_orders_user_created | 26 / 0 | 0 |
| status_first_composite_order | Scenario 2 (user_id + status) | 0.085 | Limit, Index Scan | idx_exp_status_user_created | 20 / 6 | 0 |
| status_first_composite_order | Scenario 4 (user_id + status, limit 20) | 0.032 | Limit, Index Scan | idx_exp_status_user_created | 46 / 0 | 0 |
| date_first_composite_order | Scenario 1 (user_id only) | 0.032 | Limit, Index Scan | idx_orders_user_created | 26 / 0 | 0 |
| date_first_composite_order | Scenario 4 (user_id + status) | 0.053 | Limit, Index Scan | idx_orders_user_created | 86 / 0 | 20 |
| specialized_indexes | Partial index scenario | 0.064 | Limit, Index Only Scan | idx_completed_orders_user_created | 2 / 6 | 0 |
| specialized_indexes | Covering index scenario | 0.947 | Index Only Scan | idx_orders_user_covering | 1 / 37 | 0 |
| specialized_indexes | Expression index scenario | 0.062 | Index Scan | idx_orders_lower_reference_code | 1 / 3 | 0 |
| seqscan_disabled_forced_index | Forced plan for low-selectivity query | 78.042 | Bitmap Heap Scan, Bitmap Index Scan | idx_orders_completed_created_at | 17182 / 0 | 0 |
| after_vacuum_analyze | Index Only Scan with covering index | 0.883 | Index Only Scan | idx_orders_user_covering | 1 / 37 | 0 |
| brin_without_index | Event time range without BRIN | 40.995 | Gather, Seq Scan | - | 138 / 6790 | 65333 |
| brin_without_index | Correlated id range (PK baseline) | 1.117 | Index Scan | exp_order_events_pkey | 3 / 79 | 0 |
| brin_vs_btree | Event time range with BRIN | 0.585 | Bitmap Heap Scan, Bitmap Index Scan | idx_exp_order_events_occurred_at_brin | 112 / 0 | 0 |
| brin_vs_btree | Correlated id range (PK, BRIN present) | 0.530 | Index Scan | exp_order_events_pkey | 82 / 0 | 0 |
| brin_vs_btree | Event time range with B-Tree | 0.626 | Index Scan | idx_exp_order_events_occurred_at_btree | 73 / 11 | 0 |
| gin_without_index | JSONB containment without GIN | 39.124 | Aggregate, Gather, Aggregate, Seq Scan | - | 13856 / 0 | 50000 |
| gin_without_index | Full-text search without GIN | 5.895 | Aggregate, Seq Scan | - | 512 / 1944 | 40000 |
| gin_with_index | JSONB containment with GIN | 20.489 | Aggregate, Bitmap Heap Scan, Bitmap Index Scan | idx_exp_order_events_payload_gin | 7087 / 0 | 0 |
| gin_with_index | Full-text search with GIN | 2.609 | Aggregate, Bitmap Heap Scan, Bitmap Index Scan | idx_exp_order_notes_search_gin | 2400 / 0 | 0 |
| expression_indexes_exp | lower(event_type) expression | 10.199 | Aggregate, Bitmap Heap Scan, Bitmap Index Scan | idx_exp_order_events_lower_type_expr | 6898 / 99 | 0 |
| expression_indexes_exp | date cast expression | 0.080 | Aggregate, Index Scan | idx_exp_order_events_created_date_expr | 12 / 4 | 0 |
| explain_vs_explain_analyze | EXPLAIN only | 0.000 | Bitmap Heap Scan, Bitmap Index Scan | - | 0 / 0 | 0 |

## Detailed Plans

### baseline

Only the automatic primary key index (orders_pkey) and unique constraint indexes exist. No secondary indexes on orders.

#### [Scenario 1] SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10

```sql
SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10
```

Parameters: `["6c0358ff-40de-4009-93d0-e7cb2bf1e0f8"]`

Execution Time: **46.298 ms**, Planning Time: 0.135 ms

```text
->  Limit (actual time=41.041..46.274 rows=10 loops=1 buffers=shared hit=10834 read=3412 written=0)
  ->  Gather Merge (actual time=41.040..46.271 rows=10 loops=1 buffers=shared hit=10834 read=3412 written=0)
    ->  Sort (actual time=20.055..20.056 rows=10 loops=3 buffers=shared hit=10834 read=3412 written=0)
        Sort Method: top-N heapsort
      ->  Seq Scan on orders (actual time=0.226..19.801 rows=1652 loops=3 buffers=shared hit=10758 read=3412 written=0)
          Rows Removed by Filter: 331681
```

#### [Scenario 2] SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 10

```sql
SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 10
```

Parameters: `["6c0358ff-40de-4009-93d0-e7cb2bf1e0f8"]`

Execution Time: **48.850 ms**, Planning Time: 0.073 ms

```text
->  Limit (actual time=43.750..48.830 rows=10 loops=1 buffers=shared hit=11116 read=3130 written=0)
  ->  Gather Merge (actual time=43.748..48.827 rows=10 loops=1 buffers=shared hit=11116 read=3130 written=0)
    ->  Sort (actual time=23.447..23.448 rows=9 loops=3 buffers=shared hit=11116 read=3130 written=0)
        Sort Method: top-N heapsort
      ->  Seq Scan on orders (actual time=0.438..23.262 rows=884 loops=3 buffers=shared hit=11040 read=3130 written=0)
          Rows Removed by Filter: 332450
```

#### [Scenario 3] SELECT * FROM orders WHERE created_at BETWEEN $1 AND $2

```sql
SELECT * FROM orders WHERE created_at BETWEEN $1 AND $2
```

Parameters: `["2026-12-17T03:41:29.436Z","2026-12-24T10:53:28.149Z"]`

Execution Time: **140.767 ms**, Planning Time: 0.070 ms

```text
->  Gather (actual time=0.366..140.239 rows=19876 loops=1 buffers=shared hit=11322 read=2848 written=0)
  ->  Seq Scan on orders (actual time=0.036..21.503 rows=6625 loops=3 buffers=shared hit=11322 read=2848 written=0)
      Rows Removed by Filter: 326708
```

#### [Scenario 4] SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 20

```sql
SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 20
```

Parameters: `["6c0358ff-40de-4009-93d0-e7cb2bf1e0f8"]`

Execution Time: **46.311 ms**, Planning Time: 0.083 ms

```text
->  Limit (actual time=41.283..46.292 rows=20 loops=1 buffers=shared hit=11586 read=2660 written=0)
  ->  Gather Merge (actual time=41.282..46.289 rows=20 loops=1 buffers=shared hit=11586 read=2660 written=0)
    ->  Sort (actual time=20.657..20.659 rows=18 loops=3 buffers=shared hit=11586 read=2660 written=0)
        Sort Method: top-N heapsort
      ->  Seq Scan on orders (actual time=0.206..20.485 rows=884 loops=3 buffers=shared hit=11510 read=2660 written=0)
          Rows Removed by Filter: 332450
```

#### [Low-selectivity status filter] SELECT * FROM orders WHERE status = 'completed'

```sql
SELECT * FROM orders WHERE status = 'completed'
```

Parameters: `[]`

Execution Time: **84.400 ms**, Planning Time: 0.055 ms

```text
->  Seq Scan on orders (actual time=0.019..71.783 rows=550180 loops=1 buffers=shared hit=11665 read=2505 written=0)
    Rows Removed by Filter: 449820
```

#### [Expression lookup (no expression index)] SELECT id, total FROM orders WHERE lower(reference_code) = $1

```sql
SELECT id, total FROM orders WHERE lower(reference_code) = $1
```

Parameters: `["ord-000000000001"]`

Execution Time: **145.900 ms**, Planning Time: 0.047 ms

```text
->  Gather (actual time=0.398..145.885 rows=1 loops=1 buffers=shared hit=11759 read=2411 written=75)
  ->  Seq Scan on orders (actual time=33.021..75.458 rows=0 loops=3 buffers=shared hit=11759 read=2411 written=75)
      Rows Removed by Filter: 333333
```

### single_column_btree

Isolated single-column B-Tree indexes on user_id, status and created_at. Shows Bitmap Index/Heap Scan and remaining Sort nodes.

#### [Scenario 1] SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10

```sql
SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10
```

Parameters: `["6c0358ff-40de-4009-93d0-e7cb2bf1e0f8"]`

Execution Time: **1.550 ms**, Planning Time: 0.268 ms

```text
->  Limit (actual time=0.090..1.540 rows=10 loops=1 buffers=shared hit=1990 read=21 written=0)
  ->  Index Scan on orders using idx_exp_orders_created_at (Backward) (actual time=0.090..1.539 rows=10 loops=1 buffers=shared hit=1990 read=21 written=0)
      Rows Removed by Filter: 1992
```

#### [Scenario 2] SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 10

```sql
SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 10
```

Parameters: `["6c0358ff-40de-4009-93d0-e7cb2bf1e0f8"]`

Execution Time: **1.889 ms**, Planning Time: 0.121 ms

```text
->  Limit (actual time=0.039..1.875 rows=10 loops=1 buffers=shared hit=3911 read=10 written=0)
  ->  Index Scan on orders using idx_exp_orders_created_at (Backward) (actual time=0.038..1.873 rows=10 loops=1 buffers=shared hit=3911 read=10 written=0)
      Rows Removed by Filter: 3897
```

#### [Scenario 3] SELECT * FROM orders WHERE created_at BETWEEN $1 AND $2

```sql
SELECT * FROM orders WHERE created_at BETWEEN $1 AND $2
```

Parameters: `["2026-12-17T03:41:29.436Z","2026-12-24T10:53:28.149Z"]`

Execution Time: **9.975 ms**, Planning Time: 0.056 ms

```text
->  Bitmap Heap Scan on orders (actual time=2.673..9.416 rows=19876 loops=1 buffers=shared hit=10736 read=71 written=0)
  ->  Bitmap Index Scan using idx_exp_orders_created_at (actual time=1.666..1.666 rows=19876 loops=1 buffers=shared hit=14 read=44 written=0)
```

#### [Scenario 4] SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 20

```sql
SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 20
```

Parameters: `["6c0358ff-40de-4009-93d0-e7cb2bf1e0f8"]`

Execution Time: **2.813 ms**, Planning Time: 0.096 ms

```text
->  Limit (actual time=0.036..2.804 rows=20 loops=1 buffers=shared hit=8444 read=0 written=0)
  ->  Index Scan on orders using idx_exp_orders_created_at (Backward) (actual time=0.035..2.802 rows=20 loops=1 buffers=shared hit=8444 read=0 written=0)
      Rows Removed by Filter: 8398
```

#### [Count by user] SELECT COUNT(*) FROM orders WHERE user_id = $1

```sql
SELECT COUNT(*) FROM orders WHERE user_id = $1
```

Parameters: `["6c0358ff-40de-4009-93d0-e7cb2bf1e0f8"]`

Execution Time: **0.490 ms**, Planning Time: 0.062 ms

```text
->  Aggregate (actual time=0.477..0.477 rows=1 loops=1 buffers=shared hit=1 read=8 written=0)
  ->  Index Only Scan on orders using idx_exp_orders_user_id (Forward) (actual time=0.083..0.332 rows=4956 loops=1 buffers=shared hit=1 read=8 written=0)
      Heap Fetches: 0
```

### production_indexes

Recommended production indexes from migrations: (user_id, created_at DESC), (user_id, status, created_at DESC), (created_at), UNIQUE(reference_code), and concurrently-created partial index.

#### [Scenario 1] SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10

```sql
SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10
```

Parameters: `["6c0358ff-40de-4009-93d0-e7cb2bf1e0f8"]`

Execution Time: **0.069 ms**, Planning Time: 0.919 ms

```text
->  Limit (actual time=0.050..0.058 rows=10 loops=1 buffers=shared hit=10 read=3 written=0)
  ->  Index Scan on orders using idx_orders_user_created (Forward) (actual time=0.050..0.057 rows=10 loops=1 buffers=shared hit=10 read=3 written=0)
```

#### [Scenario 2] SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 10

```sql
SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 10
```

Parameters: `["6c0358ff-40de-4009-93d0-e7cb2bf1e0f8"]`

Execution Time: **0.072 ms**, Planning Time: 0.068 ms

```text
->  Limit (actual time=0.060..0.065 rows=10 loops=1 buffers=shared hit=10 read=3 written=0)
  ->  Index Scan on orders using idx_orders_user_status_created (Forward) (actual time=0.060..0.064 rows=10 loops=1 buffers=shared hit=10 read=3 written=0)
```

#### [Scenario 3] SELECT * FROM orders WHERE created_at BETWEEN $1 AND $2

```sql
SELECT * FROM orders WHERE created_at BETWEEN $1 AND $2
```

Parameters: `["2026-12-17T03:41:29.436Z","2026-12-24T10:53:28.149Z"]`

Execution Time: **10.839 ms**, Planning Time: 0.099 ms

```text
->  Bitmap Heap Scan on orders (actual time=2.905..10.269 rows=19876 loops=1 buffers=shared hit=10752 read=55 written=0)
  ->  Bitmap Index Scan using idx_orders_created_at (actual time=1.866..1.866 rows=19876 loops=1 buffers=shared hit=3 read=55 written=0)
```

#### [Scenario 4] SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 20

```sql
SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 20
```

Parameters: `["6c0358ff-40de-4009-93d0-e7cb2bf1e0f8"]`

Execution Time: **0.035 ms**, Planning Time: 0.095 ms

```text
->  Limit (actual time=0.020..0.026 rows=20 loops=1 buffers=shared hit=23 read=0 written=0)
  ->  Index Scan on orders using idx_orders_user_status_created (Forward) (actual time=0.020..0.025 rows=20 loops=1 buffers=shared hit=23 read=0 written=0)
```

#### [Unique index lookup] SELECT id, total FROM orders WHERE reference_code = $1

```sql
SELECT id, total FROM orders WHERE reference_code = $1
```

Parameters: `["ORD-000000000001"]`

Execution Time: **0.127 ms**, Planning Time: 0.045 ms

```text
->  Index Scan on orders using idx_orders_reference_code (Forward) (actual time=0.119..0.120 rows=1 loops=1 buffers=shared hit=0 read=4 written=0)
```

#### [Concurrently-created partial index query] SELECT id, user_id, total, created_at FROM orders WHERE status = 'completed' ORDER BY created_at DESC LIMIT 20

```sql
SELECT id, user_id, total, created_at FROM orders WHERE status = 'completed' ORDER BY created_at DESC LIMIT 20
```

Parameters: `[]`

Execution Time: **0.032 ms**, Planning Time: 0.069 ms

```text
->  Limit (actual time=0.013..0.024 rows=20 loops=1 buffers=shared hit=23 read=0 written=0)
  ->  Index Scan on orders using idx_orders_completed_created_at (Forward) (actual time=0.013..0.023 rows=20 loops=1 buffers=shared hit=23 read=0 written=0)
```

#### [Low-selectivity status filter (planner ignores index)] SELECT * FROM orders WHERE status = 'completed'

```sql
SELECT * FROM orders WHERE status = 'completed'
```

Parameters: `[]`

Execution Time: **81.966 ms**, Planning Time: 0.048 ms

```text
->  Seq Scan on orders (actual time=0.015..69.265 rows=550180 loops=1 buffers=shared hit=13953 read=217 written=0)
    Rows Removed by Filter: 449820
```

### status_first_composite_order

Alternative order (status, user_id, created_at DESC). Because Scenario 2/4 constrain BOTH status and user_id with equality, this order is equally efficient there. However the leftmost prefix no longer starts with user_id, so Scenario 1 (user_id only) cannot use it.

#### [Scenario 1 (user_id only)] SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10

```sql
SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10
```

Parameters: `["6c0358ff-40de-4009-93d0-e7cb2bf1e0f8"]`

Execution Time: **0.031 ms**, Planning Time: 0.673 ms

```text
->  Limit (actual time=0.013..0.021 rows=10 loops=1 buffers=shared hit=13 read=0 written=0)
  ->  Index Scan on orders using idx_orders_user_created (Forward) (actual time=0.012..0.020 rows=10 loops=1 buffers=shared hit=13 read=0 written=0)
```

#### [Scenario 2 (user_id + status)] SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 10

```sql
SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 10
```

Parameters: `["6c0358ff-40de-4009-93d0-e7cb2bf1e0f8"]`

Execution Time: **0.085 ms**, Planning Time: 0.081 ms

```text
->  Limit (actual time=0.069..0.076 rows=10 loops=1 buffers=shared hit=10 read=3 written=0)
  ->  Index Scan on orders using idx_exp_status_user_created (Forward) (actual time=0.069..0.075 rows=10 loops=1 buffers=shared hit=10 read=3 written=0)
```

#### [Scenario 4 (user_id + status, limit 20)] SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 20

```sql
SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 20
```

Parameters: `["6c0358ff-40de-4009-93d0-e7cb2bf1e0f8"]`

Execution Time: **0.032 ms**, Planning Time: 0.072 ms

```text
->  Limit (actual time=0.012..0.023 rows=20 loops=1 buffers=shared hit=23 read=0 written=0)
  ->  Index Scan on orders using idx_exp_status_user_created (Forward) (actual time=0.011..0.022 rows=20 loops=1 buffers=shared hit=23 read=0 written=0)
```

### date_first_composite_order

Column order (created_at DESC, user_id, status). The leading created_at column cannot be constrained by equality, so the planner must scan many date-ordered entries and filter user_id/status.

#### [Scenario 1 (user_id only)] SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10

```sql
SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10
```

Parameters: `["6c0358ff-40de-4009-93d0-e7cb2bf1e0f8"]`

Execution Time: **0.032 ms**, Planning Time: 0.818 ms

```text
->  Limit (actual time=0.014..0.022 rows=10 loops=1 buffers=shared hit=13 read=0 written=0)
  ->  Index Scan on orders using idx_orders_user_created (Forward) (actual time=0.013..0.021 rows=10 loops=1 buffers=shared hit=13 read=0 written=0)
```

#### [Scenario 4 (user_id + status)] SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 20

```sql
SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 20
```

Parameters: `["6c0358ff-40de-4009-93d0-e7cb2bf1e0f8"]`

Execution Time: **0.053 ms**, Planning Time: 0.085 ms

```text
->  Limit (actual time=0.013..0.043 rows=20 loops=1 buffers=shared hit=43 read=0 written=0)
  ->  Index Scan on orders using idx_orders_user_created (Forward) (actual time=0.012..0.042 rows=20 loops=1 buffers=shared hit=43 read=0 written=0)
      Rows Removed by Filter: 20
```

### specialized_indexes

Partial index (completed orders), covering index with INCLUDE for Index Only Scan, and expression index on lower(reference_code).

#### [Partial index scenario] SELECT user_id, created_at FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 20

```sql
SELECT user_id, created_at FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 20
```

Parameters: `["6c0358ff-40de-4009-93d0-e7cb2bf1e0f8"]`

Execution Time: **0.064 ms**, Planning Time: 1.244 ms

```text
->  Limit (actual time=0.051..0.054 rows=20 loops=1 buffers=shared hit=1 read=3 written=0)
  ->  Index Only Scan on orders using idx_completed_orders_user_created (Forward) (actual time=0.051..0.053 rows=20 loops=1 buffers=shared hit=1 read=3 written=0)
      Heap Fetches: 0
```

#### [Covering index scenario] SELECT user_id, status, total FROM orders WHERE user_id = $1

```sql
SELECT user_id, status, total FROM orders WHERE user_id = $1
```

Parameters: `["6c0358ff-40de-4009-93d0-e7cb2bf1e0f8"]`

Execution Time: **0.947 ms**, Planning Time: 0.060 ms

```text
->  Index Only Scan on orders using idx_orders_user_covering (Forward) (actual time=0.055..0.821 rows=4956 loops=1 buffers=shared hit=1 read=37 written=0)
    Heap Fetches: 0
```

#### [Expression index scenario] SELECT id, total FROM orders WHERE lower(reference_code) = $1

```sql
SELECT id, total FROM orders WHERE lower(reference_code) = $1
```

Parameters: `["ord-000000000001"]`

Execution Time: **0.062 ms**, Planning Time: 0.066 ms

```text
->  Index Scan on orders using idx_orders_lower_reference_code (Forward) (actual time=0.055..0.056 rows=1 loops=1 buffers=shared hit=1 read=3 written=0)
```

### seqscan_disabled_forced_index

enable_seqscan = off does not remove Seq Scan, it only adds a large cost penalty. Demonstrates that an existing index is not guaranteed to be used.

#### [Forced plan for low-selectivity query] SELECT * FROM orders WHERE status = 'completed'

```sql
SELECT * FROM orders WHERE status = 'completed'
```

Parameters: `[]`

Execution Time: **78.042 ms**, Planning Time: 0.849 ms

```text
->  Bitmap Heap Scan on orders (actual time=18.206..65.241 rows=550180 loops=1 buffers=shared hit=15676 read=0 written=0)
  ->  Bitmap Index Scan using idx_orders_completed_created_at (actual time=16.591..16.592 rows=550180 loops=1 buffers=shared hit=1506 read=0 written=0)
```

### after_vacuum_analyze

After VACUUM (ANALYZE), the visibility map is up to date so Index Only Scan can avoid heap fetches with a covering index.

#### [Index Only Scan with covering index] SELECT user_id, status, total FROM orders WHERE user_id = $1

```sql
SELECT user_id, status, total FROM orders WHERE user_id = $1
```

Parameters: `["6c0358ff-40de-4009-93d0-e7cb2bf1e0f8"]`

Execution Time: **0.883 ms**, Planning Time: 1.375 ms

```text
->  Index Only Scan on orders using idx_orders_user_covering (Forward) (actual time=0.050..0.736 rows=4956 loops=1 buffers=shared hit=1 read=37 written=0)
    Heap Fetches: 0
```

### brin_without_index

exp_order_events with BRIN dropped (sequential scan baseline).

#### [Event time range without BRIN] SELECT * FROM exp_order_events WHERE occurred_at BETWEEN $1 AND $2

```sql
SELECT * FROM exp_order_events WHERE occurred_at BETWEEN $1 AND $2
```

Parameters: `["2026-12-17T03:41:29.436Z","2026-12-24T10:53:28.149Z"]`

Execution Time: **40.995 ms**, Planning Time: 0.719 ms

```text
->  Gather (actual time=14.793..40.876 rows=4000 loops=1 buffers=shared hit=69 read=3395 written=3)
  ->  Seq Scan on exp_order_events (actual time=4.827..4.909 rows=1333 loops=3 buffers=shared hit=69 read=3395 written=3)
      Rows Removed by Filter: 65333
```

#### [Correlated id range (PK baseline)] SELECT * FROM exp_order_events WHERE id BETWEEN $1 AND $2

```sql
SELECT * FROM exp_order_events WHERE id BETWEEN $1 AND $2
```

Parameters: `[1,4000]`

Execution Time: **1.117 ms**, Planning Time: 0.327 ms

```text
->  Index Scan on exp_order_events using exp_order_events_pkey (Forward) (actual time=0.045..1.014 rows=4000 loops=1 buffers=shared hit=3 read=79 written=0)
```

### brin_vs_btree

BRIN on time-correlated append-only events vs B-Tree on the same column. BRIN is tiny (24 kB) but rechecks rows; B-Tree (4408 kB) stores exact row pointers.

#### [Event time range with BRIN] SELECT * FROM exp_order_events WHERE occurred_at BETWEEN $1 AND $2

```sql
SELECT * FROM exp_order_events WHERE occurred_at BETWEEN $1 AND $2
```

Parameters: `["2026-12-17T03:41:29.436Z","2026-12-24T10:53:28.149Z"]`

Execution Time: **0.585 ms**, Planning Time: 0.620 ms

```text
->  Bitmap Heap Scan on exp_order_events (actual time=0.134..0.481 rows=4000 loops=1 buffers=shared hit=104 read=0 written=0)
  ->  Bitmap Index Scan using idx_exp_order_events_occurred_at_brin (actual time=0.040..0.040 rows=960 loops=1 buffers=shared hit=8 read=0 written=0)
```

#### [Correlated id range (PK, BRIN present)] SELECT * FROM exp_order_events WHERE id BETWEEN $1 AND $2

```sql
SELECT * FROM exp_order_events WHERE id BETWEEN $1 AND $2
```

Parameters: `[1,4000]`

Execution Time: **0.530 ms**, Planning Time: 0.074 ms

```text
->  Index Scan on exp_order_events using exp_order_events_pkey (Forward) (actual time=0.015..0.412 rows=4000 loops=1 buffers=shared hit=82 read=0 written=0)
```

#### [Event time range with B-Tree] SELECT * FROM exp_order_events WHERE occurred_at BETWEEN $1 AND $2

```sql
SELECT * FROM exp_order_events WHERE occurred_at BETWEEN $1 AND $2
```

Parameters: `["2026-12-17T03:41:29.436Z","2026-12-24T10:53:28.149Z"]`

Execution Time: **0.626 ms**, Planning Time: 0.242 ms

```text
->  Index Scan on exp_order_events using idx_exp_order_events_occurred_at_btree (Forward) (actual time=0.026..0.507 rows=4000 loops=1 buffers=shared hit=73 read=11 written=0)
```

### gin_without_index

GIN indexes dropped on experimental JSONB and full-text columns.

#### [JSONB containment without GIN] SELECT COUNT(*) FROM exp_order_events WHERE payload @> '{"channel":"web"}'::jsonb

```sql
SELECT COUNT(*) FROM exp_order_events WHERE payload @> '{"channel":"web"}'::jsonb
```

Parameters: `[]`

Execution Time: **39.124 ms**, Planning Time: 0.554 ms

```text
->  Aggregate (actual time=35.241..39.092 rows=1 loops=1 buffers=shared hit=3464 read=0 written=0)
  ->  Gather (actual time=35.111..39.087 rows=3 loops=1 buffers=shared hit=3464 read=0 written=0)
    ->  Aggregate (actual time=11.909..11.909 rows=1 loops=3 buffers=shared hit=3464 read=0 written=0)
      ->  Seq Scan on exp_order_events (actual time=0.010..11.320 rows=16667 loops=3 buffers=shared hit=3464 read=0 written=0)
          Rows Removed by Filter: 50000
```

#### [Full-text search without GIN] SELECT COUNT(*) FROM exp_order_notes WHERE search_vector @@ to_tsquery('english', 'delayed')

```sql
SELECT COUNT(*) FROM exp_order_notes WHERE search_vector @@ to_tsquery('english', 'delayed')
```

Parameters: `[]`

Execution Time: **5.895 ms**, Planning Time: 5.496 ms

```text
->  Aggregate (actual time=5.874..5.875 rows=1 loops=1 buffers=shared hit=256 read=972 written=0)
  ->  Seq Scan on exp_order_notes (actual time=0.074..5.555 rows=10000 loops=1 buffers=shared hit=256 read=972 written=0)
      Rows Removed by Filter: 40000
```

### gin_with_index

GIN indexes on jsonb payload and generated tsvector column enable containment and full-text search via Bitmap Index Scan.

#### [JSONB containment with GIN] SELECT COUNT(*) FROM exp_order_events WHERE payload @> '{"channel":"web"}'::jsonb

```sql
SELECT COUNT(*) FROM exp_order_events WHERE payload @> '{"channel":"web"}'::jsonb
```

Parameters: `[]`

Execution Time: **20.489 ms**, Planning Time: 0.742 ms

```text
->  Aggregate (actual time=20.414..20.415 rows=1 loops=1 buffers=shared hit=3512 read=0 written=0)
  ->  Bitmap Heap Scan on exp_order_events (actual time=4.042..18.889 rows=50000 loops=1 buffers=shared hit=3512 read=0 written=0)
    ->  Bitmap Index Scan using idx_exp_order_events_payload_gin (actual time=3.750..3.750 rows=50000 loops=1 buffers=shared hit=63 read=0 written=0)
```

#### [Full-text search with GIN] SELECT COUNT(*) FROM exp_order_notes WHERE search_vector @@ to_tsquery('english', 'delayed')

```sql
SELECT COUNT(*) FROM exp_order_notes WHERE search_vector @@ to_tsquery('english', 'delayed')
```

Parameters: `[]`

Execution Time: **2.609 ms**, Planning Time: 1.055 ms

```text
->  Aggregate (actual time=2.588..2.588 rows=1 loops=1 buffers=shared hit=1197 read=0 written=0)
  ->  Bitmap Heap Scan on exp_order_notes (actual time=0.684..2.285 rows=10000 loops=1 buffers=shared hit=1197 read=0 written=0)
    ->  Bitmap Index Scan using idx_exp_order_notes_search_gin (actual time=0.590..0.590 rows=10000 loops=1 buffers=shared hit=6 read=0 written=0)
```

### expression_indexes_exp

Expression indexes on exp_order_events for lower(event_type) and (occurred_at::date). Query must match the exact expression.

#### [lower(event_type) expression] SELECT COUNT(*) FROM exp_order_events WHERE lower(event_type) = 'paid'

```sql
SELECT COUNT(*) FROM exp_order_events WHERE lower(event_type) = 'paid'
```

Parameters: `[]`

Execution Time: **10.199 ms**, Planning Time: 0.158 ms

```text
->  Aggregate (actual time=10.141..10.141 rows=1 loops=1 buffers=shared hit=3449 read=33 written=0)
  ->  Bitmap Heap Scan on exp_order_events (actual time=1.430..8.864 rows=40000 loops=1 buffers=shared hit=3449 read=33 written=0)
    ->  Bitmap Index Scan using idx_exp_order_events_lower_type_expr (actual time=1.118..1.119 rows=40000 loops=1 buffers=shared hit=0 read=33 written=0)
```

#### [date cast expression] SELECT COUNT(*) FROM exp_order_events WHERE (occurred_at AT TIME ZONE 'UTC')::date = $1::date

```sql
SELECT COUNT(*) FROM exp_order_events WHERE (occurred_at AT TIME ZONE 'UTC')::date = $1::date
```

Parameters: `["2025-12-24"]`

Execution Time: **0.080 ms**, Planning Time: 0.087 ms

```text
->  Aggregate (actual time=0.067..0.068 rows=1 loops=1 buffers=shared hit=6 read=2 written=0)
  ->  Index Scan on exp_order_events using idx_exp_order_events_created_date_expr (Forward) (actual time=0.034..0.057 rows=299 loops=1 buffers=shared hit=6 read=2 written=0)
```

### explain_vs_explain_analyze

EXPLAIN only estimates rows/cost without executing the query. EXPLAIN ANALYZE executes it and reports actual rows, time and buffers.

#### [EXPLAIN only] SELECT * FROM orders WHERE created_at BETWEEN $1 AND $2

```sql
SELECT * FROM orders WHERE created_at BETWEEN $1 AND $2
```

Parameters: `["2026-12-17T03:41:29.436Z","2026-12-24T10:53:28.149Z"]`

Execution Time: **0.000 ms**, Planning Time: 0.000 ms

```text
->  Bitmap Heap Scan on orders
  ->  Bitmap Index Scan using idx_orders_created_at
```

## Index Inventory (pg_indexes)

| Table | Index | Definition |
|---|---|---|
| exp_order_events | exp_order_events_pkey | `CREATE UNIQUE INDEX exp_order_events_pkey ON public.exp_order_events USING btree (id)` |
| exp_order_events | idx_exp_order_events_created_date_expr | `CREATE INDEX idx_exp_order_events_created_date_expr ON public.exp_order_events USING btree ((((occurred_at AT TIME ZONE 'UTC'::text))::date))` |
| exp_order_events | idx_exp_order_events_lower_type_expr | `CREATE INDEX idx_exp_order_events_lower_type_expr ON public.exp_order_events USING btree (lower((event_type)::text))` |
| exp_order_events | idx_exp_order_events_occurred_at_brin | `CREATE INDEX idx_exp_order_events_occurred_at_brin ON public.exp_order_events USING brin (occurred_at) WITH (pages_per_range='32')` |
| exp_order_events | idx_exp_order_events_payload_gin | `CREATE INDEX idx_exp_order_events_payload_gin ON public.exp_order_events USING gin (payload)` |
| exp_order_notes | exp_order_notes_pkey | `CREATE UNIQUE INDEX exp_order_notes_pkey ON public.exp_order_notes USING btree (id)` |
| exp_order_notes | idx_exp_order_notes_search_gin | `CREATE INDEX idx_exp_order_notes_search_gin ON public.exp_order_notes USING gin (search_vector)` |
| migrations | PK_8c82d7f526340ab734260ea46be | `CREATE UNIQUE INDEX "PK_8c82d7f526340ab734260ea46be" ON public.migrations USING btree (id)` |
| orders | idx_orders_completed_created_at | `CREATE INDEX idx_orders_completed_created_at ON public.orders USING btree (created_at DESC) WHERE ((status)::text = 'completed'::text)` |
| orders | idx_orders_created_at | `CREATE INDEX idx_orders_created_at ON public.orders USING btree (created_at)` |
| orders | idx_orders_reference_code | `CREATE UNIQUE INDEX idx_orders_reference_code ON public.orders USING btree (reference_code)` |
| orders | idx_orders_user_created | `CREATE INDEX idx_orders_user_created ON public.orders USING btree (user_id, created_at DESC)` |
| orders | idx_orders_user_status_created | `CREATE INDEX idx_orders_user_status_created ON public.orders USING btree (user_id, status, created_at DESC)` |
| orders | orders_pkey | `CREATE UNIQUE INDEX orders_pkey ON public.orders USING btree (id)` |
| users | uq_users_email | `CREATE UNIQUE INDEX uq_users_email ON public.users USING btree (email)` |
| users | users_pkey | `CREATE UNIQUE INDEX users_pkey ON public.users USING btree (id)` |

## Index Sizes and Usage (pg_stat_user_indexes)

```text
[
  {
    "table_name": "orders",
    "index_name": "idx_orders_user_status_created",
    "index_size": "55 MB",
    "idx_scan": "0",
    "idx_tup_read": "0",
    "idx_tup_fetch": "0"
  },
  {
    "table_name": "orders",
    "index_name": "idx_orders_user_created",
    "index_size": "39 MB",
    "idx_scan": "4",
    "idx_tup_read": "70",
    "idx_tup_fetch": "70"
  },
  {
    "table_name": "orders",
    "index_name": "idx_orders_reference_code",
    "index_size": "39 MB",
    "idx_scan": "1",
    "idx_tup_read": "1",
    "idx_tup_fetch": "1"
  },
  {
    "table_name": "orders",
    "index_name": "orders_pkey",
    "index_size": "38 MB",
    "idx_scan": "0",
    "idx_tup_read": "0",
    "idx_tup_fetch": "0"
  },
  {
    "table_name": "orders",
    "index_name": "idx_orders_created_at",
    "index_size": "21 MB",
    "idx_scan": "2",
    "idx_tup_read": "19877",
    "idx_tup_fetch": "0"
  },
  {
    "table_name": "orders",
    "index_name": "idx_orders_completed_created_at",
    "index_size": "12 MB",
    "idx_scan": "2",
    "idx_tup_read": "550200",
    "idx_tup_fetch": "20"
  },
  {
    "table_name": "exp_order_events",
    "index_name": "idx_exp_order_events_payload_gin",
    "index_size": "4608 kB",
    "idx_scan": "0",
    "idx_tup_read": "0",
    "idx_tup_fetch": "0"
  },
  {
    "table_name": "exp_order_events",
    "index_name": "exp_order_events_pkey",
    "index_size": "4408 kB",
    "idx_scan": "20",
    "idx_tup_read": "32012",
    "idx_tup_fetch": "32000"
  },
  {
    "table_name": "exp_order_notes",
    "index_name": "idx_exp_order_notes_search_gin",
    "index_size": "3280 kB",
    "idx_scan": "0",
    "idx_tup_read": "0",
    "idx_tup_fetch": "0"
  },
  {
    "table_name": "exp_order_events",
    "index_name": "idx_exp_order_events_created_date_expr",
    "index_size": "1480 kB",
    "idx_scan": "2",
    "idx_tup_read": "598",
    "idx_tup_fetch": "598"
  },
  {
    "table_name": "exp_order_events",
    "index_name": "idx_exp_order_events_lower_type_expr",
    "index_size": "1296 kB",
    "idx_scan": "2",
    "idx_tup_read": "80000",
    "idx_tup_fetch": "0"
  },
  {
    "table_name": "exp_order_notes",
    "index_name": "exp_order_notes_pkey",
    "index_size": "1112 kB",
    "idx_scan": "0",
    "idx_tup_read": "0",
    "idx_tup_fetch": "0"
  },
  {
    "table_name": "users",
    "index_name": "uq_users_email",
    "index_size": "352 kB",
    "idx_scan": "0",
    "idx_tup_read": "0",
    "idx_tup_fetch": "0"
  },
  {
    "table_name": "users",
    "index_name": "users_pkey",
    "index_size": "200 kB",
    "idx_scan": "1000000",
    "idx_tup_read": "1000000",
    "idx_tup_fetch": "1000000"
  },
  {
    "table_name": "exp_order_events",
    "index_name": "idx_exp_order_events_occurred_at_brin",
    "index_size": "24 kB",
    "idx_scan": "0",
    "idx_tup_read": "0",
    "idx_tup_fetch": "0"
  },
  {
    "table_name": "migrations",
    "index_name": "PK_8c82d7f526340ab734260ea46be",
    "index_size": "16 kB",
    "idx_scan": "3",
    "idx_tup_read": "4",
    "idx_tup_fetch": "4"
  }
]
```

## Table Statistics (pg_stat_user_tables)

```text
[
  {
    "table_name": "exp_order_events",
    "table_size": "27 MB",
    "seq_scan": "168",
    "idx_scan": "24",
    "n_tup_ins": "200000",
    "n_tup_upd": "0",
    "n_tup_del": "0",
    "n_live_tup": "200000",
    "n_dead_tup": "0",
    "last_vacuum": null,
    "last_autovacuum": "2026-12-24T10:56:00.692Z",
    "last_analyze": "2026-12-24T11:02:04.134Z",
    "last_autoanalyze": null
  },
  {
    "table_name": "exp_order_notes",
    "table_size": "9824 kB",
    "seq_scan": "11",
    "idx_scan": "0",
    "n_tup_ins": "50000",
    "n_tup_upd": "0",
    "n_tup_del": "0",
    "n_live_tup": "50000",
    "n_dead_tup": "0",
    "last_vacuum": null,
    "last_autovacuum": "2026-12-24T10:55:55.427Z",
    "last_analyze": "2026-12-24T11:02:04.241Z",
    "last_autoanalyze": null
  },
  {
    "table_name": "migrations",
    "table_size": "8192 bytes",
    "seq_scan": "1",
    "idx_scan": "3",
    "n_tup_ins": "4",
    "n_tup_upd": "0",
    "n_tup_del": "0",
    "n_live_tup": "4",
    "n_dead_tup": "0",
    "last_vacuum": null,
    "last_autovacuum": null,
    "last_analyze": null,
    "last_autoanalyze": null
  },
  {
    "table_name": "orders",
    "table_size": "111 MB",
    "seq_scan": "283",
    "idx_scan": "9",
    "n_tup_ins": "1000000",
    "n_tup_upd": "0",
    "n_tup_del": "0",
    "n_live_tup": "1000000",
    "n_dead_tup": "0",
    "last_vacuum": "2026-12-24T11:02:01.417Z",
    "last_autovacuum": "2026-12-24T10:55:52.514Z",
    "last_analyze": "2026-12-24T11:02:02.448Z",
    "last_autoanalyze": null
  },
  {
    "table_name": "users",
    "table_size": "456 kB",
    "seq_scan": "4",
    "idx_scan": "1000000",
    "n_tup_ins": "5000",
    "n_tup_upd": "0",
    "n_tup_del": "0",
    "n_live_tup": "5000",
    "n_dead_tup": "0",
    "last_vacuum": null,
    "last_autovacuum": "2026-12-24T10:55:52.629Z",
    "last_analyze": "2026-12-24T10:55:05.530Z",
    "last_autoanalyze": null
  }
]
```
