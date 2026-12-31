// db.js — PostgreSQL persistence layer for Neon.
// The exported run/get/all interface is intentionally kept compatible with
// the existing route handlers. SQL written in the app remains parameterized
// with SQLite-style ? placeholders; this adapter translates the small set of
// SQLite-specific expressions used by the app into PostgreSQL equivalents.

import pg from 'pg';

const { Pool } = pg;

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is required. Add your Neon PostgreSQL connection string to the service environment.');
}

let databaseUrl;
try {
  databaseUrl = new URL(connectionString);
} catch {
  throw new Error('DATABASE_URL is not a valid PostgreSQL connection URL.');
}

const sslMode = databaseUrl.searchParams.get('sslmode');
if (!sslMode || !['require', 'verify-ca', 'verify-full'].includes(sslMode)) {
  throw new Error('DATABASE_URL must enable TLS with sslmode=require (or a stricter SSL mode).');
}

const pool = new Pool({
  connectionString,
  max: Number(process.env.DB_POOL_MAX || 10),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
  application_name: 'i-love-meow',
});

pool.on('error', (err) => {
  console.error('[database] Unexpected idle PostgreSQL client error:', err.message);
});

const timestampText = "to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')";
const sevenDaysAgoText = "to_char((CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - INTERVAL '7 days', 'YYYY-MM-DD HH24:MI:SS')";

// Translate only SQL constructs actually used by this application.
// Values remain bound parameters; user input is never interpolated here.
export function toPostgres(sql) {
  let query = String(sql).trim().replace(/;$/, '');
  const ignoreConflict = /^INSERT\s+OR\s+IGNORE\s+INTO\b/i.test(query);

  query = query.replace(/^INSERT\s+OR\s+IGNORE\s+INTO\b/i, 'INSERT INTO');
  query = query.replace(/datetime\s*\(\s*'now'\s*,\s*'-7 days'\s*\)/gi, sevenDaysAgoText);
  query = query.replace(/datetime\s*\(\s*'now'\s*\)/gi, timestampText);
  query = query.replace(/date\s*\(\s*'now'\s*\)/gi, 'CURRENT_DATE');
  query = query.replace(/date\s*\(\s*([a-z_][a-z0-9_.]*)\s*\)/gi, 'CAST($1 AS DATE)');

  // SQLite permits MAX(a, b) as a scalar function. PostgreSQL uses GREATEST.
  // Aggregate MAX(value) calls have one argument and are left untouched.
  query = query.replace(/\bMAX\s*\(\s*([^(),]+?)\s*,\s*([^()]+?)\s*\)/gi, 'GREATEST($1, $2)');

  let parameterIndex = 0;
  query = query.replace(/\?/g, () => '$' + (++parameterIndex));

  if (ignoreConflict) query += ' ON CONFLICT DO NOTHING';
  return query;
}

const SCHEMA_SQL = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    bio TEXT DEFAULT '',
    avatar_emoji TEXT DEFAULT '🐱',
    avatar_url TEXT DEFAULT '',
    cover_url TEXT DEFAULT '',
    fish_coins INTEGER DEFAULT 20,
    meowment_points INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (${timestampText})
  )`,
  `CREATE TABLE IF NOT EXISTS cats (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    breed TEXT DEFAULT '',
    gender TEXT DEFAULT '',
    birthday TEXT DEFAULT '',
    color TEXT DEFAULT '',
    favorite_food TEXT DEFAULT '',
    favorite_toy TEXT DEFAULT '',
    mood TEXT DEFAULT 'Content',
    bio TEXT DEFAULT '',
    avatar_emoji TEXT DEFAULT '🐾',
    created_at TEXT DEFAULT (${timestampText})
  )`,
  `CREATE TABLE IF NOT EXISTS meows (
    id TEXT PRIMARY KEY,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    cat_id TEXT REFERENCES cats(id) ON DELETE SET NULL,
    caption TEXT DEFAULT '',
    image_url TEXT DEFAULT '',
    created_at TEXT DEFAULT (${timestampText})
  )`,
  'CREATE INDEX IF NOT EXISTS idx_meows_author_created ON meows(author_id, created_at DESC, id DESC)',
  `CREATE TABLE IF NOT EXISTS purrs (
    meow_id TEXT NOT NULL REFERENCES meows(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT DEFAULT (${timestampText}),
    PRIMARY KEY (meow_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS reactions (
    meow_id TEXT NOT NULL REFERENCES meows(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    created_at TEXT DEFAULT (${timestampText}),
    PRIMARY KEY (meow_id, user_id)
  )`,
  'CREATE INDEX IF NOT EXISTS idx_reactions_meow ON reactions(meow_id)',
  `CREATE TABLE IF NOT EXISTS meowments (
    id TEXT PRIMARY KEY,
    meow_id TEXT NOT NULL REFERENCES meows(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    parent_id TEXT REFERENCES meowments(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    gif_url TEXT DEFAULT '',
    pinned INTEGER DEFAULT 0,
    edited_at TEXT DEFAULT NULL,
    deleted INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (${timestampText})
  )`,
  `CREATE TABLE IF NOT EXISTS follows (
    follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    followee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT DEFAULT (${timestampText}),
    PRIMARY KEY (follower_id, followee_id)
  )`,
  'CREATE INDEX IF NOT EXISTS idx_follows_followee ON follows(followee_id, created_at DESC)',
  `CREATE TABLE IF NOT EXISTS search_logs (
    id TEXT PRIMARY KEY,
    query TEXT NOT NULL,
    created_at TEXT DEFAULT (${timestampText})
  )`,
  'CREATE INDEX IF NOT EXISTS idx_search_logs_query ON search_logs(query)',
  'CREATE INDEX IF NOT EXISTS idx_search_logs_created ON search_logs(created_at)',
  `CREATE TABLE IF NOT EXISTS game_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    started_at TEXT DEFAULT (${timestampText}),
    used INTEGER DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS game_scores (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    score INTEGER NOT NULL,
    max_combo INTEGER DEFAULT 0,
    duration_ms INTEGER NOT NULL,
    coins_earned INTEGER DEFAULT 0,
    xp_earned INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (${timestampText})
  )`,
  'CREATE INDEX IF NOT EXISTS idx_game_scores_lookup ON game_scores(game, created_at)',
  'CREATE INDEX IF NOT EXISTS idx_game_scores_user ON game_scores(user_id, game)',
  `CREATE TABLE IF NOT EXISTS user_achievements (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    achievement_key TEXT NOT NULL,
    unlocked_at TEXT DEFAULT (${timestampText}),
    PRIMARY KEY (user_id, achievement_key)
  )`,
  `CREATE TABLE IF NOT EXISTS daily_challenge_completions (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    challenge_date TEXT NOT NULL,
    game TEXT NOT NULL,
    completed_at TEXT DEFAULT (${timestampText}),
    PRIMARY KEY (user_id, challenge_date)
  )`,
  `CREATE TABLE IF NOT EXISTS virtual_cat_bonds (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    current_bond INTEGER NOT NULL DEFAULT 0,
    best_bond INTEGER NOT NULL DEFAULT 0,
    paw_saves INTEGER NOT NULL DEFAULT 3,
    last_visit_date TEXT DEFAULT NULL,
    pending_recovery INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT DEFAULT (${timestampText})
  )`,
  `CREATE TABLE IF NOT EXISTS virtual_pets (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    species_key TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT 'Mochi',
    accessory TEXT NOT NULL DEFAULT 'none',
    hunger INTEGER NOT NULL DEFAULT 80,
    happiness INTEGER NOT NULL DEFAULT 80,
    energy INTEGER NOT NULL DEFAULT 80,
    xp INTEGER NOT NULL DEFAULT 0,
    level INTEGER NOT NULL DEFAULT 1,
    mood TEXT NOT NULL DEFAULT 'CURIOUS',
    is_active INTEGER NOT NULL DEFAULT 0,
    purchased_at TEXT DEFAULT (${timestampText}),
    updated_at TEXT DEFAULT (${timestampText}),
    PRIMARY KEY (user_id, species_key)
  )`,
  'CREATE INDEX IF NOT EXISTS idx_virtual_pets_user_active ON virtual_pets(user_id, is_active)',
  `CREATE TABLE IF NOT EXISTS virtual_cat_daily_quests (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    quest_date TEXT NOT NULL,
    quest_key TEXT NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    target INTEGER NOT NULL DEFAULT 1,
    completed_at TEXT DEFAULT NULL,
    claimed_at TEXT DEFAULT NULL,
    reward_coins INTEGER NOT NULL DEFAULT 5,
    PRIMARY KEY (user_id, quest_date, quest_key)
  )`,
  'CREATE INDEX IF NOT EXISTS idx_vc_quests_user_date ON virtual_cat_daily_quests(user_id, quest_date)',
  `CREATE TABLE IF NOT EXISTS virtual_cat_streaks (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    current_streak INTEGER NOT NULL DEFAULT 0,
    best_streak INTEGER NOT NULL DEFAULT 0,
    last_interaction_date TEXT DEFAULT NULL,
    total_interactions INTEGER NOT NULL DEFAULT 0,
    bonding_level INTEGER NOT NULL DEFAULT 1,
    bonding_xp INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT DEFAULT (${timestampText})
  )`,
  `CREATE TABLE IF NOT EXISTS virtual_cat_streak_days (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    interaction_date TEXT NOT NULL,
    interactions_count INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (user_id, interaction_date)
  )`,
  'CREATE INDEX IF NOT EXISTS idx_vc_streak_days_user_date ON virtual_cat_streak_days(user_id, interaction_date DESC)',
  `CREATE TABLE IF NOT EXISTS virtual_cat_streak_milestones (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    milestone_days INTEGER NOT NULL,
    reward_coins INTEGER NOT NULL,
    claimed_at TEXT DEFAULT (${timestampText}),
    PRIMARY KEY (user_id, milestone_days)
  )`,
  `CREATE TABLE IF NOT EXISTS fish_coin_ledger (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    delta INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    reason TEXT NOT NULL,
    ref_key TEXT DEFAULT NULL,
    created_at TEXT DEFAULT (${timestampText}),
    UNIQUE (user_id, reason, ref_key)
  )`,
  'CREATE INDEX IF NOT EXISTS idx_fish_coin_ledger_user ON fish_coin_ledger(user_id, created_at DESC)',
  `CREATE TABLE IF NOT EXISTS pawfind_listings (
    id TEXT PRIMARY KEY,
    submitted_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    submitter_type TEXT NOT NULL DEFAULT 'foster_home',
    cat_name TEXT NOT NULL,
    age TEXT NOT NULL,
    gender TEXT NOT NULL DEFAULT 'unknown',
    breed TEXT DEFAULT '',
    locality TEXT NOT NULL,
    foster_name TEXT NOT NULL,
    description TEXT NOT NULL,
    health_info TEXT DEFAULT '',
    temperament TEXT DEFAULT '',
    adoption_requirements TEXT DEFAULT '',
    image_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
    contact_name TEXT NOT NULL,
    contact_email TEXT NOT NULL,
    contact_phone TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'available',
    reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TEXT DEFAULT NULL,
    created_at TEXT DEFAULT (${timestampText}),
    updated_at TEXT DEFAULT (${timestampText})
  )`,
  "ALTER TABLE pawfind_listings ADD COLUMN IF NOT EXISTS temperament TEXT DEFAULT ''",
  "ALTER TABLE pawfind_listings ADD COLUMN IF NOT EXISTS adoption_requirements TEXT DEFAULT ''",
  'CREATE INDEX IF NOT EXISTS idx_pawfind_status_created ON pawfind_listings(status, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_pawfind_locality_status ON pawfind_listings(locality, status)',
  `CREATE TABLE IF NOT EXISTS pawfind_enquiries (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL REFERENCES pawfind_listings(id) ON DELETE CASCADE,
    adopter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    applicant_name TEXT DEFAULT '',
    contact_details TEXT DEFAULT '',
    message TEXT NOT NULL,
    phone TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT DEFAULT (${timestampText}),
    updated_at TEXT DEFAULT (${timestampText}),
    UNIQUE(listing_id, adopter_id)
  )`,
  "ALTER TABLE pawfind_enquiries ADD COLUMN IF NOT EXISTS applicant_name TEXT DEFAULT ''",
  "ALTER TABLE pawfind_enquiries ADD COLUMN IF NOT EXISTS contact_details TEXT DEFAULT ''",
  'CREATE INDEX IF NOT EXISTS idx_pawfind_enquiries_listing ON pawfind_enquiries(listing_id, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_pawfind_enquiries_adopter ON pawfind_enquiries(adopter_id, created_at DESC)',
];

export { SCHEMA_SQL };

async function initSchema() {
  await pool.query('SELECT 1');
  for (const statement of SCHEMA_SQL) {
    await pool.query(statement);
  }
}

export const ready = initSchema();

export async function run(sql, params = []) {
  await ready;
  const result = await pool.query(toPostgres(sql), params);
  return {
    lastInsertRowid: null,
    changes: result.rowCount ?? 0,
  };
}

export async function get(sql, params = []) {
  await ready;
  const result = await pool.query(toPostgres(sql), params);
  return result.rows[0];
}

export async function all(sql, params = []) {
  await ready;
  const result = await pool.query(toPostgres(sql), params);
  return result.rows;
}

export async function withTransaction(fn) {
  await ready;
  const client = await pool.connect();
  const tx = {
    async run(sql, params = []) {
      const result = await client.query(toPostgres(sql), params);
      return {
        lastInsertRowid: null,
        changes: result.rowCount ?? 0,
      };
    },
    async get(sql, params = []) {
      const result = await client.query(toPostgres(sql), params);
      return result.rows[0];
    },
    async all(sql, params = []) {
      const result = await client.query(toPostgres(sql), params);
      return result.rows;
    },
  };
  try {
    await client.query('BEGIN');
    const value = await fn(tx);
    await client.query('COMMIT');
    return value;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch {}
    throw err;
  } finally {
    client.release();
  }
}

export async function close() {
  await pool.end();
}

export default pool;
