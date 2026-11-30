-- Executed through authenticated Supabase SQL Editor, main PRODUCTION.
BEGIN READ ONLY;
SELECT p.id, p.name, p.price, p."isActive", count(v.id) AS variant_count,
coalesce(sum(v.stock),0) AS stock_total,
count(v.id) FILTER (WHERE v.stock > 0 AND NOT v."isManuallySoldOut") AS purchasable_options,
count(v.id) FILTER (WHERE v.stock <= 0) AS zero_stock_options,
count(v.id) FILTER (WHERE v."isManuallySoldOut") AS manual_sold_out_options,
coalesce(jsonb_agg(jsonb_build_object('size',v.size,'color',v.color,'stock',v.stock,'manualSoldOut',v."isManuallySoldOut")) FILTER (WHERE v.id IS NOT NULL),'[]'::jsonb) AS variants
FROM public."Product" p LEFT JOIN public."ProductVariant" v ON v."productId"=p.id
GROUP BY p.id ORDER BY p.id;
ROLLBACK;

BEGIN READ ONLY;
SELECT 'variant_summary' AS section, jsonb_build_object('count',count(*),'zeroStock',count(*) FILTER (WHERE stock=0),'negativeStock',count(*) FILTER (WHERE stock<0),'manualSoldOut',count(*) FILTER (WHERE "isManuallySoldOut"),'firstCreated',min("createdAt"),'lastCreated',max("createdAt"),'firstUpdated',min("updatedAt"),'lastUpdated',max("updatedAt"))::text AS result FROM public."ProductVariant"
UNION ALL
SELECT 'adjustments', jsonb_build_object('count',count(*),'first',min("createdAt"),'last',max("createdAt"))::text FROM public."InventoryAdjustment";
ROLLBACK;

BEGIN READ ONLY;
SELECT "productId", string_agg(CASE WHEN size='' THEN '(default)' ELSE size END || '/' || CASE WHEN color='' THEN '(default)' ELSE color END, ', ' ORDER BY color,size) AS options FROM public."ProductVariant" GROUP BY "productId" ORDER BY "productId";
ROLLBACK;
