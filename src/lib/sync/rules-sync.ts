import { db } from "@/db";
import { formatRules } from "@/db/schema";
import fallbackRules from "@/data/fallback-rules.json";

export async function syncFormatRules(): Promise<boolean> {
  const entries = Object.entries(fallbackRules.formats) as Array<
    [
      string,
      {
        allowedRegulationMarks: string[];
        bannedCardNames: string[];
        bannedCardIds: string[];
        rulesMeta: Record<string, unknown>;
      },
    ]
  >;

  for (const [format, cfg] of entries) {
    await db
      .insert(formatRules)
      .values({
        format,
        allowedRegulationMarks: cfg.allowedRegulationMarks,
        bannedCardNames: cfg.bannedCardNames,
        bannedCardIds: cfg.bannedCardIds,
        rulesMeta: {
          ...cfg.rulesMeta,
          version: fallbackRules.version,
        },
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: formatRules.format,
        set: {
          allowedRegulationMarks: cfg.allowedRegulationMarks,
          bannedCardNames: cfg.bannedCardNames,
          bannedCardIds: cfg.bannedCardIds,
          rulesMeta: {
            ...cfg.rulesMeta,
            version: fallbackRules.version,
          },
          updatedAt: new Date(),
        },
      });
  }

  return true;
}
