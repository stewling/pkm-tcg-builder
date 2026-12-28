import path from "path";

function parseIntEnv(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function parseBoolEnv(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === "") return fallback;
  return value.toLowerCase() === "true" || value === "1";
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: parseIntEnv(process.env.PORT, 1515),
  appUrl: (process.env.APP_URL ?? "http://localhost:1515").replace(/\/+$/, ""),
  trustProxy: parseBoolEnv(process.env.TRUST_PROXY, false),
  databaseUrl:
    process.env.DATABASE_URL ??
    "postgresql://pkmbuilder:pkmbuilder@localhost:5432/pkm_tcg_builder",
  sessionSecret:
    process.env.SESSION_SECRET ?? "dev-only-insecure-session-secret-change-me",
  appEncryptionKey:
    process.env.APP_ENCRYPTION_KEY ??
    process.env.SESSION_SECRET ??
    "dev-only-insecure-encryption-key-change-me",
  registrationMode: (process.env.REGISTRATION_MODE ?? "invite") as
    | "invite"
    | "open"
    | "closed",
  bootstrapInviteCode: process.env.BOOTSTRAP_INVITE_CODE?.trim() ?? "",
  mediaCacheDir:
    process.env.MEDIA_CACHE_DIR ??
    path.join(process.cwd(), "data", "media-cache"),
  cacheCardImages: parseBoolEnv(process.env.CACHE_CARD_IMAGES, true),
  syncCron: process.env.SYNC_CRON ?? "0 3 * * 0",
  syncOnEmptyBoot: parseBoolEnv(process.env.SYNC_ON_EMPTY_BOOT, true),
  pokemonTcgApiKey: process.env.POKEMON_TCG_API_KEY?.trim() ?? "",
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() ?? "",
  geminiVisionModel: process.env.GEMINI_VISION_MODEL ?? "gemini-2.5-flash",
  geminiDeckModel: process.env.GEMINI_DECK_MODEL ?? "gemini-2.5-flash",
  aiLimits: {
    userBurstScansPerMin: parseIntEnv(
      process.env.AI_USER_BURST_SCANS_PER_MIN,
      6
    ),
    userBurstDecksPerMin: parseIntEnv(
      process.env.AI_USER_BURST_DECKS_PER_MIN,
      2
    ),
    userDailyScanLimit: parseIntEnv(process.env.AI_USER_DAILY_SCAN_LIMIT, 40),
    userDailyDeckLimit: parseIntEnv(process.env.AI_USER_DAILY_DECK_LIMIT, 10),
    globalDailyScanLimit: parseIntEnv(
      process.env.AI_GLOBAL_DAILY_SCAN_LIMIT,
      200
    ),
    globalDailyDeckLimit: parseIntEnv(
      process.env.AI_GLOBAL_DAILY_DECK_LIMIT,
      50
    ),
    globalMonthlyTokenBudget: parseIntEnv(
      process.env.AI_GLOBAL_MONTHLY_TOKEN_BUDGET,
      5_000_000
    ),
  },
} as const;

export function isHttpsOrigin(): boolean {
  return env.appUrl.startsWith("https://");
}

if (
  env.nodeEnv === "production" &&
  (env.sessionSecret.includes("change-me") ||
    env.sessionSecret.includes("CHANGE_ME") ||
    env.sessionSecret.length < 32)
) {
  console.warn(
    "[security] WARNING: SESSION_SECRET is weak or default! Generate a 64-char hex secret via `openssl rand -hex 32` before exposing this server."
  );
}
