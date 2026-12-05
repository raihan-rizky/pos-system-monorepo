const { lookup } = require('node:dns/promises');
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const { fingerprintDatabase } = require('./probe-db.cjs');

async function checkDatabase() {
  const database = new URL(process.env.DATABASE_URL);
  const expectedId = process.env.POS_DEV_DATABASE_SYSTEM_ID;
  const expectedFingerprint = process.env.POS_DEV_DATABASE_FINGERPRINT;
  if (database.protocol !== 'postgresql:' || database.host !== 'db:5432' || database.pathname !== '/postgres' ||
      !/^\d{14,24}$/.test(expectedId ?? '') || !/^[a-f0-9]{64}$/.test(expectedFingerprint ?? '')) {
    throw new Error('Invalid dev database configuration');
  }

  const runtimeRequire = createRequire(resolve(__dirname, '../../packages/db/package.json'));
  const { PrismaClient } = runtimeRequire('@prisma/client');
  const client = new PrismaClient({ log: [] });
  try {
    const [[databaseServer], addresses] = await Promise.all([
      client.$queryRaw`SELECT system_identifier::text AS id, host(inet_server_addr()) AS address FROM pg_control_system()`,
      lookup(database.hostname, { all: true }),
    ]);
    if (databaseServer?.id !== expectedId || !addresses.some(({ address }) => address === databaseServer.address)) {
      throw new Error('Unexpected dev database server');
    }
    if (await fingerprintDatabase(client) !== expectedFingerprint) {
      throw new Error('Unexpected dev database schema');
    }
  } finally {
    await client.$disconnect();
  }
}

checkDatabase().catch(() => {
  console.error('Identitas atau schema database POS dev tidak dapat diverifikasi.');
  process.exitCode = 1;
});
