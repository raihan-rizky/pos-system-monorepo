import { Console } from "node:console";
import { Writable } from "node:stream";

// This command reports counts, including when Prisma or the model call logs an error.
globalThis.console = new Console(new Writable({
  write(_chunk, _encoding, done) {
    done();
  },
}));

async function main() {
  let saved = 0;
  let skipped = 0;
  let failed = 0;

  try {
    const { db } = await import("@pos/db");
    try {
      const { runMonthlyFinancialAnalysis } = await import("./services/monthly-service");
      ({ saved, skipped, failed } = await runMonthlyFinancialAnalysis());
    } finally {
      await db.$disconnect();
    }
  } catch {
    failed += 1;
  }

  process.stdout.write(`saved=${saved} skipped=${skipped} failed=${failed}\n`);
  if (failed > 0) process.exitCode = 1;
}

void main();
