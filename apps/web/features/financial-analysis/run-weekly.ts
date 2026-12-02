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
    if (job !== "weekly" && job !== "monthly" && job !== "monthly-retry") {
      throw new Error("Job analisis keuangan belum valid.");
    }
    const { db } = await import("@pos/db");
    try {
      let result;
      if (job === "weekly") {
        result = await (await import("./services/analysis-service")).runWeeklyFinancialAnalysis();
      } else {
        const monthly = await import("./services/monthly-service");
        result = job === "monthly" ? await monthly.runMonthlyFinancialAnalysis() : await monthly.runMonthlySummaryRetries();
      }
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
