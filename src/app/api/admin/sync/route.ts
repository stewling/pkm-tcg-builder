import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { syncRuns } from "@/db/schema";
import { requireAdmin, verifyCsrfOrigin } from "@/lib/auth";
import { runWeeklySync } from "@/lib/sync/run-weekly";

export const dynamic = "force-dynamic";

/**
 * Admin-only manual sync trigger so the server owner can update UK cards, artwork,
 * rules, banlists & meta decks remotely without SSHing into the server.
 * Regular member accounts receive 403 Forbidden.
 */
export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { error } = await requireAdmin();
  if (error) return error;

  // Check if a sync is already actively running (within the last 2 hours)
  const [activeRun] = await db
    .select({ id: syncRuns.id, startedAt: syncRuns.startedAt })
    .from(syncRuns)
    .where(eq(syncRuns.status, "running"))
    .orderBy(desc(syncRuns.startedAt))
    .limit(1);

  if (
    activeRun &&
    Date.now() - activeRun.startedAt.getTime() < 2 * 60 * 60 * 1000
  ) {
    return NextResponse.json(
      {
        started: false,
        alreadyRunning: true,
        message: "A sync is already running in the background.",
      },
      { status: 202 }
    );
  }

  // Fire-and-forget inside Postgres advisory lock so reverse proxies never time out
  void runWeeklySync().catch((err) => {
    console.error("[admin:sync] Manual sync failed:", err);
  });

  return NextResponse.json(
    {
      started: true,
      alreadyRunning: false,
      message:
        "Started UK card, artwork, rules & meta sync in the background. Status updates automatically below.",
    },
    { status: 202 }
  );
}
