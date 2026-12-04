const { createRequire } = require('node:module');
const { join } = require('node:path');
const { fingerprintDatabase } = require('./probe-db.cjs');

const ACTIVITY_TABLE = 'pos_transaction_activities';
const REQUIRED_INDEXES = new Map([
  ['pos_transaction_activities_store_occurred_idx', false],
  ['pos_transaction_activities_invoice_idx', false],
  ['pos_transaction_activities_store_day_idx', false],
  ['pos_transaction_activities_expiry_idx', false],
  ['pos_transaction_activities_event_key', true],
]);

function checkUrl(value, port) {
  const url = new URL(value);
  const schemas = url.searchParams.getAll('schema');
  if (!['postgresql:', 'postgres:'].includes(url.protocol) || url.hostname !== '127.0.0.1'
      || url.port !== port || url.pathname !== '/postgres' || url.hash
      || (schemas.length && (schemas.length !== 1 || schemas[0] !== 'public'))) {
    throw new Error('Koneksi database berbeda dari target');
  }
  return value;
}

async function identity(client) {
  const [row] = await client.$queryRawUnsafe(`
    SELECT system_identifier::text AS cluster, current_database()::text AS database
    FROM pg_catalog.pg_control_system()
  `);
  if (row.database !== 'postgres') throw new Error('Nama database berbeda dari target');
  return row.cluster;
}

function schemaState(objects, indexes) {
  if (!objects.table_exists && !objects.purge_exists && !objects.helpers_present) return 'absent';
  const actual = new Map(indexes.map(({ name, unique }) => [name, unique]));
  const hasIndexes = [...REQUIRED_INDEXES].every(([name, unique]) => actual.get(name) === unique);
  if (objects.table_protected && objects.purge_protected && objects.primary_exists
      && objects.triggers_ready && objects.permission_rows_exist && hasIndexes) {
    return 'ready';
  }
  return 'partial';
}

async function readSchema(tx) {
  const [objects] = await tx.$queryRawUnsafe(`
    WITH expected_triggers(trigger_name, relation_name, handler_name) AS (
      VALUES
        ('pos_transaction_activity_notify', 'pos_transaction_activities', 'pos_notify_transaction_activity'),
        ('pos_transaction_activity_lifecycle', 'pos_transaction_lifecycle_audits', 'pos_project_transaction_journal_activity'),
        ('pos_transaction_activity_invoice_date', 'pos_invoice_date_change_logs', 'pos_project_transaction_journal_activity'),
        ('pos_transaction_activity_production', 'pos_production_activity_logs', 'pos_project_transaction_journal_activity'),
        ('pos_transaction_activity_shipment', 'pos_surat_jalan', 'pos_project_shipment_activity'),
        ('pos_transaction_activity_shipment_revision', 'pos_surat_jalan_receipt_revisions', 'pos_project_shipment_activity'),
        ('pos_transaction_activity_stock', 'pos_inventory_logs', 'pos_project_stock_activity'),
        ('pos_transaction_activity_stock_verification', 'pos_inventory_log_verifications', 'pos_project_stock_activity'),
        ('pos_transaction_activity_stock_correction', 'pos_inventory_log_correction_requests', 'pos_project_stock_activity')
    ), actual_triggers AS (
      SELECT t.tgname::text AS trigger_name, source.relname::text AS relation_name,
        handler.proname::text AS handler_name, t.tgenabled IN ('O', 'A') AS enabled
      FROM pg_trigger t
      JOIN pg_class source ON source.oid = t.tgrelid
      JOIN pg_proc handler ON handler.oid = t.tgfoid
      JOIN pg_namespace source_schema ON source_schema.oid = source.relnamespace
      JOIN pg_namespace handler_schema ON handler_schema.oid = handler.pronamespace
      WHERE NOT t.tgisinternal AND source_schema.nspname = 'public' AND handler_schema.nspname = 'public'
    )
    SELECT c.oid IS NOT NULL AS table_exists,
      p.oid IS NOT NULL AS purge_exists,
      EXISTS (
        SELECT 1 FROM pg_proc helper JOIN pg_namespace ns ON ns.oid = helper.pronamespace
        WHERE ns.nspname = 'public' AND (
          helper.proname = 'pos_emit_transaction_activity'
          OR helper.proname::text IN (SELECT handler_name FROM expected_triggers)
        )
      ) AS helpers_present,
      c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity
        AND NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = c.oid)
        AND has_table_privilege(c.oid, 'SELECT')
        AND has_table_privilege(c.oid, 'INSERT')
        AND has_table_privilege(c.oid, 'DELETE')
        AND NOT EXISTS (
          SELECT 1 FROM aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) acl
          WHERE acl.grantee = 0
        )
        AND NOT EXISTS (
          SELECT 1 FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')
            AND has_table_privilege(oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        ) AS table_protected,
      p.prokind = 'f' AND p.prorettype = 'integer'::regtype
        AND has_function_privilege(p.oid, 'EXECUTE')
        AND NOT EXISTS (
          SELECT 1 FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) acl
          WHERE acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
        )
        AND NOT EXISTS (
          SELECT 1 FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')
            AND has_function_privilege(oid, p.oid, 'EXECUTE')
        ) AS purge_protected,
      EXISTS (
        SELECT 1 FROM pg_index WHERE indrelid = c.oid AND indisprimary AND indisvalid AND indisready
      ) AS primary_exists,
      (
        SELECT count(*) = (SELECT count(*) FROM expected_triggers)
        FROM expected_triggers JOIN actual_triggers USING (trigger_name, relation_name, handler_name)
        WHERE enabled
      ) AS triggers_ready,
      (
        SELECT count(*) = 4 FROM public.pos_role_permissions
        WHERE "scope" = 'resource' AND "target" = 'transaction.activity' AND "action" = 'read'
          AND "role"::text IN ('ADMIN', 'CASHIER', 'SALES', 'INVENTORY')
      ) AS permission_rows_exist
    FROM (SELECT to_regclass('public.pos_transaction_activities') AS activity,
                 to_regprocedure('public.pos_purge_transaction_activities()') AS purge) object_ids
    LEFT JOIN pg_class c ON c.oid = object_ids.activity
    LEFT JOIN pg_proc p ON p.oid = object_ids.purge
  `);
  if (!objects.table_exists) return schemaState(objects, []);
  const indexes = await tx.$queryRawUnsafe(`
    SELECT i.relname::text AS name, x.indisunique AS unique
    FROM pg_index x JOIN pg_class i ON i.oid = x.indexrelid
    WHERE x.indrelid = 'public.pos_transaction_activities'::regclass AND x.indisvalid AND x.indisready
  `);
  return schemaState(objects, indexes);
}

async function snapshot(db, cluster) {
  return db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    const history = await tx.$queryRawUnsafe(`
      SELECT migration_name AS name, checksum, finished_at IS NOT NULL AS finished
      FROM public._prisma_migrations WHERE rolled_back_at IS NULL ORDER BY migration_name
    `);
    const fingerprint = await fingerprintDatabase(tx);
    const baseline = await fingerprintDatabase({
      async $queryRawUnsafe(sql) {
        const rows = await tx.$queryRawUnsafe(sql);
        return rows.filter((row) => (row.table_name ?? row.owner) !== ACTIVITY_TABLE);
      },
    });
    return { cluster, fingerprint, baseline, schema: await readSchema(tx),
      history: history.map(({ name, checksum, finished }) => [name, checksum, finished]) };
  }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
}

async function main(runtime, port) {
  const appUrl = checkUrl(process.env.DATABASE_URL, port);
  const directUrl = checkUrl(process.env.DIRECT_URL, port);
  const { PrismaClient } = createRequire(join(runtime, 'packages/db/package.json'))('@prisma/client');
  const app = new PrismaClient({ datasourceUrl: appUrl, log: [] });
  const direct = new PrismaClient({ datasourceUrl: directUrl, log: [] });
  try {
    const [cluster, directCluster] = await Promise.all([identity(app), identity(direct)]);
    if (cluster !== directCluster) throw new Error('Koneksi aplikasi dan migrasi berbeda');
    return await snapshot(app, cluster);
  } finally {
    await Promise.all([app.$disconnect(), direct.$disconnect()]);
  }
}

module.exports = { main, schemaState };

if (require.main === module) {
  main(process.argv[2], process.argv[3]).then((result) => {
    process.stdout.write(JSON.stringify(result));
  }).catch(() => {
    process.stderr.write('Pemeriksaan database aktivitas gagal\n');
    process.exitCode = 1;
  });
}
