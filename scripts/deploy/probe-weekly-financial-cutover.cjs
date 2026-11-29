const { createRequire } = require('node:module');
const { join } = require('node:path');
const { fingerprintDatabase } = require('./probe-db.cjs');

const tables = new Set(['pos_financial_ai_analyses', 'pos_financial_ai_analysis_reads']);
const indexes = new Set([
  'pos_financial_ai_analyses_pkey', 'financial_ai_analysis_scope_key', 'financial_ai_analysis_recent_idx',
  'pos_financial_ai_analysis_reads_pkey', 'pos_financial_ai_analysis_reads_userId_idx',
]);

function checkUrl(value, port) {
  const url = new URL(value);
  const schemas = url.searchParams.getAll('schema');
  if (!['postgresql:', 'postgres:'].includes(url.protocol) || url.hostname !== '127.0.0.1'
      || url.port !== port || url.pathname !== '/postgres' || url.hash
      || (schemas.length && (schemas.length !== 1 || schemas[0] !== 'public'))) {
    throw new Error('Invalid database target');
  }
  return value;
}

async function identity(client) {
  const [row] = await client.$queryRawUnsafe(`
    SELECT system_identifier::text AS cluster, current_database()::text AS database
    FROM pg_catalog.pg_control_system()
  `);
  if (row.database !== 'postgres') throw new Error('Invalid database name');
  return row.cluster;
}

async function checkTables(client) {
  const rows = await client.$queryRawUnsafe(`
    SELECT c.relname::text AS name,
      c.relrowsecurity AND NOT c.relforcerowsecurity
      AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid)
      AND (pg_has_role(c.relowner, 'USAGE') OR EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)
      ))
      AND has_table_privilege(c.oid, 'SELECT') AND has_table_privilege(c.oid, 'INSERT')
      AND has_table_privilege(c.oid, 'UPDATE') AND has_table_privilege(c.oid, 'DELETE')
      AND NOT EXISTS (
        SELECT 1 FROM aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) AS a
        LEFT JOIN pg_roles r ON r.oid = a.grantee
        WHERE a.grantee = 0 OR r.rolname IN ('anon', 'authenticated', 'service_role')
      ) AS valid
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
      AND c.relname IN ('pos_financial_ai_analyses', 'pos_financial_ai_analysis_reads')
  `);
  if (rows.length !== tables.size || !rows.every((row) => row.valid)) return false;
  const actual = await client.$queryRawUnsafe(`
    SELECT i.relname::text AS name FROM pg_index x
    JOIN pg_class t ON t.oid = x.indrelid JOIN pg_class i ON i.oid = x.indexrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND x.indisvalid AND x.indisready
      AND t.relname IN ('pos_financial_ai_analyses', 'pos_financial_ai_analysis_reads')
  `);
  return actual.length === indexes.size && actual.every(({ name }) => indexes.has(name));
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
        return rows.filter((row) => !tables.has(row.table_name ?? row.owner));
      },
    });
    const ready = await checkTables(tx);
    return { cluster, fingerprint, baseline, ready,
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
    if (cluster !== directCluster) throw new Error('Database clusters differ');
    return await snapshot(app, cluster);
  } finally {
    await Promise.all([app.$disconnect(), direct.$disconnect()]);
  }
}

main(process.argv[2], process.argv[3]).then((result) => {
  process.stdout.write(JSON.stringify(result));
}).catch(() => {
  process.stderr.write('Pemeriksaan skema cutover gagal\n');
  process.exitCode = 1;
});
