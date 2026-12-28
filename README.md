<div align="center">
  <img src="public/icon-512.png" alt="PKM TCG Builder" width="110" height="110" />
  <h1>PKM TCG Builder</h1>
  <p>
    <strong>Self-hosted, multi-user, mobile-first UK Pokémon TCG Collector, National Pokédex, Local Card Scanner &amp; Strategy Deck Builder (PWA)</strong>
  </p>
  <p>
    <img alt="Docker Multi-Arch" src="https://img.shields.io/badge/Docker-amd64%20%7C%20arm64-2496ED?logo=docker&logoColor=white" />
    <img alt="Port 1515" src="https://img.shields.io/badge/Port-1515-ef4444" />
    <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-000000?logo=next.js" />
    <img alt="PostgreSQL 16" src="https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white" />
    <img alt="License MIT" src="https://img.shields.io/badge/License-MIT-10b981" />
  </p>
</div>

---

## Feature Summary

| Area | What's Included |
| :--- | :--- |
| **UK Card Catalog & Local Caching** | Full English/UK Pokémon TCG catalog cached locally on your server (cards, artwork WebPs, set logos, visual fingerprints, format rules, banlists & 10 Meta decks). Automated weekly background sync + Admin-only **Sync Now** button. Works reliably behind reverse proxies with zero remote CDN dependency at runtime. |
| **9-Pocket Binder & Custom Collections** | Visual **3×3 9-Pocket Binder** (default) or **List View** with 3D holographic tilt/shimmer, **Favourites**, **Custom Collections** (e.g. a *Ditto Binder*), **Collector-Only deck locks**, **ACE / PSA / CGC / BGS graded slabs** (automatically excluded from playable decks), optional **Paid £ Purchase Price & Gain/Loss tracking**, **Top 10 Valuable Cards & Slabs**, and **Collection Value History sparkline**. |
| **UK Set Master Tracker** | Dedicated visual grid of every UK expansion with cached **official set logos**, **Standard vs. Master Set** `%` completion bars, estimated **UK £ GBP cost to finish**, series/progress filtering, and 1-tap **"Missing Cards"** hunting. |
| **National Pokédex (Gen 1–9)** | Game-style **1,025-species National Pokédex** (`#0001 Bulbasaur` → `#1025 Pecharunt`) divided by Generations 1–9 with overall & per-region catch percentages, **uniform official Pokémon character artwork cached locally on your server** (full colour for caught species, dimmed monochrome for missing species — zero card-art clutter or missing placeholders), and **exact species-matched** UK catalog hunting (e.g. *Mew* excludes *Mewtwo*). |
| **UK GBP Prices & Valuations** | Weekly-synced **Min / Average / Max UK GBP (£)** market prices per card & variant (Cardmarket EUR + TCGplayer USD → GBP), total **Collection Valuation**, **Custom Collection values**, **Wishlist cost**, and **Full Deck + Missing Cards Cost** before you commit to buying. |
| **UK Card Explorer & Rapid Mass Add** | Search by name, move text, or shorthand (`SVI 125`), **Hide Owned Cards** filter, full set display without pagination, and **Mass Select with per-card `- / +` quantities** to log booster openings in seconds. |
| **Offline-First Camera & Binder Scanner** | **Single-Card Live Auto-Scan** (barcode-style continuous overlay with `- / +` qty, optional hands-free turbo auto-add + Undo) AND **Binder Page Scanner** (slices 9-pocket `3×3`, 4-pocket `2×2`, or 12-pocket `3×4` binder sheets in one go, skips empty sleeves, per-pocket AI Rescue) — powered by **in-memory cached visual fingerprints + local OCR (0 AI credits)** with 6-provider AI Vision fallback and live model auto-discovery. |
| **Strategy Deck Builder & Meta Decks** | Build legal 60-card decks by **Type, Pokémon, Move/Mechanic, Playstyle**, or **Surprise Me!** across *Unlimited, Standard, Expanded, and GLC*. Smart **Playability & Energy-Matching rules** stop unworkable decks, plus **Visual Deck Spread**, **How to Play Tips**, **1,000-Draw Monte Carlo Opening Hand, Mulligan & 6-Prize Simulator**, **Cross-Deck Card Reuse Alerts**, **PTCGL Export**, **Share Links**, **UK A4 Paper Proxies**, and **10 Popular & Meta Decks** with *Save for Later*. |
| **Wishlist, UK Retailers & Trades** | Card Wishlist with UK singles links (*Cardmarket, Chaos Cards, Magic Madhouse, Total Cards, Zatu Games, eBay UK*), **UK A4 Printable Wishlist** (with optional card photos), and privacy-first **Opt-In Friend Trade Matching**. |
| **20 Themes, Spreadsheets & Multi-User Admin** | **20 selectable themes** (3 Standard + 17 Pokémon Light & Dark themes) inside a compact Settings picker, **Excel / Google Sheets (`.xlsx`) + CSV + JSON** export/import, confirmed **Collection Reset**, iOS/Android home-screen PNG PWA icons, invite-gated multi-user accounts, and **Admin User Management** (view accounts, one-time friend password reset, role management & live editable AI guardrails). |

---

## Screenshots

### Mobile PWA (iOS & Android)

<table>
  <tr>
    <td width="33%" align="center">
      <img src="docs/screenshots/mobile-binder.png" alt="Mobile 9-Pocket Binder and GBP Valuation" />
      <br /><sub><strong>9-Pocket Binder</strong> — Holo cards &amp; GBP value</sub>
    </td>
    <td width="33%" align="center">
      <img src="docs/screenshots/mobile-scanner.png" alt="Mobile Offline-First Card Scanner" />
      <br /><sub><strong>Card Scanner</strong> — Local OCR + AI Vision fallback</sub>
    </td>
    <td width="33%" align="center">
      <img src="docs/screenshots/mobile-pokedex.png" alt="Mobile National Pokédex Gen 1 to 9" />
      <br /><sub><strong>National Pokédex</strong> — Gen 1–9 catch tracker</sub>
    </td>
  </tr>
</table>

### Desktop View

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/binder-9pocket.png" alt="9-Pocket Visual Binder and GBP Collection Valuation" />
      <br /><sub><strong>My Collection</strong> — 9-Pocket holographic binder, Favourites, Custom Collections &amp; UK GBP valuation</sub>
    </td>
    <td width="50%">
      <img src="docs/screenshots/pokedex.png" alt="National Pokédex Tracker Generations 1 to 9" />
      <br /><sub><strong>National Pokédex</strong> — All 1,025 Pokémon across Gen 1–9 with overall &amp; regional completion %</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/deck-builder.png" alt="60-Card Strategy Deck Builder and Visual Spread" />
      <br /><sub><strong>Deck Builder</strong> — Legal &amp; playability validation, 1,000-draw Monte Carlo hand/mulligan simulator, setup tips &amp; Visual Spread</sub>
    </td>
    <td width="50%">
      <img src="docs/screenshots/set-tracker.png" alt="UK Set Master Tracker with Official Logos and GBP Completion Cost" />
      <br /><sub><strong>UK Set Master Tracker</strong> — Standard &amp; Master Set % bars, cached official logos, UK £ cost to finish &amp; 1-tap missing card hunt</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/screenshots/meta-and-card-modal.png" alt="Popular Meta Decks and 3D Holo Card Detail Modal" width="68%" />
      <br /><sub><strong>Meta Decks &amp; Card Inspector</strong> — 3D holo card modal, Energy cost orbs, Min/Avg/Max GBP prices, Paid £ P/L &amp; UK singles links</sub>
    </td>
  </tr>
</table>

---

## Quick Start with Docker & Docker Compose (Port `1515`)

Pre-built multi-architecture images (`linux/amd64` + `linux/arm64` — works on x86 servers, Unraid, Synology, Proxmox, and Raspberry Pi) are published automatically to GitHub Container Registry:

```text
ghcr.io/stewling/pkm-tcg-builder:latest
```

### 1. Create a folder and `docker-compose.yml`

```yaml
services:
  db:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER:-pkmbuilder}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?Set POSTGRES_PASSWORD in .env}
      POSTGRES_DB: ${POSTGRES_DB:-pkm_tcg_builder}
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER:-pkmbuilder} -d ${POSTGRES_DB:-pkm_tcg_builder}"]
      interval: 10s
      timeout: 5s
      retries: 5

  app:
    image: ${IMAGE_REPO:-ghcr.io/stewling/pkm-tcg-builder:latest}
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    ports:
      - "${HOST_PORT:-1515}:1515"
    env_file:
      - .env
    environment:
      PORT: 1515
      MEDIA_CACHE_DIR: /data/media-cache
      DATABASE_URL: postgresql://${POSTGRES_USER:-pkmbuilder}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB:-pkm_tcg_builder}
    volumes:
      - media_cache:/data/media-cache

  sync-worker:
    image: ${IMAGE_REPO:-ghcr.io/stewling/pkm-tcg-builder:latest}
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    command: ["npx", "tsx", "src/worker/index.ts"]
    env_file:
      - .env
    environment:
      MEDIA_CACHE_DIR: /data/media-cache
      DATABASE_URL: postgresql://${POSTGRES_USER:-pkmbuilder}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB:-pkm_tcg_builder}
    volumes:
      - media_cache:/data/media-cache

volumes:
  pgdata:
  media_cache:
```

### 2. Create `.env`

Generate strong secrets first:
```bash
openssl rand -hex 32   # SESSION_SECRET
openssl rand -hex 32   # APP_ENCRYPTION_KEY
```

Save as `.env` in the same folder:
```env
# Required Server & Database Settings
APP_URL=https://pkm.yourdomain.com
HOST_PORT=1515
TRUST_PROXY=true
POSTGRES_USER=pkmbuilder
POSTGRES_PASSWORD=change_me_to_a_strong_password
POSTGRES_DB=pkm_tcg_builder
SESSION_SECRET=paste_first_64_char_hex_secret
APP_ENCRYPTION_KEY=paste_second_64_char_hex_secret

# Registration Mode: "invite" (recommended for friends), "open", or "closed"
REGISTRATION_MODE=invite

# Optional AI API (leave blank for 100% free local/offline mode — see Optional APIs below)
GEMINI_API_KEY=
```

### 3. Start & Create Your Admin Account

```bash
docker compose pull
docker compose up -d
```

1. Open `http://<your-server-ip>:1515` (or your HTTPS domain) and **register the first account** — it automatically becomes **Admin**.
2. Go to **Settings & Themes → Server Admin** to generate invite codes for friends, view catalog sync progress, or trigger a manual **Sync Now** (the `sync-worker` also syncs automatically on first boot and every Sunday at 03:00).
3. On iPhone or Android, open your HTTPS URL and tap **Share → Add to Home Screen** (iOS) or **Install App** (Android) for the full-screen PWA experience.

### Updating to the Latest Version

```bash
docker compose pull && docker compose up -d
```
*(Database migrations run automatically on startup.)*

---

## Optional APIs & Credit Guardrails

**You do NOT need any API keys to run PKM TCG Builder.** Out of the box (with zero keys configured), you get:
- Complete UK/English card catalog, artwork & set logos (TCGdex + static GitHub `PokemonTCG/pokemon-tcg-data` + Limitless CDN)
- UK GBP Min / Average / Max market prices (TCGdex Cardmarket & TCGplayer feeds)
- Local offline camera card scanning (visual fingerprints + bundled Tesseract OCR)
- Deterministic 60-card strategy deck builder, playability checks & 10 Meta decks

### Optional: Multi-Provider AI Vision & Deck Builder (Free Tiers & Self-Hosted Supported!)
Configure **any one** — or **multiple together** as an automatic fallback chain (if one free tier hits a rate limit or rotates models, PKM TCG Builder automatically rolls over to the next configured provider or discovers active free models live):

| Provider | Free Tier? | Default Vision Model | Default Deck Model | Where to Get Key | `.env` Variable |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Google Gemini** | **Free Tier** | `gemini-2.5-flash` | `gemini-2.5-flash` | <https://aistudio.google.com/apikey> | `GEMINI_API_KEY=` |
| **Groq** | **Free Tier** | `qwen/qwen3.8-27b` *(auto-discovers active)* | `openai/gpt-oss-120b` | <https://console.groq.com/keys> | `GROQ_API_KEY=` |
| **OpenRouter** | **Free `:free` Models** | `google/gemma-4-26b-a4b-it:free` *(auto-rotates `:free`)* | `google/gemma-4-26b-a4b-it:free` | <https://openrouter.ai/keys> | `OPENROUTER_API_KEY=` |
| **Ollama / LM Studio** | **100% Free Local** | `llama3.2-vision` | `llama3.2` | <https://ollama.com> | `OLLAMA_BASE_URL=` |
| **OpenAI** | Paid | `gpt-4o-mini` | `gpt-4o-mini` | <https://platform.openai.com/api-keys> | `OPENAI_API_KEY=` |
| **Anthropic Claude** | Paid | `claude-3-5-haiku-latest` | `claude-3-5-haiku-latest` | <https://console.anthropic.com/settings/keys> | `ANTHROPIC_API_KEY=` |

Example `.env` using a **£0/month multi-provider free fallback chain** + credit guardrails:
```env
AI_PROVIDER=auto
GEMINI_API_KEY=AIzaSy...
GROQ_API_KEY=gsk_...
OPENROUTER_API_KEY=sk-or-v1-...
# Or 100% local Ollama: OLLAMA_BASE_URL=http://192.168.1.50:11434/v1

AI_USER_DAILY_SCAN_LIMIT=40
AI_USER_DAILY_DECK_LIMIT=10
AI_GLOBAL_MONTHLY_TOKEN_BUDGET=5000000
```

- **Live Editable Admin Guardrails**: Admins can adjust all daily caps, burst limits, and the **Global Monthly Token Budget** (or set any cap to `0` to pause shared AI credits immediately) right from **Settings → Server Admin → Edit Guardrails** without restarting Docker.
- **Personal Friend Keys**: Users can also pick their own personal provider & enter their own key (encrypted at rest with `AES-256-GCM`) under **Settings & Themes → Optional Personal AI Provider**.

See **[docs/AI_SETUP.md](docs/AI_SETUP.md)** for full provider setup, Ollama instructions, and credit-protection guardrails.

---

## Reverse Proxy Configuration (HTTPS for Mobile Camera)

Mobile browsers require **HTTPS** for live camera scanning (`getUserMedia`). Forward traffic to `http://<docker-host>:1515` with `TRUST_PROXY=true` and `APP_URL=https://...` in `.env`.

<details>
<summary><strong>Nginx Proxy Manager (NPM)</strong></summary>

- **Domain Names**: `pkm.yourdomain.com`
- **Scheme**: `http`
- **Forward Hostname / IP**: your Docker host IP
- **Forward Port**: `1515`
- Enable **Block Common Exploits**, **SSL (Let's Encrypt)**, and **Force SSL**.

</details>

<details>
<summary><strong>Nginx</strong></summary>

```nginx
server {
    listen 443 ssl http2;
    server_name pkm.yourdomain.com;

    client_max_body_size 10m;

    location / {
        proxy_pass http://127.0.0.1:1515;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

</details>

<details>
<summary><strong>Caddy</strong></summary>

```caddyfile
pkm.yourdomain.com {
    reverse_proxy 127.0.0.1:1515
}
```

</details>

---

## Database Backup & Restore

```bash
# Backup PostgreSQL
docker compose exec -T db pg_dump -U pkmbuilder pkm_tcg_builder | gzip > backup-$(date +%F).sql.gz

# Restore PostgreSQL
gunzip -c backup-YYYY-MM-DD.sql.gz | docker compose exec -T db psql -U pkmbuilder pkm_tcg_builder
```

Users can also export their personal collection at any time from **Settings → Import, Export & Spreadsheets** as **Excel / Google Sheets (`.xlsx`)**, **CSV (`.csv`)**, or **JSON Backup (`.json`)**.

---

## Local Development

```bash
npm install
npm run typecheck
npm test
npm run dev      # http://localhost:1515
```
