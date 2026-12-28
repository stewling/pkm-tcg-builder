import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { userSettings } from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";
import { isValidTheme } from "@/lib/themes";
import { encryptSecret } from "@/lib/crypto";
import { VALID_AI_PROVIDERS } from "@/lib/ai/providers";

const updateSettingsSchema = z.object({
  theme: z.string().optional(),
  assumeUnlimitedBasicEnergy: z.boolean().optional(),
  enableTradeMatching: z.boolean().optional(),
  autoOfferSparesOverFour: z.boolean().optional(),
  defaultFormat: z
    .enum(["unlimited", "standard", "expanded", "glc"])
    .optional(),
  aiProvider: z.string().max(32).optional(),
  customAiKey: z.string().max(256).nullable().optional(),
});

export async function GET() {
  const { user, error } = await requireUser();
  if (error) return error;

  return NextResponse.json({
    theme: user.theme,
    assumeUnlimitedBasicEnergy: user.assumeUnlimitedBasicEnergy,
    enableTradeMatching: user.enableTradeMatching,
    autoOfferSparesOverFour: user.autoOfferSparesOverFour,
    defaultFormat: user.defaultFormat,
    aiProvider: user.aiProvider,
    hasCustomAiKey: user.hasCustomAiKey,
  });
}

export async function PATCH(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = updateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid settings" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  if (data.theme !== undefined && !isValidTheme(data.theme)) {
    return NextResponse.json({ error: "Unknown theme" }, { status: 400 });
  }
  if (data.aiProvider !== undefined && !VALID_AI_PROVIDERS.has(data.aiProvider)) {
    return NextResponse.json({ error: "Unknown AI provider" }, { status: 400 });
  }

  const updateFields: Record<string, unknown> = { updatedAt: new Date() };
  if (data.theme !== undefined) updateFields.theme = data.theme;
  if (data.assumeUnlimitedBasicEnergy !== undefined) {
    updateFields.assumeUnlimitedBasicEnergy = data.assumeUnlimitedBasicEnergy;
  }
  if (data.enableTradeMatching !== undefined) {
    updateFields.enableTradeMatching = data.enableTradeMatching;
  }
  if (data.autoOfferSparesOverFour !== undefined) {
    updateFields.autoOfferSparesOverFour = data.autoOfferSparesOverFour;
  }
  if (data.defaultFormat !== undefined) {
    updateFields.defaultFormat = data.defaultFormat;
  }
  if (data.aiProvider !== undefined) {
    updateFields.aiProvider = data.aiProvider;
    if (data.aiProvider === "server") {
      updateFields.encryptedCustomAiKey = null;
    }
  }
  if (data.customAiKey !== undefined) {
    const trimmed = data.customAiKey?.trim() ?? "";
    updateFields.encryptedCustomAiKey = trimmed ? encryptSecret(trimmed) : null;
  }

  await db
    .insert(userSettings)
    .values({
      userId: user.id,
      theme: (data.theme as string | undefined) ?? user.theme,
      assumeUnlimitedBasicEnergy:
        data.assumeUnlimitedBasicEnergy ?? user.assumeUnlimitedBasicEnergy,
      enableTradeMatching:
        data.enableTradeMatching ?? user.enableTradeMatching,
      autoOfferSparesOverFour:
        data.autoOfferSparesOverFour ?? user.autoOfferSparesOverFour,
      defaultFormat: data.defaultFormat ?? user.defaultFormat,
      aiProvider: data.aiProvider ?? user.aiProvider,
      encryptedCustomAiKey:
        data.customAiKey !== undefined
          ? data.customAiKey?.trim()
            ? encryptSecret(data.customAiKey.trim())
            : null
          : undefined,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: userSettings.userId,
      set: updateFields,
    });

  return NextResponse.json({ ok: true });
}
