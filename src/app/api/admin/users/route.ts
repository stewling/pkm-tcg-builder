import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  collectionItems,
  decks,
  sessions,
  users,
  wishlistItems,
} from "@/db/schema";
import { hashPassword, requireAdmin, verifyCsrfOrigin } from "@/lib/auth";

export const dynamic = "force-dynamic";

function generateTempPassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const pick = (n: number) =>
    Array.from(crypto.randomBytes(n))
      .map((b) => alphabet[b % alphabet.length])
      .join("");
  return `PKM-${pick(4)}-${pick(4)}`;
}

const ResetPasswordSchema = z.object({
  action: z.literal("reset_password"),
  userId: z.string().uuid(),
});

const PatchRoleSchema = z.object({
  userId: z.string().uuid(),
  role: z.enum(["admin", "member"]),
});

export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;

  const userRows = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      role: users.role,
      createdAt: users.createdAt,
    })
    .from(users)
    .orderBy(asc(users.createdAt));

  const cardStats = await db
    .select({
      userId: collectionItems.userId,
      totalCards: sql<number>`coalesce(sum(${collectionItems.quantity}), 0)::int`,
      uniqueCards: sql<number>`count(DISTINCT ${collectionItems.cardId})::int`,
    })
    .from(collectionItems)
    .groupBy(collectionItems.userId);

  const deckStats = await db
    .select({
      userId: decks.userId,
      decksCount: sql<number>`count(*)::int`,
    })
    .from(decks)
    .groupBy(decks.userId);

  const wishStats = await db
    .select({
      userId: wishlistItems.userId,
      wishlistCount: sql<number>`count(*)::int`,
    })
    .from(wishlistItems)
    .groupBy(wishlistItems.userId);

  const cardMap = new Map(cardStats.map((r) => [r.userId, r]));
  const deckMap = new Map(deckStats.map((r) => [r.userId, r.decksCount]));
  const wishMap = new Map(wishStats.map((r) => [r.userId, r.wishlistCount]));

  return NextResponse.json({
    users: userRows.map((u) => ({
      ...u,
      totalCards: cardMap.get(u.id)?.totalCards ?? 0,
      uniqueCards: cardMap.get(u.id)?.uniqueCards ?? 0,
      decksCount: deckMap.get(u.id) ?? 0,
      wishlistCount: wishMap.get(u.id) ?? 0,
    })),
  });
}

export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { error } = await requireAdmin();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = ResetPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const [target] = await db
    .select({ id: users.id, username: users.username })
    .from(users)
    .where(eq(users.id, parsed.data.userId))
    .limit(1);

  if (!target) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const tempPassword = generateTempPassword();
  const passwordHash = await hashPassword(tempPassword);

  await db
    .update(users)
    .set({ passwordHash })
    .where(eq(users.id, target.id));

  // Force re-login on all existing sessions for that account
  await db.delete(sessions).where(eq(sessions.userId, target.id));

  return NextResponse.json({
    ok: true,
    username: target.username,
    tempPassword,
  });
}

export async function PATCH(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user: admin, error } = await requireAdmin();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = PatchRoleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid role update" }, { status: 400 });
  }

  if (parsed.data.userId === admin!.id && parsed.data.role !== "admin") {
    return NextResponse.json(
      { error: "You cannot demote your own admin account." },
      { status: 400 }
    );
  }

  const [updated] = await db
    .update(users)
    .set({ role: parsed.data.role })
    .where(eq(users.id, parsed.data.userId))
    .returning({ id: users.id, username: users.username, role: users.role });

  if (!updated) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true, user: updated });
}

export async function DELETE(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user: admin, error } = await requireAdmin();
  if (error) return error;

  const userId = (req.nextUrl.searchParams.get("id") ?? "").trim();
  if (!z.string().uuid().safeParse(userId).success) {
    return NextResponse.json({ error: "Invalid user id" }, { status: 400 });
  }

  if (userId === admin!.id) {
    return NextResponse.json(
      { error: "You cannot delete your own active admin account." },
      { status: 400 }
    );
  }

  await db.delete(users).where(eq(users.id, userId));
  return NextResponse.json({ ok: true });
}
