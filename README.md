# PKM TCG Builder

A self-hosted, multi-user, mobile-first **Progressive Web App (PWA)** for cataloging the complete **UK (English) Pokémon TCG collection**, scanning cards locally on your server, managing Wishlists & friend trades, and building legal 60-card strategy decks.

## Highlights

- **Mobile-First PWA (Android & iOS)** with bottom-tab navigation, iOS safe-area support, and **10 selectable themes** (Light, Dark, System + Poké Ball, Pikachu, Charizard, Bulbasaur, Blastoise, Gengar, Umbreon).
- **100% Local-First Caching**: All UK/English sets, cards, set logos/symbols, card thumbnails, visual fingerprints, format rules, banlists, meta decks, and Tesseract OCR data are stored locally on your server — zero runtime reliance on remote image CDNs.
- **Automated Weekly Background Sync**: A dedicated `sync-worker` container updates new UK sets/cards, rules/banlists, and popular/meta decks weekly (read-only *"Data last updated"* timestamp in the UI; users cannot trigger refreshes).
- **Local-First Tiered Card Scanner**: Matches aligned card photos locally using visual fingerprints + local OCR (**0 AI credits**), with optional Gemini Vision fallback only for tricky holos/glare — keeps working even with zero AI credits.
- **Collector & Grading Rules**: Track Normal, Reverse Holo, Holo, Promo, 1st Ed, Standard vs. Master Set completion, and optional **ACE / PSA / CGC / BGS graded slabs** (strictly collector-only and auto-excluded from the deck builder playable pool).
- **Card Wishlist + UK A4 Printable Checklist**: Add/remove cards, direct **UK singles retailer links** (*Cardmarket, Chaos Cards, Magic Madhouse, Total Cards, Zatu Games, eBay UK*), 1-tap *"Got It → Binder"*, and an ink-friendly UK A4 printable checklist (with optional card photos toggle).
- **Hybrid AI + Deterministic Deck Builder**:
  - Build around **Type, Pokémon, Moves/Mechanics, Playstyle**, or tap **"Surprise Me!"** for an off-beat / anti-meta deck.
  - Supports **Casual/Unlimited, Standard, Expanded, and Gym Leader Challenge (GLC)** + **Strictly Owned** and **Near-Complete** modes.
  - Includes **How to Play & Setup Tips**, **Deck Consistency Snapshot** (exact hypergeometric Mulligan %, Basic count, Draw/Search, Avg Energy Cost), **Win/Loss & Tweak Notes**, **Opening Hand Simulator**, **Cross-Deck Physical Reuse Overlap Alerts**, **PTCGL Export**, **Shareable Deck Links**, and **UK A4 Printable 63×88mm Paper Proxies**.
- **Popular & Current Meta Decks + Save for Later**: Live collection diff progress bars, UK singles links, Save for Later auto-tracking, and *"Adapt to My Cards"*.
- **Opt-In Friend Trade Matcher**: Privacy-first opt-in matching between opted-in friends' Wishlists and trade spares on your server.
- **Multi-User Auth & Credit Guardrails**: Built-in registration/login with invite-code gating (`REGISTRATION_MODE=invite`), first-user Admin, and multi-layer AI credit limits (see [docs/AI_SETUP.md](docs/AI_SETUP.md)).

---

## Publishing to GitHub & Automated Docker Repo (`ghcr.io`)

Once you create your GitHub repository (private or public):

```bash
git init
git add .
git commit -m "Initial release of PKM TCG Builder"
git branch -M main
git remote add origin https://github.com/stewling/pkm-tcg-builder.git
git push -u origin main
```

1. Pushing to `main` (or tagging `v1.0.0`) automatically triggers `.github/workflows/docker-publish.yml`, which runs TypeScript typechecks, unit tests, and publishes multi-arch (`linux/amd64` + `linux/arm64`) Docker images to:
   ```
   ghcr.io/stewling/pkm-tcg-builder:latest
   ```
2. If you want friends to pull the image without authenticating, set the package visibility to **Public** under **GitHub → Packages → pkm-tcg-builder → Package settings** (or keep it private and have friends log in with a read-only `read:packages` token).

---

## Deploying with Docker Compose (Port `1515`)

Both you and your friends can run an instance in 3 steps:

1. Copy `.env.example` to `.env` and fill in strong secrets:
   ```bash
   cp .env.example .env
   ```
   Generate secure secrets:
   ```bash
   openssl rand -hex 32   # Use for SESSION_SECRET
   openssl rand -hex 32   # Use for APP_ENCRYPTION_KEY
   ```
   Update `APP_URL=https://pkm.yourdomain.com`, `POSTGRES_PASSWORD`, and add:
   ```env
   IMAGE_REPO=ghcr.io/stewling/pkm-tcg-builder:latest
   ```
2. Configure optional AI API & safe limits following [docs/AI_SETUP.md](docs/AI_SETUP.md) (or leave `GEMINI_API_KEY=` blank for 100% offline/local mode).
3. Start the stack (listens on port **`1515`**):
   ```bash
   docker compose pull
   docker compose up -d
   ```
4. Register the **first account** — it automatically becomes **Admin** so you can generate invite codes for friends under **Settings → Server Admin**.

### Keeping Your Server Up to Date
```bash
docker compose pull && docker compose up -d
```

---

## Reverse Proxy Configuration (HTTPS Required for Mobile Camera)

Mobile browsers require **HTTPS** for live camera scanning (`getUserMedia`). Point your reverse proxy at `http://<docker-host>:1515` and ensure `TRUST_PROXY=true` and `APP_URL=https://...` are set in `.env`.

### Nginx Proxy Manager (NPM)
- **Domain Names**: `pkm.yourdomain.com`
- **Scheme**: `http`
- **Forward Hostname / IP**: your Docker host IP (or `app` if on the same Docker network)
- **Forward Port**: `1515`
- Enable **Block Common Exploits**, **SSL (Let's Encrypt)**, and **Force SSL**.

### Nginx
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

### Caddy
```caddyfile
pkm.yourdomain.com {
    reverse_proxy 127.0.0.1:1515
}
```

---

## Database Backup & Restore

### Backup PostgreSQL
```bash
docker compose exec -T db pg_dump -U pkmbuilder pkm_tcg_builder | gzip > backup-$(date +%F).sql.gz
```

### Restore PostgreSQL
```bash
gunzip -c backup-YYYY-MM-DD.sql.gz | docker compose exec -T db psql -U pkmbuilder pkm_tcg_builder
```

---

## Local Development Commands

```bash
npm install
npm run typecheck
npm test
npm run dev      # Runs on http://localhost:1515
```
