import cron from "node-cron";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { cards } from "@/db/schema";
import { runMigrations } from "@/db/migrate";
import { env } from "@/lib/env";
import { runWeeklySync } from "@/lib/sync/run-weekly";

async function startWorker() {
  console.log("[sync-worker] Booting PKM TCG Builder weekly sync worker...");
  await runMigrations();

  // First-boot automatic populate if catalog is empty
  if (env.syncOnEmptyBoot) {
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(cards);
    if (count === 0) {
      console.log(
        "[sync-worker] Empty card catalog detected — running initial UK catalog, rules & meta sync..."
      );
      const res = await runWeeklySync();
      console.log("[sync-worker] Initial sync result:", res);
    } else {
      console.log(
        `[sync-worker] Catalog already populated (${count} cards). Waiting for weekly schedule.`
      );
    }
  }

  const scheduleExpr = cron.validate(env.syncCron) ? env.syncCron : "0 3 * * 0";
  console.log(`[sync-worker] Scheduling weekly sync cron: "${scheduleExpr}" (UTC)`);

  cron.schedule(
    scheduleExpr,
    async () => {
      console.log("[sync-worker] Triggering scheduled weekly sync...");
      try {
        const res = await runWeeklySync();
        console.log("[sync-worker] Weekly sync completed:", res);
      } catch (err) {
        console.error("[sync-worker] Weekly sync failed:", err);
      }
    },
    { timezone: "UTC" }
  );
}

startWorker().catch((err) => {
  console.error("[sync-worker] Fatal startup error:", err);
  process.exit(1);
});
