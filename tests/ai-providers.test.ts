import { describe, expect, it } from "vitest";
import {
  AI_PROVIDER_CATALOG,
  buildPersonalAiTarget,
  buildTargetForProvider,
  extractJsonBlock,
} from "@/lib/ai/providers";

describe("Multi-Provider AI Vision & JSON Engine", () => {
  it("lists all 6 supported providers including free tiers and self-hosted Ollama", () => {
    const ids = AI_PROVIDER_CATALOG.map((p) => p.id);
    expect(ids).toEqual([
      "gemini",
      "groq",
      "openrouter",
      "ollama",
      "openai",
      "anthropic",
    ]);
  });

  it("infers provider automatically from personal API key prefixes & Ollama URLs", () => {
    expect(buildPersonalAiTarget("server", "gsk_test123").provider).toBe("groq");
    expect(buildPersonalAiTarget("server", "sk-or-v1-abc").provider).toBe("openrouter");
    expect(buildPersonalAiTarget("server", "sk-ant-api03-xyz").provider).toBe("anthropic");
    expect(buildPersonalAiTarget("server", "sk-proj-xyz").provider).toBe("openai");
    expect(buildPersonalAiTarget("server", "AIzaSyTest").provider).toBe("gemini");

    const ollama = buildPersonalAiTarget("ollama", "http://192.168.1.50:11434/");
    expect(ollama.provider).toBe("ollama");
    expect(ollama.baseUrl).toBe("http://192.168.1.50:11434/v1");
  });

  it("extracts valid JSON from fenced markdown, reasoning <think> blocks, or mixed prose responses", () => {
    const fenced = 'Here is the card:\n```json\n{"cardName": "Charizard ex"}\n```';
    expect(JSON.parse(extractJsonBlock(fenced))).toEqual({
      cardName: "Charizard ex",
    });

    const withThink =
      '<think>Looking at the card title {maybe} Heat Rotom ex 119/103</think>\n{"cardName":"Heat Rotom ex","collectorNumber":"119","hp":190}';
    expect(JSON.parse(extractJsonBlock(withThink))).toEqual({
      cardName: "Heat Rotom ex",
      collectorNumber: "119",
      hp: 190,
    });

    const groqTarget = buildTargetForProvider("groq", "gsk_demo");
    expect(groqTarget.baseUrl).toBe("https://api.groq.com/openai/v1");
    expect(groqTarget.visionModel).toBe("qwen/qwen3.8-27b");

    const orTarget = buildTargetForProvider("openrouter", "sk-or-v1-demo");
    expect(orTarget.visionModel).toBe("google/gemma-4-26b-a4b-it:free");
  });
});
