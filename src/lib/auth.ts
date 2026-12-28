import crypto from "crypto";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { sessions, users, userSettings } from "@/db/schema";
import { env, isHttpsOrigin } from "./env";
import { randomToken, sha256Hex } from "./crypto";

export const SESSION_COOKIE_NAME = "pkm_tcg_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

// Memory-hard scrypt parameters (Node 22 built-in, zero native build issues across amd64/arm64)
const SCRYPT_PARAMS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, SCRYPT_PARAMS, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `scrypt$32768$8$1$${salt}$${derived.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string
): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4];
  const expectedHex = parts[5];
  if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) {
    return false;
  }
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      64,
      { N, r, p, maxmem: 128 * 1024 * 1024 },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      }
    );
  });
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  role: "admin" | "member";
  theme: string;
  assumeUnlimitedBasicEnergy: boolean;
  enableTradeMatching: boolean;
  autoOfferSparesOverFour: boolean;
  defaultFormat: string;
  aiProvider: string;
  hasCustomAiKey: boolean;
}

export async function createSession(userId: string): Promise<string> {
  const rawToken = randomToken(32);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await db.insert(sessions).values({
    tokenHash,
    userId,
    expiresAt,
  });

  return rawToken;
}

export function isRequestHttps(req?: NextRequest): boolean {
  if (req) {
    if (env.trustProxy) {
      const proto = req.headers
        .get("x-forwarded-proto")
        ?.split(",")[0]
        ?.trim()
        .toLowerCase();
      if (proto === "https") return true;
      if (proto === "http") return false;
    }
    if (req.nextUrl?.protocol === "https:") return true;
    if (req.nextUrl?.protocol === "http:") return false;
  }
  return isHttpsOrigin();
}

export function attachSessionCookie(
  res: NextResponse,
  rawToken: string,
  req?: NextRequest
): void {
  res.cookies.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isRequestHttps(req),
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export function clearSessionCookie(res: NextResponse, req?: NextRequest): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isRequestHttps(req),
    path: "/",
    maxAge: 0,
  });
}

export async function destroySession(rawToken: string | undefined): Promise<void> {
  if (!rawToken) return;
  const tokenHash = sha256Hex(rawToken);
  await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return null;

  const tokenHash = sha256Hex(rawToken);
  const now = new Date();

  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      role: users.role,
      theme: userSettings.theme,
      assumeUnlimitedBasicEnergy: userSettings.assumeUnlimitedBasicEnergy,
      enableTradeMatching: userSettings.enableTradeMatching,
      autoOfferSparesOverFour: userSettings.autoOfferSparesOverFour,
      defaultFormat: userSettings.defaultFormat,
      aiProvider: userSettings.aiProvider,
      encryptedCustomAiKey: userSettings.encryptedCustomAiKey,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .leftJoin(userSettings, eq(userSettings.userId, users.id))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  return {
    id: row.id,
    username: row.username,
    email: row.email,
    role: row.role === "admin" ? "admin" : "member",
    theme: row.theme ?? "pokeball",
    assumeUnlimitedBasicEnergy: row.assumeUnlimitedBasicEnergy ?? true,
    enableTradeMatching: row.enableTradeMatching ?? false,
    autoOfferSparesOverFour: row.autoOfferSparesOverFour ?? false,
    defaultFormat: row.defaultFormat ?? "unlimited",
    aiProvider: row.aiProvider ?? "server",
    hasCustomAiKey: Boolean(row.encryptedCustomAiKey),
  };
}

export async function requireUser(): Promise<
  { user: AuthUser; error: null } | { user: null; error: NextResponse }
> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      user: null,
      error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }
  return { user, error: null };
}

export async function requireAdmin(): Promise<
  { user: AuthUser; error: null } | { user: null; error: NextResponse }
> {
  const result = await requireUser();
  if (result.error) return result;
  if (result.user.role !== "admin") {
    return {
      user: null,
      error: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    };
  }
  return result;
}

/**
 * Verifies same-origin for mutating requests (CSRF defense-in-depth alongside SameSite=Lax).
 */
export function verifyCsrfOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // Non-browser / same-origin navigation
  const forwardedHost = env.trustProxy
    ? req.headers.get("x-forwarded-host")
    : null;
  const host = forwardedHost ?? req.headers.get("host");
  try {
    const originUrl = new URL(origin);
    const appOrigin = new URL(env.appUrl).origin;
    if (originUrl.origin === appOrigin) return true;
    if (host && originUrl.host === host) return true;
    return false;
  } catch {
    return false;
  }
}

export function getClientIp(req: NextRequest): string {
  if (env.trustProxy) {
    const xff = req.headers.get("x-forwarded-for");
    if (xff) {
      const first = xff.split(",")[0]?.trim();
      if (first) return first;
    }
    const realIp = req.headers.get("x-real-ip")?.trim();
    if (realIp) return realIp;
  }
  return "127.0.0.1";
}

// Sliding-window in-memory brute-force protection for auth endpoints
const authAttempts = new Map<string, number[]>();

export function checkAuthRateLimit(
  key: string,
  maxAttempts = 10,
  windowMs = 15 * 60 * 1000
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const recent = (authAttempts.get(key) ?? []).filter((ts) => ts > cutoff);

  if (recent.length >= maxAttempts) {
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    authAttempts.set(key, recent);
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  authAttempts.set(key, recent);

  // Prevent unbounded growth
  if (authAttempts.size > 5000) {
    for (const [k, list] of authAttempts.entries()) {
      if (list.every((ts) => ts <= cutoff)) authAttempts.delete(k);
    }
  }
  return { allowed: true, retryAfterSec: 0 };
}
