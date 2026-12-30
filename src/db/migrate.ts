import { pool } from "./index";

const MIGRATION_SQL = `
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);

CREATE TABLE IF NOT EXISTS invite_codes (
  code TEXT PRIMARY KEY,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  label TEXT DEFAULT '',
  max_uses INTEGER NOT NULL DEFAULT 5,
  uses_count INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'pokeball',
  assume_unlimited_basic_energy BOOLEAN NOT NULL DEFAULT TRUE,
  enable_trade_matching BOOLEAN NOT NULL DEFAULT FALSE,
  auto_offer_spares_over_four BOOLEAN NOT NULL DEFAULT FALSE,
  default_format TEXT NOT NULL DEFAULT 'unlimited',
  ai_provider TEXT NOT NULL DEFAULT 'server',
  encrypted_custom_ai_key TEXT,
  trade_share_slug TEXT UNIQUE,
  trade_share_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS ai_provider TEXT NOT NULL DEFAULT 'server';
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS trade_share_slug TEXT;
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS trade_share_enabled BOOLEAN NOT NULL DEFAULT FALSE;
CREATE UNIQUE INDEX IF NOT EXISTS user_settings_trade_share_slug_uidx ON user_settings(trade_share_slug) WHERE trade_share_slug IS NOT NULL;

CREATE TABLE IF NOT EXISTS card_sets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  series TEXT NOT NULL DEFAULT '',
  release_date TEXT NOT NULL DEFAULT '',
  official_count INTEGER NOT NULL DEFAULT 0,
  total_count INTEGER NOT NULL DEFAULT 0,
  logo_url TEXT DEFAULT '',
  symbol_url TEXT DEFAULT '',
  local_logo_path TEXT DEFAULT '',
  local_symbol_path TEXT DEFAULT '',
  ptcgo_code TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  set_id TEXT NOT NULL REFERENCES card_sets(id) ON DELETE CASCADE,
  local_id TEXT NOT NULL,
  name TEXT NOT NULL,
  supertype TEXT NOT NULL,
  subtypes JSONB NOT NULL DEFAULT '[]'::jsonb,
  hp INTEGER,
  types JSONB NOT NULL DEFAULT '[]'::jsonb,
  evolves_from TEXT,
  abilities JSONB NOT NULL DEFAULT '[]'::jsonb,
  attacks JSONB NOT NULL DEFAULT '[]'::jsonb,
  weaknesses JSONB NOT NULL DEFAULT '[]'::jsonb,
  resistances JSONB NOT NULL DEFAULT '[]'::jsonb,
  retreat_cost INTEGER,
  regulation_mark TEXT,
  legalities JSONB NOT NULL DEFAULT '{}'::jsonb,
  rarity TEXT DEFAULT '',
  variants JSONB NOT NULL DEFAULT '{}'::jsonb,
  role_tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  rules_text TEXT DEFAULT '',
  image_small TEXT DEFAULT '',
  image_large TEXT DEFAULT '',
  local_thumb_path TEXT DEFAULT '',
  local_high_res_path TEXT DEFAULT '',
  pricing JSONB,
  price_avg_pence INTEGER,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE cards ADD COLUMN IF NOT EXISTS pricing JSONB;
ALTER TABLE cards ADD COLUMN IF NOT EXISTS price_avg_pence INTEGER;
CREATE INDEX IF NOT EXISTS cards_set_id_idx ON cards(set_id);
CREATE INDEX IF NOT EXISTS cards_name_idx ON cards(name);
CREATE INDEX IF NOT EXISTS cards_local_id_idx ON cards(local_id);
CREATE INDEX IF NOT EXISTS cards_supertype_idx ON cards(supertype);
CREATE INDEX IF NOT EXISTS cards_price_avg_pence_idx ON cards(price_avg_pence);
CREATE INDEX IF NOT EXISTS cards_name_trgm_idx ON cards USING gin (name gin_trgm_ops);

CREATE TABLE IF NOT EXISTS card_fingerprints (
  card_id TEXT PRIMARY KEY REFERENCES cards(id) ON DELETE CASCADE,
  full_phash TEXT NOT NULL,
  art_phash TEXT NOT NULL,
  color_histogram JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS custom_collections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  exclude_from_decks BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS custom_collections_user_id_idx ON custom_collections(user_id);

CREATE TABLE IF NOT EXISTS collection_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  custom_collection_id UUID REFERENCES custom_collections(id) ON DELETE SET NULL,
  variant TEXT NOT NULL DEFAULT 'normal',
  condition TEXT NOT NULL DEFAULT 'NM',
  language TEXT NOT NULL DEFAULT 'EN',
  is_graded BOOLEAN NOT NULL DEFAULT FALSE,
  is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
  exclude_from_decks BOOLEAN NOT NULL DEFAULT FALSE,
  is_pack_pull BOOLEAN NOT NULL DEFAULT FALSE,
  grading_company TEXT,
  grade_value TEXT,
  cert_number TEXT,
  slab_value_pence INTEGER,
  quantity INTEGER NOT NULL DEFAULT 1,
  for_trade_qty INTEGER NOT NULL DEFAULT 0,
  paid_pence INTEGER,
  binder_tag TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS custom_collection_id UUID REFERENCES custom_collections(id) ON DELETE SET NULL;
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT 'EN';
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS is_favorite BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS exclude_from_decks BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS is_pack_pull BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS cert_number TEXT;
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS slab_value_pence INTEGER;
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS paid_pence INTEGER;
CREATE INDEX IF NOT EXISTS collection_user_id_idx ON collection_items(user_id);
CREATE INDEX IF NOT EXISTS collection_user_card_idx ON collection_items(user_id, card_id);
CREATE INDEX IF NOT EXISTS collection_custom_col_idx ON collection_items(custom_collection_id);

CREATE TABLE IF NOT EXISTS wishlist_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  desired_variant TEXT NOT NULL DEFAULT 'any',
  desired_quantity INTEGER NOT NULL DEFAULT 1,
  priority TEXT NOT NULL DEFAULT 'normal',
  target_price_pence INTEGER,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE wishlist_items ADD COLUMN IF NOT EXISTS target_price_pence INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS wishlist_user_card_variant_uidx ON wishlist_items(user_id, card_id, desired_variant);
CREATE INDEX IF NOT EXISTS wishlist_user_id_idx ON wishlist_items(user_id);

CREATE TABLE IF NOT EXISTS decks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  share_slug TEXT UNIQUE,
  name TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'unlimited',
  status TEXT NOT NULL DEFAULT 'active',
  ownership_mode TEXT NOT NULL DEFAULT 'owned_only',
  source_type TEXT NOT NULL DEFAULT 'manual',
  strategy_prompt TEXT DEFAULT '',
  play_guide JSONB,
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  match_notes TEXT DEFAULT '',
  is_public_share BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS decks_user_id_idx ON decks(user_id);

CREATE TABLE IF NOT EXISTS deck_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  deck_id UUID NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL DEFAULT 1,
  is_missing_suggestion BOOLEAN NOT NULL DEFAULT FALSE,
  role_label TEXT DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS deck_cards_deck_card_uidx ON deck_cards(deck_id, card_id);
CREATE INDEX IF NOT EXISTS deck_cards_deck_id_idx ON deck_cards(deck_id);

CREATE TABLE IF NOT EXISTS meta_decks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  archetype TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'standard',
  tier TEXT NOT NULL DEFAULT 'Tier 1',
  description TEXT NOT NULL DEFAULT '',
  play_guide JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS meta_deck_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meta_deck_id UUID NOT NULL REFERENCES meta_decks(id) ON DELETE CASCADE,
  card_id TEXT REFERENCES cards(id) ON DELETE SET NULL,
  card_name_fallback TEXT NOT NULL,
  set_code_fallback TEXT DEFAULT '',
  local_id_fallback TEXT DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 1,
  role_label TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS meta_deck_cards_deck_id_idx ON meta_deck_cards(meta_deck_id);

CREATE TABLE IF NOT EXISTS format_rules (
  format TEXT PRIMARY KEY,
  allowed_regulation_marks JSONB NOT NULL DEFAULT '[]'::jsonb,
  banned_card_names JSONB NOT NULL DEFAULT '[]'::jsonb,
  banned_card_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  rules_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sync_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  status TEXT NOT NULL DEFAULT 'running',
  new_sets_count INTEGER NOT NULL DEFAULT 0,
  new_cards_count INTEGER NOT NULL DEFAULT 0,
  fingerprints_indexed INTEGER NOT NULL DEFAULT 0,
  rules_updated BOOLEAN NOT NULL DEFAULT FALSE,
  meta_decks_updated INTEGER NOT NULL DEFAULT 0,
  summary TEXT DEFAULT '',
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS ai_usage_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL,
  model TEXT NOT NULL,
  used_personal_key BOOLEAN NOT NULL DEFAULT FALSE,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ai_usage_user_created_idx ON ai_usage_logs(user_id, created_at);
CREATE INDEX IF NOT EXISTS ai_usage_created_idx ON ai_usage_logs(created_at);

CREATE TABLE IF NOT EXISTS scan_cache (
  image_hash TEXT PRIMARY KEY,
  extracted_json JSONB NOT NULL,
  source TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS server_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS collection_value_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  snapshot_date TEXT NOT NULL,
  total_avg_pence INTEGER NOT NULL DEFAULT 0,
  total_paid_pence INTEGER NOT NULL DEFAULT 0,
  total_cards INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS col_val_snap_user_date_uidx ON collection_value_snapshots(user_id, snapshot_date);
CREATE INDEX IF NOT EXISTS col_val_snap_user_idx ON collection_value_snapshots(user_id);

CREATE TABLE IF NOT EXISTS sealed_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  product_type TEXT NOT NULL DEFAULT 'etb',
  set_id TEXT REFERENCES card_sets(id) ON DELETE SET NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  paid_pence INTEGER,
  est_value_pence INTEGER,
  notes TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sealed_items_user_id_idx ON sealed_items(user_id);

CREATE TABLE IF NOT EXISTS card_price_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  snapshot_date TEXT NOT NULL,
  avg_pence INTEGER NOT NULL,
  low_pence INTEGER,
  high_pence INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS card_price_hist_card_date_uidx ON card_price_history(card_id, snapshot_date);
CREATE INDEX IF NOT EXISTS card_price_hist_card_idx ON card_price_history(card_id);

CREATE TABLE IF NOT EXISTS sold_ledger_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id TEXT REFERENCES cards(id) ON DELETE SET NULL,
  card_name TEXT NOT NULL,
  set_name TEXT NOT NULL,
  local_id TEXT NOT NULL,
  thumb_url TEXT DEFAULT '',
  variant TEXT NOT NULL DEFAULT 'normal',
  condition TEXT NOT NULL DEFAULT 'NM',
  language TEXT NOT NULL DEFAULT 'EN',
  is_graded BOOLEAN NOT NULL DEFAULT FALSE,
  grading_company TEXT,
  grade_value TEXT,
  disposition TEXT NOT NULL DEFAULT 'sold',
  quantity INTEGER NOT NULL DEFAULT 1,
  paid_pence INTEGER,
  proceeds_pence INTEGER NOT NULL DEFAULT 0,
  fees_pence INTEGER NOT NULL DEFAULT 0,
  notes TEXT DEFAULT '',
  disposed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sold_ledger_user_idx ON sold_ledger_items(user_id);
CREATE INDEX IF NOT EXISTS sold_ledger_user_date_idx ON sold_ledger_items(user_id, disposed_at);
`;

export async function runMigrations(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(MIGRATION_SQL);
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runMigrations()
    .then(() => {
      console.log("[db:migrate] Database schema & extensions verified.");
      process.exit(0);
    })
    .catch((err) => {
      console.error("[db:migrate] Migration failed:", err);
      process.exit(1);
    });
}
