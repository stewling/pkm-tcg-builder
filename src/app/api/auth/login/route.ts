import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { eq, or } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  attachSessionCookie,
  checkAuthRateLimit,
  createSession,
  getClientIp,
  verifyCsrfOrigin,
  verifyPassword,
} from "@/lib/auth";

const loginSchema = z.object({
  identifier: z.string().trim().min(1, "Enter your username or email").max(120),
  password: z.string().min(1, "Enter your password").max(128),
});

export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  const ip = getClientIp(req);
  const rate = checkAuthRateLimit(`login:${ip}`, 12, 15 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Too many login attempts. Try again in ${rate.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid credentials" },
      { status: 400 }
    );
  }

  const identifier = parsed.data.identifier;
  const emailLower = identifier.toLowerCase();

  const [user] = await db
    .select()
    .from(users)
    .where(or(eq(users.email, emailLower), eq(users.username, identifier)))
    .limit(1);

  if (!user) {
    return NextResponse.json(
      { error: "Invalid username/email or password." },
      { status: 401 }
    );
  }

  const valid = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!valid) {
    return NextResponse.json(
      { error: "Invalid username/email or password." },
      { status: 401 }
    );
  }

  const sessionToken = await createSession(user.id);
  const res = NextResponse.json({
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
    },
  });
  attachSessionCookie(res, sessionToken, req);
  return res;
}
