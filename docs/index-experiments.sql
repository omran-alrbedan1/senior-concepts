-- Copy-paste SQL laboratory for PostgreSQL indexing.
-- Run against database_indexing_db after `npm run migration:run` and `npm run seed -- --orders=1000000 --experimental`.

-- 0. Inspect baseline catalog
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;

-- 1. Primary Key index (automatic)
--    orders_pkey and users_pkey are unique B-Tree indexes created by PRIMARY KEY.
SELECT * FROM orders WHERE id = '00000000-0000-4000-8000-000000000000';
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE id = '00000000-0000-4000-8000-000000000000';

-- 2. Four core scenarios (run with and without secondary indexes)
-- Scenario 1
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM orders WHERE user_id = '6c0358ff-40de-4009-93d0-e7cb2bf1e0f8'
ORDER BY created_at DESC LIMIT 10;

-- Scenario 2
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM orders WHERE user_id = '6c0358ff-40de-4009-93d0-e7cb2bf1e0f8'
  AND status = 'completed'
ORDER BY created_at DESC LIMIT 10;

-- Scenario 3 (narrow vs wide date range)
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM orders WHERE created_at BETWEEN '2026-12-17' AND '2026-12-24';

-- Scenario 4
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM orders WHERE user_id = '6c0358ff-40de-4009-93d0-e7cb2bf1e0f8'
  AND status = 'completed'
ORDER BY created_at DESC LIMIT 20;

-- 3. Single-column B-Tree experiments (drop production indexes first to isolate)
CREATE INDEX idx_exp_orders_user_id ON orders (user_id);
CREATE INDEX idx_exp_orders_status ON orders (status);
CREATE INDEX idx_exp_orders_created_at ON orders (created_at);
ANALYZE orders;
DROP INDEX idx_exp_orders_user_id, idx_exp_orders_status, idx_exp_orders_created_at;

-- 4. Composite index column ordering & leftmost prefix
CREATE INDEX idx_exp_status_user_created ON orders (status, user_id, created_at DESC);
CREATE INDEX idx_exp_created_user_status ON orders (created_at DESC, user_id, status);
ANALYZE orders;
-- Compare Scenario 1 (user_id only) and Scenario 4 across orders.
DROP INDEX idx_exp_status_user_created, idx_exp_created_user_status;

-- 5. Unique index
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_reference_code ON orders (reference_code);
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE reference_code = 'ORD-000000000001';

-- 6. Partial index
CREATE INDEX idx_completed_orders_user_created
ON orders (user_id, created_at DESC)
WHERE status = 'completed';
EXPLAIN (ANALYZE, BUFFERS)
SELECT user_id, created_at FROM orders
WHERE user_id = '6c0358ff-40de-4009-93d0-e7cb2bf1e0f8' AND status = 'completed'
ORDER BY created_at DESC LIMIT 20;
DROP INDEX idx_completed_orders_user_created;

-- 7. Covering index & Index Only Scan
CREATE INDEX idx_orders_user_covering ON orders (user_id) INCLUDE (status, total);
VACUUM (ANALYZE) orders;
EXPLAIN (ANALYZE, BUFFERS)
SELECT user_id, status, total FROM orders
WHERE user_id = '6c0358ff-40de-4009-93d0-e7cb2bf1e0f8';
-- Look for "Heap Fetches: 0".
DROP INDEX idx_orders_user_covering;

-- 8. Expression index
CREATE INDEX idx_orders_lower_reference_code ON orders (lower(reference_code));
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, total FROM orders WHERE lower(reference_code) = 'ord-000000000001';
DROP INDEX idx_orders_lower_reference_code;

-- 9. Planner choosing Seq Scan despite existing index (low selectivity)
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE status = 'completed';
SET enable_seqscan = off;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE status = 'completed';
RESET enable_seqscan;

-- 10. BRIN on isolated append-only event table (24 kB vs 4408 kB B-Tree)
DROP INDEX idx_exp_order_events_occurred_at_brin;
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM exp_order_events WHERE occurred_at BETWEEN '2026-12-17' AND '2026-12-24';
CREATE INDEX idx_exp_order_events_occurred_at_brin
ON exp_order_events USING BRIN (occurred_at) WITH (pages_per_range = 32);
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM exp_order_events WHERE occurred_at BETWEEN '2026-12-17' AND '2026-12-24';
SELECT pg_size_pretty(pg_relation_size('idx_exp_order_events_occurred_at_brin'));

-- 11. GIN for JSONB and full-text search
EXPLAIN (ANALYZE, BUFFERS)
SELECT COUNT(*) FROM exp_order_events WHERE payload @> '{"channel":"web"}'::jsonb;
EXPLAIN (ANALYZE, BUFFERS)
SELECT COUNT(*) FROM exp_order_notes
WHERE search_vector @@ to_tsquery('english', 'delayed');

-- 12. Concurrent index creation — cannot run inside a transaction block
BEGIN;
CREATE INDEX CONCURRENTLY idx_orders_tx_demo ON orders (status); -- ERROR 25001
ROLLBACK;
CREATE INDEX CONCURRENTLY idx_orders_completed_created_at
ON orders (created_at DESC) WHERE status = 'completed';
DROP INDEX CONCURRENTLY idx_orders_completed_created_at;

-- 13. Index size / usage / bloat monitoring
SELECT indexrelname,
       pg_size_pretty(pg_relation_size(indexrelid)) AS index_size,
       idx_scan, idx_tup_read, idx_tup_fetch
FROM pg_stat_user_indexes
ORDER BY pg_relation_size(indexrelid) DESC;

SELECT relname, pg_size_pretty(pg_relation_size(relid)) AS table_size,
       seq_scan, idx_scan, n_live_tup, n_dead_tup,
       last_vacuum, last_analyze
FROM pg_stat_user_tables
ORDER BY relname;
