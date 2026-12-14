import {
  pgTable,
  serial,
  text,
  integer,
  real,
  boolean,
  timestamp,
  vector,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull(),
    email: text('email').notNull(),
    displayName: text('display_name').default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('users_uid_idx').on(table.uid)]
);

export const products = pgTable(
  'products',
  {
    id: serial('id').primaryKey(),
    canonicalKey: text('canonical_key').notNull(),
    title: text('title').notNull(),
    brand: text('brand').default('').notNull(),
    category: text('category').default('Shopping').notNull(),
    imageUrl: text('image_url').default(''),
    textEmbedding: vector('text_embedding', { dimensions: 384 }),
    imageEmbedding: vector('image_embedding', { dimensions: 512 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('products_canonical_key_idx').on(table.canonicalKey),
    index('products_category_idx').on(table.category),
  ]
);

export const retailerPrices = pgTable(
  'retailer_prices',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    storeId: text('store_id').notNull(),
    storeName: text('store_name').notNull(),
    matchedTitle: text('matched_title').notNull(),
    priceInr: integer('price_inr').notNull(),
    productUrl: text('product_url').notNull(),
    matchScore: real('match_score').default(0).notNull(),
    mlMatchConfidence: real('ml_match_confidence').default(0).notNull(),
    shapExplanationJson: text('shap_explanation_json').default(''),
    lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('retailer_prices_product_idx').on(table.productId),
    uniqueIndex('retailer_prices_product_store_url_idx').on(
      table.productId,
      table.storeId,
      table.productUrl
    ),
  ]
);

export const priceHistory = pgTable(
  'price_history',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    storeName: text('store_name').notNull(),
    priceInr: integer('price_inr').notNull(),
    source: text('source').default('live_lookup').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('price_history_product_recorded_idx').on(table.productId, table.recordedAt)]
);

export const watchlists = pgTable(
  'watchlists',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    productId: integer('product_id').references(() => products.id, { onDelete: 'set null' }),
    canonicalKey: text('canonical_key').notNull(),
    title: text('title').notNull(),
    brand: text('brand').default('').notNull(),
    targetPriceInr: integer('target_price_inr').notNull(),
    currentPriceInr: integer('current_price_inr').notNull(),
    lowestPriceInr: integer('lowest_price_inr').notNull(),
    lowestStore: text('lowest_store').default('').notNull(),
    productUrl: text('product_url').default('').notNull(),
    notifyEmail: text('notify_email').default('').notNull(),
    emailEnabled: boolean('email_enabled').default(true).notNull(),
    browserNotifyEnabled: boolean('browser_notify_enabled').default(true).notNull(),
    alertTriggered: boolean('alert_triggered').default(false).notNull(),
    lastAlertSentAt: timestamp('last_alert_sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('watchlists_user_idx').on(table.userId),
    uniqueIndex('watchlists_user_product_key_idx').on(table.userId, table.canonicalKey),
  ]
);

export const alertNotifications = pgTable(
  'alert_notifications',
  {
    id: serial('id').primaryKey(),
    watchlistId: integer('watchlist_id')
      .notNull()
      .references(() => watchlists.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull(),
    triggeredPriceInr: integer('triggered_price_inr').notNull(),
    targetPriceInr: integer('target_price_inr').notNull(),
    storeName: text('store_name').notNull(),
    status: text('status').default('recorded').notNull(),
    message: text('message').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('alert_notifications_user_idx').on(table.userId, table.createdAt)]
);

export const mlEvaluationRuns = pgTable('ml_evaluation_runs', {
  id: serial('id').primaryKey(),
  modelSuite: text('model_suite').notNull(),
  runtimeSource: text('runtime_source').notNull(),
  datasetSamples: integer('dataset_samples').notNull(),
  rfAccuracy: real('rf_accuracy').notNull(),
  rfPrecision: real('rf_precision').notNull(),
  rfRecall: real('rf_recall').notNull(),
  rfF1: real('rf_f1').notNull(),
  confusionMatrixJson: text('confusion_matrix_json').notNull(),
  xgbMae: real('xgb_mae').notNull(),
  xgbRmse: real('xgb_rmse').notNull(),
  xgbR2: real('xgb_r2').notNull(),
  featureImportanceJson: text('feature_importance_json').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
