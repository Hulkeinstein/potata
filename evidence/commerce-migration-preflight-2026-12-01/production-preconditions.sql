-- Authenticated Supabase SQL Editor main Production. Metadata/aggregates only.
BEGIN READ ONLY;
SET LOCAL statement_timeout='10s';
SELECT 'runtime' AS section,jsonb_build_object('database',current_database(),'version',current_setting('server_version'),'readOnly',current_setting('transaction_read_only'))::text AS result
UNION ALL SELECT 'history',jsonb_build_object('rows',count(*),'applied',count(*) FILTER(WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL),'unfinished',count(*) FILTER(WHERE finished_at IS NULL AND rolled_back_at IS NULL),'rolledBack',count(*) FILTER(WHERE rolled_back_at IS NOT NULL),'latest',max(migration_name),'checksumDigest',md5(string_agg(migration_name||'|'||checksum,E'\n' ORDER BY migration_name COLLATE "C")))::text FROM public."_prisma_migrations"
UNION ALL SELECT 'orders',jsonb_build_object('rows',count(*),'pending',count(*) FILTER(WHERE status='PENDING'),'nullKeys',count(*) FILTER(WHERE "idempotencyKey" IS NULL),'duplicateUserKeys',(SELECT count(*) FROM(SELECT "userId","idempotencyKey" FROM public."Order" WHERE "idempotencyKey" IS NOT NULL GROUP BY 1,2 HAVING count(*)>1)d))::text FROM public."Order"
UNION ALL SELECT 'legacy_index',jsonb_build_object('definition',pg_get_indexdef(i.indexrelid),'valid',i.indisvalid,'unique',i.indisunique,'constraintOwned',EXISTS(SELECT 1 FROM pg_constraint co WHERE co.conindid=i.indexrelid))::text FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='Order_idempotencyKey_key'
UNION ALL SELECT 'new_tables',jsonb_build_object('reservation',to_regclass('public."OrderReservation"'),'attempt',to_regclass('public."PaymentAttempt"'),'event',to_regclass('public."PaymentEvent"'),'review',to_regclass('public."PaymentReviewRecord"'))::text
UNION ALL SELECT 'affected_sizes',jsonb_object_agg(c.relname,pg_total_relation_size(c.oid))::text FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN('Order','User','ProductVariant') AND c.relkind='r'
UNION ALL SELECT 'activity',jsonb_build_object('active',count(*) FILTER(WHERE state='active'),'idleInTransaction',count(*) FILTER(WHERE state LIKE 'idle in transaction%'),'oldestTransactionSeconds',coalesce(max(extract(epoch FROM now()-xact_start)),0))::text FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid();
ROLLBACK;

BEGIN READ ONLY;
SELECT migration_name,checksum FROM public."_prisma_migrations" ORDER BY migration_name COLLATE "C";
ROLLBACK;
