# AI API Setup & Credit-Protection Guide (`PKM TCG Builder`)

PKM TCG Builder is designed **local-first**:
- **Card scanning (Tier 1)** runs locally on your server using visual fingerprints + locally bundled Tesseract OCR (**0 AI credits**).
- **Deck building** includes a full **offline deterministic synergy engine** (**0 AI credits**).

Adding a **Google Gemini API key** is **optional**, and unlocks:
1. **Tier 2 AI Vision Fallback** — only used when a user explicitly taps *"Glare / Holo? Try AI Vision"* on a tricky card photo.
2. **Hybrid AI Deck Strategist & "Surprise Me!"** — builds richer combos, anti-meta decks, Meta adaptations, and tailored **How to Play & Setup Guides** (still strictly checked by our local TCG Rule Validator).

---

## Step 1 — Get Your Gemini API Key

1. Visit **Google AI Studio**: <https://aistudio.google.com/apikey>
2. Sign in with your Google account and click **Create API Key**.
3. Copy the generated key (`AIza...`).
4. Paste it into your server's `.env` file (never commit `.env` to Git!):
   ```env
   GEMINI_API_KEY=AIzaYourRealKeyHere
   GEMINI_VISION_MODEL=gemini-2.5-flash
   GEMINI_DECK_MODEL=gemini-2.5-flash
   ```

> **Free Tier vs. Pay-As-You-Go**:
> - **Free Tier** on Gemini Flash is great for personal/small-group testing with zero billing risk (Google simply rate-limits once the free quota is hit, and PKM TCG Builder automatically falls back to local/offline mode!).
> - **Pay-As-You-Go** removes free-tier RPM bottlenecks and costs fractions of a penny per deck/scan on `gemini-2.5-flash`.

---

## Step 2 — Set a Hard Monthly Spend Alert & Cap in Google Cloud (Strongly Recommended)

If you enable billing on your Gemini project, protect your wallet at the **Google Cloud level** in addition to our app-level guardrails:

1. Open **Google Cloud Console → Billing → Budgets & alerts**.
2. Create a monthly budget (for example **£5 / month** — on Gemini 2.5 Flash, £5 covers **thousands** of scans and deck builds!).
3. Set email alerts at **50%**, **90%**, and **100%**.
4. In **APIs & Services → Generative Language API → Quotas**, you can also set a hard daily request cap so Google itself refuses requests beyond your comfort zone.

---

## Step 3 — Safe Built-In Credit-Protection Limits (`.env`)

PKM TCG Builder enforces **five automatic safety layers** in PostgreSQL so friends sharing your server can never accidentally drain your credits:

```env
# Recommended Safe Defaults (Small Group of 2–10 Friends)
AI_USER_BURST_SCANS_PER_MIN=6
AI_USER_BURST_DECKS_PER_MIN=2

AI_USER_DAILY_SCAN_LIMIT=40
AI_USER_DAILY_DECK_LIMIT=10

AI_GLOBAL_DAILY_SCAN_LIMIT=200
AI_GLOBAL_DAILY_DECK_LIMIT=50

# Hard monthly server-wide token circuit breaker (~5,000,000 tokens ~= £1–£3 on Flash)
AI_GLOBAL_MONTHLY_TOKEN_BUDGET=5000000
```

### What Each Limit Does
- **Per-User Burst Limit** (`6 scans/min`, `2 deck gens/min`): Blocks double-taps, impatient retries, or runaway browser loops.
- **Per-User Daily Limit** (`40 AI fallback scans/day`, `10 AI decks/day`): Remember, normal card scans use **Tier 1 local matching (0 credits)** — so 40 *fallback* scans/day is huge!
- **Server-Wide Daily Cap** (`200 scans/day`, `50 decks/day`): Hard ceiling across all accounts combined.
- **Monthly Token Circuit Breaker** (`5,000,000 tokens/month`): Tracks exact `input_tokens + output_tokens` in `ai_usage_logs`. If the monthly ceiling is ever reached, the app **automatically pauses Gemini API calls** and falls back seamlessly to:
  - Tier 1 local camera scanning + OCR-prefilled search
  - Offline deterministic 60-card deck builder + deterministic Play Guides
- **SHA-256 Scan Deduplication Cache**: Re-scanning or retrying the exact same card photo reuses the cached result for **0 credits**.

### Tuning Suggestions by Group Size
| Group Size | `AI_USER_DAILY_SCAN_LIMIT` | `AI_USER_DAILY_DECK_LIMIT` | `AI_GLOBAL_MONTHLY_TOKEN_BUDGET` |
|---|---|---|---|
| **Solo / 2–3 Friends (Ultra-Safe)** | `25` | `8` | `2500000` (2.5M) |
| **Small Group (4–10 Friends, Default)** | `40` | `10` | `5000000` (5M) |
| **Zero AI / 100% Free Local Mode** | Leave `GEMINI_API_KEY=` blank | — | `0` |

### Monitoring Usage & Optional Personal Keys
- Log in as the **Admin** account (first registered user) and visit **Settings → Server Admin** to view live monthly token usage and per-user daily call counts.
- Any friend who wants unlimited personal AI generations can optionally add their own Gemini API key under **Settings → Optional Personal Gemini API Key** (stored encrypted at rest with AES-256-GCM using `APP_ENCRYPTION_KEY`).
