import { runMigrations } from "@/db/migrate";
import { runWeeklySync } from "./run-weekly";

async function main() {
  console.log("[sync:cli] Ensuring database migrations...");
  await runMigrations();
  console.log("[sync:cli] Starting UK Pokemon TCG catalog, rules & meta sync...");
  const result = await runWeeklySync();
  console.log("[sync:cli] Done:", result);
  process.exit(result.status === "failed" ? 1 : 0);
}

main().catch((err) => {
  console.error("[sync:cli] Fatal error:", err);
  process.exit(1);
});
