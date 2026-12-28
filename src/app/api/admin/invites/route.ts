import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { inviteCodes } from "@/db/schema";
import { requireAdmin, verifyCsrfOrigin } from "@/lib/auth";
import { randomToken } from "@/lib/crypto";

const createInviteSchema = z.object({
  label: z.string().trim().max(80).optional().default(""),
  maxUses: z.number().int().min(1).max(100).optional().default(5),
  expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
});

export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;

  const list = await db
    .select()
    .from(inviteCodes)
    .orderBy(desc(inviteCodes.createdAt))
    .limit(50);

  return NextResponse.json({ invites: list });
}

export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireAdmin();
  if (error) return error;

  const body = await req.json().catch(() => ({}));
  const parsed = createInviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 }
    );
  }

  const code = `PKM-${randomToken(4).toUpperCase()}`;
  const expiresAt = parsed.data.expiresInDays
    ? new Date(Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000)
    : null;

  const [created] = await db
    .insert(inviteCodes)
    .values({
      code,
      createdBy: user.id,
      label: parsed.data.label,
      maxUses: parsed.data.maxUses,
      expiresAt,
    })
    .returning();

  return NextResponse.json({ invite: created }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { error } = await requireAdmin();
  if (error) return error;

  const code = req.nextUrl.searchParams.get("code")?.trim();
  if (!code) {
    return NextResponse.json({ error: "Missing code parameter" }, { status: 400 });
  }

  await db.delete(inviteCodes).where(eq(inviteCodes.code, code));
  return NextResponse.json({ ok: true });
}
