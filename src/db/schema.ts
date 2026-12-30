import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export interface CardAbility {
  name: string;
  type: string;
  effect: string;
}

export interface CardAttack {
  name: string;
  cost: string[];
  damage: string;
  effect: string;
}

export interface CardWeakness {
  type: string;
  value: string;
}

export interface CardVariants {
  normal?: boolean;
  reverse?: boolean;
  holo?: boolean;
  firstEdition?: boolean;
  wPromo?: boolean;
}

export interface CardPriceRange {
  lowGbp: number | null;
  avgGbp: number | null;
  highGbp: number | null;
}

export interface CardPricing {
  currency: "GBP";
  source: "cardmarket" | "tcgplayer" | "mixed";
  updatedAt: string;
  lowGbp: number | null;
  avgGbp: number | null;
  highGbp: number | null;
  variants?: Record<string, CardPriceRange>;
}

export interface DeckPlayGuide {
  winCondition: string;
  setupTurns: string[];
  keyCombos: string[];
  proTips: string[];
  watchOuts: string[];
}

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  username: text("username").notNull().unique(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("member"), // 'admin' | 'member'
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const sessions = pgTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)]
);

export const inviteCodes = pgTable("invite_codes", {
  code: text("code").primaryKey(),
  createdBy: uuid("created_by").references(() => users.id, {
    onDelete: "set null",
  }),
  label: text("label").default(""),
  maxUses: integer("max_uses").notNull().default(5),
  usesCount: integer("uses_count").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const userSettings = pgTable("user_settings", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  theme: text("theme").notNull().default("pokeball"),
  assumeUnlimitedBasicEnergy: boolean("assume_unlimited_basic_energy")
    .notNull()
    .default(true),
  enableTradeMatching: boolean("enable_trade_matching")
    .notNull()
    .default(false),
  autoOfferSparesOverFour: boolean("auto_offer_spares_over_four")
    .notNull()
    .default(false),
  defaultFormat: text("default_format").notNull().default("unlimited"),
  aiProvider: text("ai_provider").notNull().default("server"),
  encryptedCustomAiKey: text("encrypted_custom_ai_key"),
  tradeShareSlug: text("trade_share_slug").unique(),
  tradeShareEnabled: boolean("trade_share_enabled").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const cardSets = pgTable("card_sets", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  series: text("series").notNull().default(""),
  releaseDate: text("release_date").notNull().default(""),
  officialCount: integer("official_count").notNull().default(0),
  totalCount: integer("total_count").notNull().default(0),
  logoUrl: text("logo_url").default(""),
  symbolUrl: text("symbol_url").default(""),
  localLogoPath: text("local_logo_path").default(""),
  localSymbolPath: text("local_symbol_path").default(""),
  ptcgoCode: text("ptcgo_code").default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const cards = pgTable(
  "cards",
  {
    id: text("id").primaryKey(),
    setId: text("set_id")
      .notNull()
      .references(() => cardSets.id, { onDelete: "cascade" }),
    localId: text("local_id").notNull(),
    name: text("name").notNull(),
    supertype: text("supertype").notNull(), // 'Pokemon' | 'Trainer' | 'Energy'
    subtypes: jsonb("subtypes").$type<string[]>().notNull().default([]),
    hp: integer("hp"),
    types: jsonb("types").$type<string[]>().notNull().default([]),
    evolvesFrom: text("evolves_from"),
    abilities: jsonb("abilities").$type<CardAbility[]>().notNull().default([]),
    attacks: jsonb("attacks").$type<CardAttack[]>().notNull().default([]),
    weaknesses: jsonb("weaknesses")
      .$type<CardWeakness[]>()
      .notNull()
      .default([]),
    resistances: jsonb("resistances")
      .$type<CardWeakness[]>()
      .notNull()
      .default([]),
    retreatCost: integer("retreat_cost"),
    regulationMark: text("regulation_mark"),
    legalities: jsonb("legalities")
      .$type<{ standard?: boolean; expanded?: boolean }>()
      .notNull()
      .default({}),
    rarity: text("rarity").default(""),
    variants: jsonb("variants").$type<CardVariants>().notNull().default({}),
    roleTags: jsonb("role_tags").$type<string[]>().notNull().default([]),
    rulesText: text("rules_text").default(""),
    imageSmall: text("image_small").default(""),
    imageLarge: text("image_large").default(""),
    localThumbPath: text("local_thumb_path").default(""),
    localHighResPath: text("local_high_res_path").default(""),
    pricing: jsonb("pricing").$type<CardPricing | null>(),
    priceAvgPence: integer("price_avg_pence"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("cards_set_id_idx").on(t.setId),
    index("cards_name_idx").on(t.name),
    index("cards_local_id_idx").on(t.localId),
    index("cards_supertype_idx").on(t.supertype),
    index("cards_price_avg_pence_idx").on(t.priceAvgPence),
  ]
);

export const cardFingerprints = pgTable("card_fingerprints", {
  cardId: text("card_id")
    .primaryKey()
    .references(() => cards.id, { onDelete: "cascade" }),
  fullPhash: text("full_phash").notNull(), // 64-bit hex hash (16 hex chars)
  artPhash: text("art_phash").notNull(), // 64-bit hex hash of illustration box
  colorHistogram: jsonb("color_histogram")
    .$type<number[]>()
    .notNull()
    .default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const customCollections = pgTable(
  "custom_collections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").default(""),
    excludeFromDecks: boolean("exclude_from_decks").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("custom_collections_user_id_idx").on(t.userId)]
);

export const collectionItems = pgTable(
  "collection_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cardId: text("card_id")
      .notNull()
      .references(() => cards.id, { onDelete: "cascade" }),
    customCollectionId: uuid("custom_collection_id").references(
      () => customCollections.id,
      { onDelete: "set null" }
    ),
    variant: text("variant").notNull().default("normal"), // normal | reverse | holo | firstEdition | promo | stamped
    condition: text("condition").notNull().default("NM"), // NM | LP | MP | HP | DMG | Graded
    language: text("language").notNull().default("EN"), // EN | JP | KR | FR | DE | ES | IT | ZH
    isGraded: boolean("is_graded").notNull().default(false),
    isFavorite: boolean("is_favorite").notNull().default(false),
    excludeFromDecks: boolean("exclude_from_decks").notNull().default(false),
    isPackPull: boolean("is_pack_pull").notNull().default(false),
    gradingCompany: text("grading_company"), // ACE | PSA | CGC | BGS | Other
    gradeValue: text("grade_value"), // e.g., 10, 9.5, 9
    certNumber: text("cert_number"), // Optional grading cert # for 1-tap lookup
    slabValuePence: integer("slab_value_pence"), // Optional custom graded slab valuation override in UK pence
    quantity: integer("quantity").notNull().default(1),
    forTradeQty: integer("for_trade_qty").notNull().default(0),
    paidPence: integer("paid_pence"), // Optional purchase price per unit in UK pence
    binderTag: text("binder_tag").default(""),
    notes: text("notes").default(""),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("collection_user_id_idx").on(t.userId),
    index("collection_user_card_idx").on(t.userId, t.cardId),
    index("collection_custom_col_idx").on(t.customCollectionId),
  ]
);

export const wishlistItems = pgTable(
  "wishlist_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cardId: text("card_id")
      .notNull()
      .references(() => cards.id, { onDelete: "cascade" }),
    desiredVariant: text("desired_variant").notNull().default("any"),
    desiredQuantity: integer("desired_quantity").notNull().default(1),
    priority: text("priority").notNull().default("normal"), // high | normal | low
    targetPricePence: integer("target_price_pence"), // Optional target UK buy price alert (pence)
    notes: text("notes").default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("wishlist_user_card_variant_uidx").on(
      t.userId,
      t.cardId,
      t.desiredVariant
    ),
    index("wishlist_user_id_idx").on(t.userId),
  ]
);

export const decks = pgTable(
  "decks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    shareSlug: text("share_slug").unique(),
    name: text("name").notNull(),
    format: text("format").notNull().default("unlimited"), // unlimited | standard | expanded | glc
    status: text("status").notNull().default("active"), // active | saved_for_later
    ownershipMode: text("ownership_mode").notNull().default("owned_only"), // owned_only | near_complete
    sourceType: text("source_type").notNull().default("manual"), // manual | ai_prompt | surprise_me | meta_saved
    strategyPrompt: text("strategy_prompt").default(""),
    playGuide: jsonb("play_guide").$type<DeckPlayGuide | null>(),
    wins: integer("wins").notNull().default(0),
    losses: integer("losses").notNull().default(0),
    matchNotes: text("match_notes").default(""),
    isPublicShare: boolean("is_public_share").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("decks_user_id_idx").on(t.userId)]
);

export const deckCards = pgTable(
  "deck_cards",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    deckId: uuid("deck_id")
      .notNull()
      .references(() => decks.id, { onDelete: "cascade" }),
    cardId: text("card_id")
      .notNull()
      .references(() => cards.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull().default(1),
    isMissingSuggestion: boolean("is_missing_suggestion")
      .notNull()
      .default(false),
    roleLabel: text("role_label").default(""),
  },
  (t) => [
    uniqueIndex("deck_cards_deck_card_uidx").on(t.deckId, t.cardId),
    index("deck_cards_deck_id_idx").on(t.deckId),
  ]
);

export const metaDecks = pgTable("meta_decks", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  archetype: text("archetype").notNull(),
  format: text("format").notNull().default("standard"), // standard | expanded | glc | casual
  tier: text("tier").notNull().default("Tier 1"),
  description: text("description").notNull().default(""),
  playGuide: jsonb("play_guide").$type<DeckPlayGuide | null>(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const metaDeckCards = pgTable(
  "meta_deck_cards",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    metaDeckId: uuid("meta_deck_id")
      .notNull()
      .references(() => metaDecks.id, { onDelete: "cascade" }),
    cardId: text("card_id").references(() => cards.id, {
      onDelete: "set null",
    }),
    cardNameFallback: text("card_name_fallback").notNull(),
    setCodeFallback: text("set_code_fallback").default(""),
    localIdFallback: text("local_id_fallback").default(""),
    quantity: integer("quantity").notNull().default(1),
    roleLabel: text("role_label").default(""),
  },
  (t) => [index("meta_deck_cards_deck_id_idx").on(t.metaDeckId)]
);

export const formatRules = pgTable("format_rules", {
  format: text("format").primaryKey(), // standard | expanded | glc | unlimited
  allowedRegulationMarks: jsonb("allowed_regulation_marks")
    .$type<string[]>()
    .notNull()
    .default([]),
  bannedCardNames: jsonb("banned_card_names")
    .$type<string[]>()
    .notNull()
    .default([]),
  bannedCardIds: jsonb("banned_card_ids")
    .$type<string[]>()
    .notNull()
    .default([]),
  rulesMeta: jsonb("rules_meta")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const syncRuns = pgTable("sync_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  status: text("status").notNull().default("running"), // running | success | partial | failed
  newSetsCount: integer("new_sets_count").notNull().default(0),
  newCardsCount: integer("new_cards_count").notNull().default(0),
  fingerprintsIndexed: integer("fingerprints_indexed").notNull().default(0),
  rulesUpdated: boolean("rules_updated").notNull().default(false),
  metaDecksUpdated: integer("meta_decks_updated").notNull().default(0),
  summary: text("summary").default(""),
  startedAt: timestamp("started_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

export const aiUsageLogs = pgTable(
  "ai_usage_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    actionType: text("action_type").notNull(), // scan | deck_generate | surprise_me | deck_tips | adapt_meta
    model: text("model").notNull(),
    usedPersonalKey: boolean("used_personal_key").notNull().default(false),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("ai_usage_user_created_idx").on(t.userId, t.createdAt),
    index("ai_usage_created_idx").on(t.createdAt),
  ]
);

export const scanCache = pgTable("scan_cache", {
  imageHash: text("image_hash").primaryKey(),
  extractedJson: jsonb("extracted_json").$type<Record<string, unknown>>().notNull(),
  source: text("source").notNull(), // local | ai
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const serverSettings = pgTable("server_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const collectionValueSnapshots = pgTable(
  "collection_value_snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    snapshotDate: text("snapshot_date").notNull(), // YYYY-MM-DD
    totalAvgPence: integer("total_avg_pence").notNull().default(0),
    totalPaidPence: integer("total_paid_pence").notNull().default(0),
    totalCards: integer("total_cards").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("col_val_snap_user_date_uidx").on(t.userId, t.snapshotDate),
    index("col_val_snap_user_idx").on(t.userId),
  ]
);

export const sealedItems = pgTable(
  "sealed_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    productType: text("product_type").notNull().default("etb"), // booster_box | etb | bundle | tin | collection_box | blister | pack | other
    setId: text("set_id").references(() => cardSets.id, {
      onDelete: "set null",
    }),
    quantity: integer("quantity").notNull().default(1),
    paidPence: integer("paid_pence"),
    estValuePence: integer("est_value_pence"),
    notes: text("notes").default(""),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("sealed_items_user_id_idx").on(t.userId)]
);

export const cardPriceHistory = pgTable(
  "card_price_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    cardId: text("card_id")
      .notNull()
      .references(() => cards.id, { onDelete: "cascade" }),
    snapshotDate: text("snapshot_date").notNull(), // YYYY-MM-DD
    avgPence: integer("avg_pence").notNull(),
    lowPence: integer("low_pence"),
    highPence: integer("high_pence"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("card_price_hist_card_date_uidx").on(t.cardId, t.snapshotDate),
    index("card_price_hist_card_idx").on(t.cardId),
  ]
);

export const soldLedgerItems = pgTable(
  "sold_ledger_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cardId: text("card_id").references(() => cards.id, {
      onDelete: "set null",
    }),
    cardName: text("card_name").notNull(),
    setName: text("set_name").notNull(),
    localId: text("local_id").notNull(),
    thumbUrl: text("thumb_url").default(""),
    variant: text("variant").notNull().default("normal"),
    condition: text("condition").notNull().default("NM"),
    language: text("language").notNull().default("EN"),
    isGraded: boolean("is_graded").notNull().default(false),
    gradingCompany: text("grading_company"),
    gradeValue: text("grade_value"),
    disposition: text("disposition").notNull().default("sold"), // sold | traded
    quantity: integer("quantity").notNull().default(1),
    paidPence: integer("paid_pence"), // Total cost basis for the disposed quantity (pence)
    proceedsPence: integer("proceeds_pence").notNull().default(0), // Total sale/trade value received (pence)
    feesPence: integer("fees_pence").notNull().default(0), // Optional fees/postage (pence)
    notes: text("notes").default(""),
    disposedAt: timestamp("disposed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("sold_ledger_user_idx").on(t.userId),
    index("sold_ledger_user_date_idx").on(t.userId, t.disposedAt),
  ]
);
