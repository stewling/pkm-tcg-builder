import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import {
  clearSessionCookie,
  destroySession,
  SESSION_COOKIE_NAME,
  verifyCsrfOrigin,
} from "@/lib/auth";

export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  await destroySession(rawToken);

  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res, req);
  return res;
}
