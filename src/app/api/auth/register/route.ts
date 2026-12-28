import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { eq, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { inviteCodes, users, userSettings } from "@/db/schema";
import {
  attachSessionCookie,
  checkAuthRateLimit,
  createSession,
  getClientIp,
  hashPassword,
  verifyCsrfOrigin,
} from "@/lib/auth";
import { env } from "@/lib/env";

const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters")
    .max(30, "Username must be at most 30 characters")
    .regex(
      /^[a-zA-Z0-9_-]+$/,
      "Username may only contain letters, numbers, underscores, and hyphens"
    ),
  email: z.string().trim().email("Please enter a valid email address").max(120),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password is too long"),
  inviteCode: z.string().trim().max(64).optional().default(""),
});

export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  const ip = getClientIp(req);
  const rate = checkAuthRateLimit(`register:${ip}`, 8, 15 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Too many signup attempts. Try again in ${rate.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 }
    );
  }

  const username = parsed.data.username;
  const email = parsed.data.email.toLowerCase();
  const password = parsed.data.password;
  const inviteCodeInput = parsed.data.inviteCode;

  // Check if this is the very first account on the server (always becomes Admin)
  const [{ totalUsers }] = await db
    .select({ totalUsers: sql<number>`count(*)::int` })
    .from(users);
  const isFirstUser = totalUsers === 0;

  if (!isFirstUser) {
    if (env.registrationMode === "closed") {
      return NextResponse.json(
        { error: "Registration is currently closed by the server administrator." },
        { status: 403 }
      );
    }

    if (env.registrationMode === "invite") {
      if (!inviteCodeInput) {
        return NextResponse.json(
          { error: "An invite code is required to register on this server." },
          { status: 403 }
        );
      }

      const matchesBootstrap =
        Boolean(env.bootstrapInviteCode) &&
        inviteCodeInput === env.bootstrapInviteCode;

      if (!matchesBootstrap) {
        const [consumed] = await db
          .update(inviteCodes)
          .set({ usesCount: sql`${inviteCodes.usesCount} + 1` })
          .where(
            sql`${inviteCodes.code} = ${inviteCodeInput}
              AND ${inviteCodes.usesCount} < ${inviteCodes.maxUses}
              AND (${inviteCodes.expiresAt} IS NULL OR ${inviteCodes.expiresAt} > NOW())`
          )
          .returning({ code: inviteCodes.code });

        if (!consumed) {
          return NextResponse.json(
            { error: "Invalid, expired, or fully used invite code." },
            { status: 403 }
          );
        }
      }
    }
  }

  // Ensure unique username & email
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(or(eq(users.email, email), eq(users.username, username)))
    .limit(1);

  if (existing.length > 0) {
    return NextResponse.json(
      { error: "An account with that username or email already exists." },
      { status: 409 }
    );
  }

  const passwordHash = await hashPassword(password);
  const [created] = await db
    .insert(users)
    .values({
      username,
      email,
      passwordHash,
      role: isFirstUser ? "admin" : "member",
    })
    .returning({
      id: users.id,
      username: users.username,
      email: users.email,
      role: users.role,
    });

  await db.insert(userSettings).values({
    userId: created.id,
    theme: "pokeball",
    assumeUnlimitedBasicEnergy: true,
    enableTradeMatching: false,
    autoOfferSparesOverFour: false,
    defaultFormat: "unlimited",
  });

  const sessionToken = await createSession(created.id);
  const res = NextResponse.json(
    {
      user: created,
      isFirstAdmin: isFirstUser,
    },
    { status: 201 }
  );
  attachSessionCookie(res, sessionToken, req);
  return res;
}
