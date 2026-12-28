# Multi-Provider AI Setup & Credit-Protection Guide (`PKM TCG Builder`)

PKM TCG Builder is designed **local-first**:
- **Card scanning (Tier 1)** runs locally on your server using auto card-edge cropping, visual fingerprints, and bundled Tesseract OCR (**0 AI credits**).
- **Deck building** includes a full **offline deterministic synergy engine** with playability & Energy-matching rules (**0 AI credits**).

Adding one or more **AI providers** is **completely optional**, and unlocks:
1. **Tier 2 AI Vision Fallback** — used when a user taps *"Glare / Holo? Try AI Vision"* on a glossy/full-art card photo.
2. **Hybrid AI Deck Strategist & "Surprise Me!"** — richer custom combos, anti-meta decks, Meta adaptations, and tailored **How to Play & Setup Guides** (still validated by our local TCG Rule Engine).

---

## Supported AI Providers (Including Free & Self-Hosted!)

You can configure **any one** — or **several together** as an automatic fallback chain (if one free tier hits a rate limit, PKM TCG Builder automatically tries the next configured provider!):

| Provider | Cost / Free Tier | Default Vision Model | Default Deck Model | Signup / Info | `.env` Key |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Google Gemini** | **Generous Free Tier** | `gemini-2.5-flash` | `gemini-2.5-flash` | <https://aistudio.google.com/apikey> | `GEMINI_API_KEY=` |
| **Groq** | **Generous Free Tier** | `qwen/qwen3.8-27b` *(auto-discovers active)* | `openai/gpt-oss-120b` | <https://console.groq.com/keys> | `GROQ_API_KEY=` |
| **OpenRouter** | **Free `:free` Models** | `google/gemma-4-26b-a4b-it:free` *(auto-rotates `:free`)* | `google/gemma-4-26b-a4b-it:free` | <https://openrouter.ai/keys> | `OPENROUTER_API_KEY=` |
| **Ollama / LM Studio** | **100% Free Local** | `llama3.2-vision` (or `qwen2.5vl`) | `llama3.2` | <https://ollama.com> | `OLLAMA_BASE_URL=` |
| **OpenAI** | Paid (Pay-as-you-go) | `gpt-4o-mini` | `gpt-4o-mini` | <https://platform.openai.com/api-keys> | `OPENAI_API_KEY=` |
| **Anthropic Claude** | Paid (Pay-as-you-go) | `claude-3-5-haiku-latest` | `claude-3-5-haiku-latest` | <https://console.anthropic.com/settings/keys> | `ANTHROPIC_API_KEY=` |

---

## Quick Setup Examples (`.env`)

### Option A — Free Cloud Fallback Chain (Recommended, £0/month)
Sign up for free keys at **Google AI Studio**, **Groq**, and/or **OpenRouter** and drop them into `.env`:

```env
AI_PROVIDER=auto
GEMINI_API_KEY=AIzaSy...
GROQ_API_KEY=gsk_...
OPENROUTER_API_KEY=sk-or-v1-...
```
If Gemini hits a free-tier rate limit, card scanning automatically rolls over to **Groq Vision (`qwen/qwen3.8-27b`)**, then **OpenRouter (`google/gemma-4-26b-a4b-it:free`)** — and both Groq & OpenRouter automatically discover active fallback models if a model is ever retired!

### Option B — 100% Private Local Vision with Ollama (£0/month, Zero Cloud)
If you run [Ollama](https://ollama.com) (or LM Studio) on your home server or PC:
```bash
ollama pull llama3.2-vision
```
Then add to `.env`:
```env
AI_PROVIDER=ollama
OLLAMA_BASE_URL=http://192.168.1.50:11434/v1
OLLAMA_VISION_MODEL=llama3.2-vision
OLLAMA_DECK_MODEL=llama3.2
```

### Option C — OpenAI or Anthropic Claude
```env
AI_PROVIDER=openai
OPENAI_API_KEY=sk-proj-...
# or
AI_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-...
```

### Per-User Personal Keys (Friends Bring Their Own Provider!)
Every user on your server can choose their own personal AI provider (**Gemini, Groq, OpenRouter, Ollama, OpenAI, or Claude**) under **Settings & Themes → Optional Personal AI Provider**. Personal keys are encrypted at rest with `AES-256-GCM` (`APP_ENCRYPTION_KEY`) and bypass your shared server daily/monthly caps.

---

## Built-In Credit-Protection Limits (`.env`)

PKM TCG Builder enforces **five automatic safety layers** in PostgreSQL so friends sharing your server can never accidentally drain your credits:

```env
# Per-user burst limits (requests per minute)
AI_USER_BURST_SCANS_PER_MIN=6
AI_USER_BURST_DECKS_PER_MIN=2

# Per-user daily limits (recommended safe defaults for small friend groups)
AI_USER_DAILY_SCAN_LIMIT=40
AI_USER_DAILY_DECK_LIMIT=10

# Server-wide daily caps across all accounts combined
AI_GLOBAL_DAILY_SCAN_LIMIT=200
AI_GLOBAL_DAILY_DECK_LIMIT=50

# Hard monthly server-wide token circuit breaker
# Once reached, AI endpoints pause gracefully and fall back to local scanning & offline deck builder.
AI_GLOBAL_MONTHLY_TOKEN_BUDGET=5000000
```

- **SHA-256 Scan Deduplication Cache**: Re-scanning or retrying the exact same card photo reuses the cached result for **0 credits**.
- **Live Admin Guardrail Controls**: Admins can adjust all daily caps, burst limits, and the **Global Monthly Token Budget** (or set any cap to `0` to pause shared AI immediately) right inside **Settings → Server Admin → AI Credit Guardrails & Monthly Usage → Edit Guardrails** — changes save to PostgreSQL and apply immediately without restarting Docker, with a one-click **Reset to `.env` Defaults** button.
- **Billing Safety Tip**: If you enable billing on Gemini/OpenAI/Anthropic, also set a hard monthly budget alert (e.g. **£5/month**) in that provider's billing console.
