import { env } from "@/lib/env";

export interface GeminiJsonResult<T> {
  data: T | null;
  inputTokens: number;
  outputTokens: number;
  model: string;
  error?: string;
}

interface GeminiResponsePayload {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
  };
  error?: { message?: string };
}

function extractJsonBlock(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return fenced ? fenced[1].trim() : trimmed;
}

export interface VisionCardExtraction {
  cardName: string | null;
  collectorNumber: string | null;
  setTotal: string | null;
  setHint: string | null;
  hp: number | null;
  attackNames: string[];
  suggestedVariant: "normal" | "reverse" | "holo" | "promo";
}

/**
 * Tier 2 Vision AI fallback — extracts structured fields from a Pokemon card image using Gemini Flash.
 */
export async function extractCardWithGeminiVision(
  imageBuffer: Buffer,
  mimeType: string,
  apiKey: string
): Promise<GeminiJsonResult<VisionCardExtraction>> {
  const model = env.geminiVisionModel;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const prompt = `Identify this English/UK Pokemon Trading Card Game card photo.
Return ONLY valid JSON matching this exact structure (use null if unreadable):
{
  "cardName": "exact card name printed at top (e.g. Charizard ex)",
  "collectorNumber": "card number before the slash without leading zeros (e.g. 125 or SVP056)",
  "setTotal": "set total after the slash (e.g. 197)",
  "setHint": "set code or set name if visible at bottom (e.g. OBF, SVI, Base Set)",
  "hp": 330,
  "attackNames": ["first attack name"],
  "suggestedVariant": "normal" | "reverse" | "holo" | "promo"
}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    const res = await fetch(endpoint, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType,
                  data: imageBuffer.toString("base64"),
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
        },
      }),
    });
    clearTimeout(timer);

    const payload = (await res.json()) as GeminiResponsePayload;
    if (!res.ok) {
      return {
        data: null,
        inputTokens: 0,
        outputTokens: 0,
        model,
        error: payload.error?.message ?? `Gemini HTTP ${res.status}`,
      };
    }

    const text = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    const parsed = JSON.parse(extractJsonBlock(text)) as VisionCardExtraction;

    return {
      data: parsed,
      inputTokens: payload.usageMetadata?.promptTokenCount ?? 400,
      outputTokens: payload.usageMetadata?.candidatesTokenCount ?? 120,
      model,
    };
  } catch (err) {
    return {
      data: null,
      inputTokens: 0,
      outputTokens: 0,
      model,
      error: String(err),
    };
  }
}

/**
 * Structured JSON generation using Gemini for Deck Strategy, Surprise Me, Meta Adaptation, and Play Guides.
 */
export async function generateGeminiJson<T>(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string,
  options?: { temperature?: number }
): Promise<GeminiJsonResult<T>> {
  const model = env.geminiDeckModel;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35_000);
    const res = await fetch(endpoint, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents: [
          {
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig: {
          temperature: options?.temperature ?? 0.35,
          responseMimeType: "application/json",
        },
      }),
    });
    clearTimeout(timer);

    const payload = (await res.json()) as GeminiResponsePayload;
    if (!res.ok) {
      return {
        data: null,
        inputTokens: 0,
        outputTokens: 0,
        model,
        error: payload.error?.message ?? `Gemini HTTP ${res.status}`,
      };
    }

    const text = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    const parsed = JSON.parse(extractJsonBlock(text)) as T;

    return {
      data: parsed,
      inputTokens: payload.usageMetadata?.promptTokenCount ?? 1200,
      outputTokens: payload.usageMetadata?.candidatesTokenCount ?? 800,
      model,
    };
  } catch (err) {
    return {
      data: null,
      inputTokens: 0,
      outputTokens: 0,
      model,
      error: String(err),
    };
  }
}
