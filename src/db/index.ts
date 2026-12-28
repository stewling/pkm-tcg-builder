import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import { env } from "@/lib/env";

declare global {
  // eslint-disable-next-line no-var
  var __pkmPgPool: Pool | undefined;
}

export const pool =
  globalThis.__pkmPgPool ??
  new Pool({
    connectionString: env.databaseUrl,
    max: 15,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

if (process.env.NODE_ENV !== "production") {
  globalThis.__pkmPgPool = pool;
}

export const db = drizzle(pool, { schema });
