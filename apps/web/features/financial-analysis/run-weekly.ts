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
    const job = process.argv[2] ?? "weekly";
    if (job !== "weekly" && job !== "monthly") throw new Error("Job analisis keuangan belum valid.");
    const { db } = await import("@pos/db");
    try {
      const result = job === "monthly"
        ? await (await import("./services/monthly-service")).runMonthlyFinancialAnalysis()
        : await (await import("./services/analysis-service")).runWeeklyFinancialAnalysis();
      ({ saved, skipped, failed } = result);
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
