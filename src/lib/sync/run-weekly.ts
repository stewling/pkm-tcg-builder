import { eq } from "drizzle-orm";
import { db, pool } from "@/db";
import { syncRuns } from "@/db/schema";
import { syncUkCatalog } from "./catalog-sync";
import { syncFormatRules } from "./rules-sync";
import { syncMetaDecks } from "./meta-sync";

const WEEKLY_SYNC_ADVISORY_LOCK_ID = 15152026;

export interface WeeklySyncResult {
  skipped: boolean;
  status: "success" | "partial" | "failed" | "skipped";
  newSetsCount: number;
  newCardsCount: number;
  fingerprintsIndexed: number;
  rulesUpdated: boolean;
  metaDecksUpdated: number;
  summary: string;
}

/**
 * Executes the full idempotent weekly sync inside a Postgres advisory lock
 * so overlapping worker instances never collide.
 */
export async function runWeeklySync(): Promise<WeeklySyncResult> {
  const lockClient = await pool.connect();
  let lockAcquired = false;

  try {
    const lockRes = await lockClient.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock($1) AS locked",
      [WEEKLY_SYNC_ADVISORY_LOCK_ID]
    );
    lockAcquired = Boolean(lockRes.rows[0]?.locked);

    if (!lockAcquired) {
      return {
        skipped: true,
        status: "skipped",
        newSetsCount: 0,
        newCardsCount: 0,
        fingerprintsIndexed: 0,
        rulesUpdated: false,
        metaDecksUpdated: 0,
        summary: "Sync already running in another worker process.",
      };
    }

    const [runRow] = await db
      .insert(syncRuns)
      .values({
        status: "running",
        startedAt: new Date(),
      })
      .returning({ id: syncRuns.id });

    const errors: string[] = [];
    let newSetsCount = 0;
    let newCardsCount = 0;
    let fingerprintsIndexed = 0;
    let pricesUpdated = 0;
    let artworkEnriched = 0;
    let rulesUpdated = false;
    let metaDecksUpdated = 0;

    try {
      rulesUpdated = await syncFormatRules();
    } catch (err) {
      errors.push(`Format rules sync error: ${String(err)}`);
    }

    // Seed meta decks early so the Meta tab is immediately usable during initial catalog sync
    try {
      metaDecksUpdated = await syncMetaDecks();
    } catch (err) {
      errors.push(`Initial meta decks sync error: ${String(err)}`);
    }

    try {
      const catStats = await syncUkCatalog();
      newSetsCount = catStats.newSetsCount;
      newCardsCount = catStats.newCardsCount;
      fingerprintsIndexed = catStats.fingerprintsIndexed;
      pricesUpdated = catStats.pricesUpdated;
      artworkEnriched = catStats.artworkEnriched;
    } catch (err) {
      errors.push(`Catalog sync error: ${String(err)}`);
    }

    // Re-link meta deck cards against newly synced UK cards so artwork & card IDs match
    try {
      metaDecksUpdated = await syncMetaDecks();
    } catch (err) {
      errors.push(`Meta decks relink error: ${String(err)}`);
    }

    const status =
      errors.length === 0
        ? "success"
        : rulesUpdated || metaDecksUpdated > 0 || newCardsCount > 0
          ? "partial"
          : "failed";

    const summary =
      errors.length === 0
        ? `Synced ${newSetsCount} new sets, ${newCardsCount} new cards, ${artworkEnriched} missing artworks repaired, ${pricesUpdated} card prices, ${fingerprintsIndexed} visual fingerprints, format rules, and ${metaDecksUpdated} meta decks.`
        : `Completed with warnings: ${errors.join(" | ")}`;

    if (runRow) {
      await db
        .update(syncRuns)
        .set({
          status,
          newSetsCount,
          newCardsCount,
          fingerprintsIndexed,
          rulesUpdated,
          metaDecksUpdated,
          summary,
          completedAt: new Date(),
        })
        .where(eq(syncRuns.id, runRow.id));
    }

    return {
      skipped: false,
      status,
      newSetsCount,
      newCardsCount,
      fingerprintsIndexed,
      rulesUpdated,
      metaDecksUpdated,
      summary,
    };
  } finally {
    if (lockAcquired) {
      await lockClient
        .query("SELECT pg_advisory_unlock($1)", [WEEKLY_SYNC_ADVISORY_LOCK_ID])
        .catch(() => {});
    }
    lockClient.release();
  }
}
