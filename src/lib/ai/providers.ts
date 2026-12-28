import { env } from "@/lib/env";

export type AiProviderId =
  | "gemini"
  | "groq"
  | "openrouter"
  | "openai"
  | "anthropic"
  | "ollama";

export type UserAiProviderPreference = "server" | AiProviderId;

export interface AiProviderInfo {
  id: AiProviderId;
  name: string;
  tier: "Free Tier" | "100% Free Local" | "Paid";
  signupUrl: string;
  placeholder: string;
  summary: string;
  isUrlInsteadOfKey?: boolean;
}

export const AI_PROVIDER_CATALOG: AiProviderInfo[] = [
  {
    id: "gemini",
    name: "Google Gemini",
    tier: "Free Tier",
    signupUrl: "https://aistudio.google.com/apikey",
    placeholder: "AIzaSy...",
    summary: "Fast Vision & Deck Builder with generous free tier (gemini-2.5-flash)",
  },
  {
    id: "groq",
    name: "Groq (Fast Vision & Decks)",
    tier: "Free Tier",
    signupUrl: "https://console.groq.com/keys",
    placeholder: "gsk_...",
    summary: "Ultra-fast free-tier Qwen Vision card scanner & GPT-OSS deck strategist (auto-discovers active models)",
  },
  {
    id: "openrouter",
    name: "OpenRouter (:free Models)",
    tier: "Free Tier",
    signupUrl: "https://openrouter.ai/keys",
    placeholder: "sk-or-v1-...",
    summary: "Access free vision models like Gemma 4 26B (:free) with automatic free-model rotation",
  },
  {
    id: "ollama",
    name: "Ollama / LM Studio (Self-Hosted)",
    tier: "100% Free Local",
    signupUrl: "https://ollama.com",
    placeholder: "http://192.168.1.50:11434/v1",
    summary: "Run llama3.2-vision or qwen2.5vl locally on your own server/PC with 0 cloud cost",
    isUrlInsteadOfKey: true,
  },
  {
    id: "openai",
    name: "OpenAI (GPT-4o mini)",
    tier: "Paid",
    signupUrl: "https://platform.openai.com/api-keys",
    placeholder: "sk-proj-...",
    summary: "Accurate GPT-4o mini vision card recognition & strategy generation",
  },
  {
    id: "anthropic",
    name: "Anthropic Claude",
    tier: "Paid",
    signupUrl: "https://console.anthropic.com/settings/keys",
    placeholder: "sk-ant-...",
    summary: "Claude 3.5 Haiku vision scanning & detailed deck guides",
  },
];

export const VALID_AI_PROVIDERS = new Set<string>([
  "server",
  ...AI_PROVIDER_CATALOG.map((p) => p.id),
]);

export interface ResolvedAiTarget {
  provider: AiProviderId;
  apiKey: string;
  baseUrl?: string;
  visionModel: string;
  deckModel: string;
  label: string;
}

export interface AiJsonResult<T> {
  data: T | null;
  inputTokens: number;
  outputTokens: number;
  model: string;
  provider: AiProviderId;
  error?: string;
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

export function extractJsonBlock(rawText: string): string {
  // Strip <think>...</think> reasoning blocks emitted by Qwen / Nemotron / reasoning models
  const withoutThink = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();
  const fenced = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  const firstBrace = withoutThink.indexOf("{");
  const lastBrace = withoutThink.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return withoutThink.slice(firstBrace, lastBrace + 1);
  }
  return withoutThink;
}

const OPENROUTER_FREE_VISION_FALLBACKS = [
  "google/gemma-4-26b-a4b-it:free",
  "google/gemma-4-31b-it:free",
  "nvidia/nemotron-3.5-super-vl:free",
];

const OPENROUTER_FREE_DECK_FALLBACKS = [
  "google/gemma-4-26b-a4b-it:free",
  "google/gemma-4-31b-it:free",
  "nvidia/nemotron-3.5-lightning:free",
];

const GROQ_VISION_FALLBACKS = [
  "qwen/qwen3.8-27b",
  "meta-llama/llama-4-scout-17b-16e-instruct",
];

const GROQ_DECK_FALLBACKS = [
  "openai/gpt-oss-120b",
  "qwen/qwen3.8-27b",
  "openai/gpt-oss-20b",
];

let openRouterModelCache: {
  fetchedAt: number;
  vision: string[];
  text: string[];
} | null = null;

async function discoverOpenRouterFreeModels(
  mode: "vision" | "deck"
): Promise<string[]> {
  const now = Date.now();
  if (openRouterModelCache && now - openRouterModelCache.fetchedAt < 3_600_000) {
    return mode === "vision"
      ? openRouterModelCache.vision
      : openRouterModelCache.text;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    const res = await fetch("https://openrouter.ai/api/v1/models", {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const payload = (await res.json()) as {
      data?: Array<{
        id: string;
        architecture?: { input_modalities?: string[]; modality?: string };
      }>;
    };
    const freeModels = (payload.data ?? []).filter((m) =>
      m.id.endsWith(":free")
    );
    const vision = freeModels
      .filter(
        (m) =>
          (m.architecture?.input_modalities ?? []).includes("image") ||
          (m.architecture?.modality ?? "").includes("image")
      )
      .map((m) => m.id);
    const text = freeModels.map((m) => m.id);
    openRouterModelCache = { fetchedAt: now, vision, text };
    return mode === "vision" ? vision : text;
  } catch {
    return [];
  }
}

let groqModelCache: { fetchedAt: number; ids: string[] } | null = null;

async function discoverGroqActiveModels(
  apiKey: string,
  mode: "vision" | "deck"
): Promise<string[]> {
  const now = Date.now();
  let ids: string[] = [];
  if (groqModelCache && now - groqModelCache.fetchedAt < 3_600_000) {
    ids = groqModelCache.ids;
  } else {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8_000);
      const res = await fetch("https://api.groq.com/openai/v1/models", {
        signal: controller.signal,
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      clearTimeout(timer);
      if (res.ok) {
        const payload = (await res.json()) as {
          data?: Array<{ id: string; active?: boolean }>;
        };
        ids = (payload.data ?? [])
          .filter((m) => m.active !== false)
          .map((m) => m.id);
        groqModelCache = { fetchedAt: now, ids };
      }
    } catch {
      return [];
    }
  }

  // Exclude whisper/TTS/guard/embedding models
  const chatIds = ids.filter(
    (id) => !/whisper|tts|guard|embed|moderation|orpheus|playai/i.test(id)
  );
  if (mode === "vision") {
    return chatIds.filter((id) =>
      /vision|vl|scout|maverick|qwen3\.8|qwen3-vl|gemma-4|omni|multimodal|muse/i.test(
        id
      )
    );
  }
  return chatIds.sort((a, b) => {
    const score = (x: string) =>
      /gpt-oss-120b|qwen3|llama-3\.3|llama-4/i.test(x) ? 0 : 1;
    return score(a) - score(b);
  });
}

async function getCandidateModelsForTarget(
  target: ResolvedAiTarget,
  mode: "vision" | "deck"
): Promise<string[]> {
  const primary = mode === "vision" ? target.visionModel : target.deckModel;
  const list: string[] = [primary];

  if (target.provider === "openrouter") {
    const staticFallbacks =
      mode === "vision"
        ? OPENROUTER_FREE_VISION_FALLBACKS
        : OPENROUTER_FREE_DECK_FALLBACKS;
    for (const m of staticFallbacks) {
      if (!list.includes(m)) list.push(m);
    }
    const live = await discoverOpenRouterFreeModels(mode);
    for (const m of live) {
      if (!list.includes(m)) list.push(m);
    }
    return list.slice(0, 4);
  }

  if (target.provider === "groq") {
    const staticFallbacks =
      mode === "vision" ? GROQ_VISION_FALLBACKS : GROQ_DECK_FALLBACKS;
    for (const m of staticFallbacks) {
      if (!list.includes(m)) list.push(m);
    }
    const live = await discoverGroqActiveModels(target.apiKey, mode);
    for (const m of live) {
      if (!list.includes(m)) list.push(m);
    }
    return list.slice(0, 3);
  }

  return list;
}

/**
 * Infers a provider from a personal key prefix if the user left provider as "server"/unset,
 * or constructs a ResolvedAiTarget for an explicit personal provider.
 */
export function buildPersonalAiTarget(
  providerPref: string | null | undefined,
  secretValue: string
): ResolvedAiTarget {
  const trimmed = secretValue.trim();
  let provider: AiProviderId = "gemini";

  if (
    providerPref &&
    providerPref !== "server" &&
    VALID_AI_PROVIDERS.has(providerPref)
  ) {
    provider = providerPref as AiProviderId;
  } else if (trimmed.startsWith("gsk_")) {
    provider = "groq";
  } else if (trimmed.startsWith("sk-or-")) {
    provider = "openrouter";
  } else if (trimmed.startsWith("sk-ant-")) {
    provider = "anthropic";
  } else if (trimmed.startsWith("sk-")) {
    provider = "openai";
  } else if (/^https?:\/\//i.test(trimmed)) {
    provider = "ollama";
  }

  return buildTargetForProvider(provider, trimmed);
}

export function buildTargetForProvider(
  provider: AiProviderId,
  credential: string
): ResolvedAiTarget {
  switch (provider) {
    case "groq":
      return {
        provider: "groq",
        apiKey: credential,
        baseUrl: "https://api.groq.com/openai/v1",
        visionModel: env.groqVisionModel,
        deckModel: env.groqDeckModel,
        label: "Groq",
      };
    case "openrouter":
      return {
        provider: "openrouter",
        apiKey: credential,
        baseUrl: "https://openrouter.ai/api/v1",
        visionModel: env.openRouterVisionModel,
        deckModel: env.openRouterDeckModel,
        label: "OpenRouter",
      };
    case "openai":
      return {
        provider: "openai",
        apiKey: credential,
        baseUrl: "https://api.openai.com/v1",
        visionModel: env.openaiVisionModel,
        deckModel: env.openaiDeckModel,
        label: "OpenAI",
      };
    case "anthropic":
      return {
        provider: "anthropic",
        apiKey: credential,
        visionModel: env.anthropicVisionModel,
        deckModel: env.anthropicDeckModel,
        label: "Anthropic Claude",
      };
    case "ollama": {
      const normalized = credential.replace(/\/+$/, "");
      const baseUrl = normalized.endsWith("/v1")
        ? normalized
        : `${normalized}/v1`;
      return {
        provider: "ollama",
        apiKey: "ollama",
        baseUrl,
        visionModel: env.ollamaVisionModel,
        deckModel: env.ollamaDeckModel,
        label: "Ollama (Local)",
      };
    }
    case "gemini":
    default:
      return {
        provider: "gemini",
        apiKey: credential,
        visionModel: env.geminiVisionModel,
        deckModel: env.geminiDeckModel,
        label: "Google Gemini",
      };
  }
}

/**
 * Returns all configured server-level AI providers in priority order (respecting AI_PROVIDER).
 * Multiple configured providers act as an automatic fallback chain if one hits free-tier limits!
 */
export function getConfiguredServerAiTargets(): ResolvedAiTarget[] {
  const available: ResolvedAiTarget[] = [];
  if (env.geminiApiKey) available.push(buildTargetForProvider("gemini", env.geminiApiKey));
  if (env.groqApiKey) available.push(buildTargetForProvider("groq", env.groqApiKey));
  if (env.openRouterApiKey) available.push(buildTargetForProvider("openrouter", env.openRouterApiKey));
  if (env.ollamaBaseUrl) available.push(buildTargetForProvider("ollama", env.ollamaBaseUrl));
  if (env.openaiApiKey) available.push(buildTargetForProvider("openai", env.openaiApiKey));
  if (env.anthropicApiKey) available.push(buildTargetForProvider("anthropic", env.anthropicApiKey));

  if (env.aiProvider !== "auto") {
    available.sort((a, b) => {
      if (a.provider === env.aiProvider) return -1;
      if (b.provider === env.aiProvider) return 1;
      return 0;
    });
  }
  return available;
}

const VISION_CARD_PROMPT = `Identify this English/UK Pokemon Trading Card Game card photo.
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

async function callGeminiVision(
  imageBuffer: Buffer,
  mimeType: string,
  target: ResolvedAiTarget
): Promise<AiJsonResult<VisionCardExtraction>> {
  const model = target.visionModel;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(target.apiKey)}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 22_000);
    const res = await fetch(endpoint, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: VISION_CARD_PROMPT },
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
    const payload = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
      error?: { message?: string };
    };
    if (!res.ok) {
      return {
        data: null,
        inputTokens: 0,
        outputTokens: 0,
        model,
        provider: "gemini",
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
      provider: "gemini",
    };
  } catch (err) {
    return {
      data: null,
      inputTokens: 0,
      outputTokens: 0,
      model,
      provider: "gemini",
      error: String(err),
    };
  }
}

async function callOpenAiCompatVisionSingleModel(
  imageBuffer: Buffer,
  mimeType: string,
  target: ResolvedAiTarget,
  model: string
): Promise<AiJsonResult<VisionCardExtraction>> {
  const endpoint = `${target.baseUrl}/chat/completions`;
  const dataUrl = `data:${mimeType};base64,${imageBuffer.toString("base64")}`;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${target.apiKey}`,
  };
  if (target.provider === "openrouter") {
    headers["HTTP-Referer"] = env.appUrl;
    headers["X-Title"] = "PKM TCG Builder";
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 28_000);
    const res = await fetch(endpoint, {
      method: "POST",
      signal: controller.signal,
      headers,
      body: JSON.stringify({
        model,
        temperature: 0.1,
        max_tokens: 1024,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: VISION_CARD_PROMPT },
              { type: "image_url", image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
    });
    clearTimeout(timer);
    const payload = (await res.json()) as {
      choices?: Array<{
        message?: { content?: string | null; reasoning?: string | null };
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      error?: { message?: string };
    };
    if (!res.ok) {
      return {
        data: null,
        inputTokens: 0,
        outputTokens: 0,
        model,
        provider: target.provider,
        error: payload.error?.message ?? `${target.label} HTTP ${res.status}`,
      };
    }
    const msg = payload.choices?.[0]?.message;
    const rawContent = msg?.content || msg?.reasoning || "";
    const parsed = JSON.parse(
      extractJsonBlock(rawContent)
    ) as VisionCardExtraction;
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Empty JSON object");
    }
    return {
      data: parsed,
      inputTokens: payload.usage?.prompt_tokens ?? 450,
      outputTokens: payload.usage?.completion_tokens ?? 120,
      model,
      provider: target.provider,
    };
  } catch (err) {
    return {
      data: null,
      inputTokens: 0,
      outputTokens: 0,
      model,
      provider: target.provider,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function callOpenAiCompatVision(
  imageBuffer: Buffer,
  mimeType: string,
  target: ResolvedAiTarget
): Promise<AiJsonResult<VisionCardExtraction>> {
  const models = await getCandidateModelsForTarget(target, "vision");
  let lastRes: AiJsonResult<VisionCardExtraction> = {
    data: null,
    inputTokens: 0,
    outputTokens: 0,
    model: target.visionModel,
    provider: target.provider,
    error: `${target.label} has no active vision model configured`,
  };

  for (const model of models) {
    const res = await callOpenAiCompatVisionSingleModel(
      imageBuffer,
      mimeType,
      target,
      model
    );
    lastRes = res;
    if (res.data) return res;
    console.warn(
      `[ai:vision] ${target.label} (${model}) failed: ${res.error ?? "no data"}`
    );
  }
  return lastRes;
}

async function callAnthropicVision(
  imageBuffer: Buffer,
  mimeType: string,
  target: ResolvedAiTarget
): Promise<AiJsonResult<VisionCardExtraction>> {
  const model = target.visionModel;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25_000);
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "x-api-key": target.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 400,
        temperature: 0.1,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: mimeType,
                  data: imageBuffer.toString("base64"),
                },
              },
              { type: "text", text: VISION_CARD_PROMPT },
            ],
          },
        ],
      }),
    });
    clearTimeout(timer);
    const payload = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
      error?: { message?: string };
    };
    if (!res.ok) {
      return {
        data: null,
        inputTokens: 0,
        outputTokens: 0,
        model,
        provider: "anthropic",
        error: payload.error?.message ?? `Anthropic HTTP ${res.status}`,
      };
    }
    const text = payload.content?.find((c) => c.type === "text")?.text ?? "";
    const parsed = JSON.parse(extractJsonBlock(text)) as VisionCardExtraction;
    return {
      data: parsed,
      inputTokens: payload.usage?.input_tokens ?? 500,
      outputTokens: payload.usage?.output_tokens ?? 120,
      model,
      provider: "anthropic",
    };
  } catch (err) {
    return {
      data: null,
      inputTokens: 0,
      outputTokens: 0,
      model,
      provider: "anthropic",
      error: String(err),
    };
  }
}

export async function extractCardWithVisionAi(
  imageBuffer: Buffer,
  mimeType: string,
  target: ResolvedAiTarget
): Promise<AiJsonResult<VisionCardExtraction>> {
  if (target.provider === "gemini") {
    return callGeminiVision(imageBuffer, mimeType, target);
  }
  if (target.provider === "anthropic") {
    return callAnthropicVision(imageBuffer, mimeType, target);
  }
  return callOpenAiCompatVision(imageBuffer, mimeType, target);
}

/**
 * Tries each configured AI vision provider in order (e.g. Gemini -> Groq -> OpenRouter -> Ollama)
 * so if one free-tier provider is rate-limited, card scanning falls through seamlessly!
 */
export async function extractCardWithVisionFallbackChain(
  imageBuffer: Buffer,
  mimeType: string,
  targets: ResolvedAiTarget[]
): Promise<AiJsonResult<VisionCardExtraction> & { providerLabel: string }> {
  let lastResult: (AiJsonResult<VisionCardExtraction> & { providerLabel: string }) = {
    data: null,
    inputTokens: 0,
    outputTokens: 0,
    model: "none",
    provider: "gemini",
    providerLabel: "None",
    error: "No AI provider configured",
  };

  const errors: string[] = [];

  for (const target of targets) {
    const res = await extractCardWithVisionAi(imageBuffer, mimeType, target);
    lastResult = { ...res, providerLabel: target.label };
    if (res.data) {
      return lastResult;
    }
    const conciseErr = (res.error ?? "no data").slice(0, 120);
    errors.push(`${target.label}: ${conciseErr}`);
    console.warn(
      `[ai:vision] ${target.label} (${res.model}) failed: ${res.error ?? "no data"}`
    );
  }

  return {
    ...lastResult,
    error: errors.join(" · ") || lastResult.error,
  };
}

/**
 * Unified structured JSON generation across Gemini, Groq, OpenRouter, OpenAI, Anthropic, and Ollama.
 */
export async function generateAiJson<T>(
  systemPrompt: string,
  userPrompt: string,
  targets: ResolvedAiTarget[],
  options?: { temperature?: number }
): Promise<AiJsonResult<T>> {
  let lastResult: AiJsonResult<T> = {
    data: null,
    inputTokens: 0,
    outputTokens: 0,
    model: "none",
    provider: "gemini",
    error: "No AI provider configured",
  };

  for (const target of targets) {
    const res = await generateSingleProviderJson<T>(
      systemPrompt,
      userPrompt,
      target,
      options
    );
    lastResult = res;
    if (res.data) return res;
    console.warn(
      `[ai:json] ${target.label} (${target.deckModel}) failed: ${res.error ?? "no data"}`
    );
  }
  return lastResult;
}

async function generateSingleProviderJson<T>(
  systemPrompt: string,
  userPrompt: string,
  target: ResolvedAiTarget,
  options?: { temperature?: number }
): Promise<AiJsonResult<T>> {
  const model = target.deckModel;
  const temperature = options?.temperature ?? 0.35;

  if (target.provider === "gemini") {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(target.apiKey)}`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 35_000);
      const res = await fetch(endpoint, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature,
            responseMimeType: "application/json",
          },
        }),
      });
      clearTimeout(timer);
      const payload = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
        error?: { message?: string };
      };
      if (!res.ok) {
        return {
          data: null,
          inputTokens: 0,
          outputTokens: 0,
          model,
          provider: "gemini",
          error: payload.error?.message ?? `Gemini HTTP ${res.status}`,
        };
      }
      const text = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      return {
        data: JSON.parse(extractJsonBlock(text)) as T,
        inputTokens: payload.usageMetadata?.promptTokenCount ?? 1200,
        outputTokens: payload.usageMetadata?.candidatesTokenCount ?? 800,
        model,
        provider: "gemini",
      };
    } catch (err) {
      return {
        data: null,
        inputTokens: 0,
        outputTokens: 0,
        model,
        provider: "gemini",
        error: String(err),
      };
    }
  }

  if (target.provider === "anthropic") {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 35_000);
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "x-api-key": target.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: 2400,
          temperature,
          system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }],
        }),
      });
      clearTimeout(timer);
      const payload = (await res.json()) as {
        content?: Array<{ type?: string; text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
        error?: { message?: string };
      };
      if (!res.ok) {
        return {
          data: null,
          inputTokens: 0,
          outputTokens: 0,
          model,
          provider: "anthropic",
          error: payload.error?.message ?? `Anthropic HTTP ${res.status}`,
        };
      }
      const text = payload.content?.find((c) => c.type === "text")?.text ?? "";
      return {
        data: JSON.parse(extractJsonBlock(text)) as T,
        inputTokens: payload.usage?.input_tokens ?? 1200,
        outputTokens: payload.usage?.output_tokens ?? 800,
        model,
        provider: "anthropic",
      };
    } catch (err) {
      return {
        data: null,
        inputTokens: 0,
        outputTokens: 0,
        model,
        provider: "anthropic",
        error: String(err),
      };
    }
  }

  // OpenAI-compatible (Groq, OpenRouter, OpenAI, Ollama) with automatic live model fallback
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${target.apiKey}`,
  };
  if (target.provider === "openrouter") {
    headers["HTTP-Referer"] = env.appUrl;
    headers["X-Title"] = "PKM TCG Builder";
  }

  const candidateModels = await getCandidateModelsForTarget(target, "deck");
  let lastErr = `${target.label} returned no data`;
  let lastModel = model;

  for (const candModel of candidateModels) {
    lastModel = candModel;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 35_000);
      const res = await fetch(`${target.baseUrl}/chat/completions`, {
        method: "POST",
        signal: controller.signal,
        headers,
        body: JSON.stringify({
          model: candModel,
          temperature,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        }),
      });
      clearTimeout(timer);
      const payload = (await res.json()) as {
        choices?: Array<{ message?: { content?: string | null } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
        error?: { message?: string };
      };
      if (!res.ok) {
        lastErr =
          payload.error?.message ?? `${target.label} HTTP ${res.status}`;
        continue;
      }
      const text = payload.choices?.[0]?.message?.content ?? "";
      return {
        data: JSON.parse(extractJsonBlock(text)) as T,
        inputTokens: payload.usage?.prompt_tokens ?? 1200,
        outputTokens: payload.usage?.completion_tokens ?? 800,
        model: candModel,
        provider: target.provider,
      };
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    data: null,
    inputTokens: 0,
    outputTokens: 0,
    model: lastModel,
    provider: target.provider,
    error: lastErr,
  };
}
