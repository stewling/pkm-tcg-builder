import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "@/db";
import { collectionItems, userSettings } from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";

export const dynamic = "force-dynamic";

const updateShareSchema = z.object({
  enabled: z.boolean(),
  regenerateSlug: z.boolean().optional().default(false),
});

function makeTradeSlug(username: string): string {
  const safeBase = username
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 20);
  const rand = crypto.randomBytes(3).toString("hex");
  return `${safeBase || "trainer"}-${rand}`;
}

export async function GET() {
  const { user, error } = await requireUser();
  if (error) return error;

  const [settings] = await db
    .select({
      tradeShareSlug: userSettings.tradeShareSlug,
      tradeShareEnabled: userSettings.tradeShareEnabled,
    })
    .from(userSettings)
    .where(eq(userSettings.userId, user.id))
    .limit(1);

  const [countRow] = await db
    .select({
      total: sql<number>`coalesce(sum(${collectionItems.forTradeQty}), 0)::int`,
      entries: sql<number>`count(*)::int`,
    })
    .from(collectionItems)
    .where(
      and(
        eq(collectionItems.userId, user.id),
        gt(collectionItems.forTradeQty, 0)
      )
    );

  const slug = settings?.tradeShareSlug ?? null;
  const enabled = Boolean(settings?.tradeShareEnabled && slug);

  return NextResponse.json({
    enabled,
    slug,
    sharePath: slug ? `/tradelist/${slug}` : null,
    forTradeCards: countRow?.total ?? 0,
    forTradeEntries: countRow?.entries ?? 0,
  });
}

export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = updateShareSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const [existing] = await db
    .select({ tradeShareSlug: userSettings.tradeShareSlug })
    .from(userSettings)
    .where(eq(userSettings.userId, user.id))
    .limit(1);

  const nextSlug =
    parsed.data.regenerateSlug || !existing?.tradeShareSlug
      ? makeTradeSlug(user.username)
      : existing.tradeShareSlug;

  await db
    .insert(userSettings)
    .values({
      userId: user.id,
      tradeShareSlug: nextSlug,
      tradeShareEnabled: parsed.data.enabled,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: userSettings.userId,
      set: {
        tradeShareSlug: nextSlug,
        tradeShareEnabled: parsed.data.enabled,
        updatedAt: new Date(),
      },
    });

  return NextResponse.json({
    enabled: parsed.data.enabled,
    slug: nextSlug,
    sharePath: `/tradelist/${nextSlug}`,
  });
}
