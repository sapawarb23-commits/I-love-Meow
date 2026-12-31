// test/virtualCat.test.mjs — isolated in-memory tests for Virtual Cat
// Pet Shop purchases, Fish Coin atomicity, Daily Quests, Permanent Achievements,
// Daily Bonding Streaks, legacy migration, and PostgreSQL schema migration checks.
// Uses zero production data and never connects to Neon PostgreSQL.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  PET_CATALOG,
  DAILY_QUESTS,
  VC_ACHIEVEMENTS,
  STREAK_MILESTONES,
  computeNextStreak,
  effectiveCurrentStreak,
  createVirtualCatService,
} from '../virtualCat.js';

function createIsolatedDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      fish_coins INTEGER DEFAULT 20,
      meowment_points INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE user_achievements (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      achievement_key TEXT NOT NULL,
      unlocked_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, achievement_key)
    );
    CREATE TABLE virtual_pets (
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
      purchased_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, species_key)
    );
    CREATE TABLE virtual_cat_daily_quests (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      quest_date TEXT NOT NULL,
      quest_key TEXT NOT NULL,
      progress INTEGER NOT NULL DEFAULT 0,
      target INTEGER NOT NULL DEFAULT 1,
      completed_at TEXT DEFAULT NULL,
      claimed_at TEXT DEFAULT NULL,
      reward_coins INTEGER NOT NULL DEFAULT 5,
      PRIMARY KEY (user_id, quest_date, quest_key)
    );
    CREATE TABLE virtual_cat_streaks (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      current_streak INTEGER NOT NULL DEFAULT 0,
      best_streak INTEGER NOT NULL DEFAULT 0,
      last_interaction_date TEXT DEFAULT NULL,
      total_interactions INTEGER NOT NULL DEFAULT 0,
      bonding_level INTEGER NOT NULL DEFAULT 1,
      bonding_xp INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE virtual_cat_streak_days (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      interaction_date TEXT NOT NULL,
      interactions_count INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (user_id, interaction_date)
    );
    CREATE TABLE virtual_cat_streak_milestones (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      milestone_days INTEGER NOT NULL,
      reward_coins INTEGER NOT NULL,
      claimed_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, milestone_days)
    );
    CREATE TABLE fish_coin_ledger (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      delta INTEGER NOT NULL,
      balance_after INTEGER NOT NULL,
      reason TEXT NOT NULL,
      ref_key TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE (user_id, reason, ref_key)
    );
  `);

  const adapter = {
    async run(sql, params = []) {
      const info = sqlite.prepare(sql).run(...params);
      return { lastInsertRowid: info.lastInsertRowid, changes: Number(info.changes) };
    },
    async get(sql, params = []) {
      return sqlite.prepare(sql).get(...params);
    },
    async all(sql, params = []) {
      return sqlite.prepare(sql).all(...params);
    },
    async withTransaction(fn) {
      sqlite.exec('BEGIN');
      try {
        const res = await fn(adapter);
        sqlite.exec('COMMIT');
        return res;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
    seedUser(id, fishCoins = 20) {
      sqlite
        .prepare(`INSERT INTO users (id, username, email, password_hash, password_salt, fish_coins) VALUES (?, ?, ?, 'h', 's', ?)`)
        .run(id, `user_${id}`, `${id}@example.test`, fishCoins);
    },
    raw: sqlite,
  };

  return adapter;
}

test('Pet Shop: starter Black Mochi is free, balances cannot go negative, duplicate purchases blocked, per-cat state preserved', async () => {
  const db = createIsolatedDb();
  db.seedUser('u1', 1200);
  const svc = createVirtualCatService(db);

  // Initial state auto-provisions free Black Mochi without spending coins.
  const initial = await svc.getState('u1', { now: new Date('2026-12-01T10:00:00Z') });
  assert.equal(initial.fish_coins, 1200);
  assert.equal(initial.pets.length, 1);
  assert.equal(initial.active_species, 'black');
  assert.equal(PET_CATALOG.length, 6);

  // Rename and dress Black Mochi + feed her
  await svc.updatePetProfile('u1', 'black', { name: 'Shadow', accessory: 'bow' });
  await svc.recordInteraction('u1', { action: 'feed' }, { now: new Date('2026-12-01T10:05:00Z') });

  // Attempt to buy Cream Persian (3,000) with insufficient balance -> rejected, balance unchanged
  await assert.rejects(
    () => svc.purchasePet('u1', 'cream_persian', { now: new Date('2026-12-01T10:06:00Z') }),
    (err) => err.code === 'INSUFFICIENT_FISH_COINS'
  );
  const afterFailedBuy = await svc.getState('u1', { now: new Date('2026-12-01T10:06:00Z') });
  // 1200 + 15 (First Purr achievement from feed interaction) = 1215
  assert.equal(afterFailedBuy.fish_coins, 1215);

  // Buy Orange Tabby (1,000) -> succeeds, deducts 1,000 atomically, switches active cat
  const buy = await svc.purchasePet('u1', 'orange_tabby', { now: new Date('2026-12-01T10:07:00Z') });
  assert.equal(buy.state.fish_coins, 215);
  assert.equal(buy.state.active_species, 'orange_tabby');
  assert.equal(buy.state.pets.length, 2);

  // Duplicate purchase of Orange Tabby -> rejected with ALREADY_OWNED, balance untouched
  await assert.rejects(
    () => svc.purchasePet('u1', 'orange_tabby', { now: new Date('2026-12-01T10:08:00Z') }),
    (err) => err.code === 'ALREADY_OWNED'
  );
  const afterDup = await svc.getState('u1', { now: new Date('2026-12-01T10:08:00Z') });
  assert.equal(afterDup.fish_coins, 215);

  // Verify Black Mochi kept her own custom name, bow, and stats separately from Orange Tabby
  const switched = await svc.setActivePet('u1', 'black', { now: new Date('2026-12-01T10:09:00Z') });
  const blackPet = switched.pets.find((p) => p.species_key === 'black');
  const orangePet = switched.pets.find((p) => p.species_key === 'orange_tabby');
  assert.equal(blackPet.name, 'Shadow');
  assert.equal(blackPet.accessory, 'bow');
  assert.equal(blackPet.hunger, 100);
  assert.equal(orangePet.name, 'Marmalade');
  assert.equal(orangePet.accessory, 'none');
  assert.equal(orangePet.hunger, 80);
});

test('Legacy localStorage migration preserves existing Mochi and White Mochi without touching Fish Coins', async () => {
  const db = createIsolatedDb();
  db.seedUser('u2', 450);
  const svc = createVirtualCatService(db);

  const migrated = await svc.migrateLegacyState(
    'u2',
    { name: 'Snowball', cat: 'white', accessory: 'cap', hunger: 92, happiness: 95, energy: 70, level: 4 },
    { now: new Date('2026-12-01T10:00:00Z') }
  );
  assert.equal(migrated.fish_coins, 450);
  assert.equal(migrated.active_species, 'white');
  const whitePet = migrated.pets.find((p) => p.species_key === 'white');
  assert.equal(whitePet.name, 'Snowball');
  assert.equal(whitePet.accessory, 'cap');
  assert.equal(whitePet.level, 4);
});

test('Daily Quests: max 25 Fish Coins/day, duplicate claims blocked, resets on new UTC calendar date', async () => {
  const db = createIsolatedDb();
  db.seedUser('u3', 100);
  const svc = createVirtualCatService(db);
  const day1 = new Date('2026-12-01T12:00:00Z');
  const day2 = new Date('2026-12-02T00:05:00Z');

  // Cannot claim an incomplete quest
  await assert.rejects(
    () => svc.claimDailyQuest('u3', 'feed', { now: day1 }),
    (err) => err.code === 'QUEST_NOT_COMPLETED'
  );

  // Feed + Play + Pet completes all 5 daily quests (feed, play, pet, interact [3/3], bond)
  await svc.recordInteraction('u3', { action: 'feed' }, { now: day1 }); // also unlocks First Purr (+15)
  await svc.recordInteraction('u3', { action: 'play' }, { now: day1 });
  const afterActions = await svc.recordInteraction('u3', { action: 'pet' }, { now: day1 });
  assert.equal(afterActions.state.quests.items.every((q) => q.completed && q.claimable), true);

  // Claim all 5 quests -> exactly +25 Fish Coins (100 + 15 First Purr + 25 = 140)
  for (const q of DAILY_QUESTS) {
    await svc.claimDailyQuest('u3', q.key, { now: day1 });
  }
  const endDay1 = await svc.getState('u3', { now: day1 });
  assert.equal(endDay1.fish_coins, 140);
  assert.equal(endDay1.quests.claimed_today, 25);

  // Repeated feed/claim on same day cannot farm extra coins
  await svc.recordInteraction('u3', { action: 'feed' }, { now: day1 });
  await assert.rejects(
    () => svc.claimDailyQuest('u3', 'feed', { now: day1 }),
    (err) => err.code === 'QUEST_ALREADY_CLAIMED'
  );
  assert.equal((await svc.getState('u3', { now: day1 })).fish_coins, 140);

  // Next UTC calendar day resets quests cleanly
  const startDay2 = await svc.getState('u3', { now: day2 });
  assert.equal(startDay2.quests.date, '2026-12-02');
  assert.equal(startDay2.quests.claimed_today, 0);
  assert.equal(startDay2.quests.items.every((q) => !q.completed && !q.claimed), true);
});

test('Daily Bonding Streak: same-day dedup, consecutive increments, missed-day reset, and 7-day milestone + achievements awarded once', async () => {
  const db = createIsolatedDb();
  db.seedUser('u4', 3000);
  const svc = createVirtualCatService(db);

  // Pure streak boundary checks
  assert.deepEqual(
    computeNextStreak({ current_streak: 3, best_streak: 3, last_interaction_date: '2026-12-03' }, '2026-12-03'),
    { current_streak: 3, best_streak: 3, last_interaction_date: '2026-12-03', incremented: false }
  );
  assert.deepEqual(
    computeNextStreak({ current_streak: 3, best_streak: 3, last_interaction_date: '2026-12-03' }, '2026-12-04'),
    { current_streak: 4, best_streak: 4, last_interaction_date: '2026-12-04', incremented: true }
  );
  assert.deepEqual(
    computeNextStreak({ current_streak: 5, best_streak: 5, last_interaction_date: '2026-12-03' }, '2026-12-06'),
    { current_streak: 1, best_streak: 5, last_interaction_date: '2026-12-06', incremented: true }
  );
  assert.equal(effectiveCurrentStreak({ current_streak: 5, last_interaction_date: '2026-12-03' }, '2026-12-06'), 0);

  // Simulate 7 consecutive calendar days with multiple interactions per day
  for (let d = 1; d <= 7; d++) {
    const dt = new Date(`2026-12-0${d}T10:00:00Z`);
    const r1 = await svc.recordInteraction('u4', { action: 'pet' }, { now: dt });
    const r2 = await svc.recordInteraction('u4', { action: 'feed' }, { now: dt });
    assert.equal(r1.streak_incremented, true);
    assert.equal(r2.streak_incremented, false);
    assert.equal(r2.state.streak.current_streak, d);
  }

  // On day 7: Dedicated Human (+60) and First Purr (+15) are unlocked automatically, and 7-day milestone is claimable
  const day7 = await svc.getState('u4', { now: new Date('2026-12-07T18:00:00Z') });
  assert.equal(day7.streak.current_streak, 7);
  assert.equal(day7.streak.best_streak, 7);
  assert.equal(day7.achievements.find((a) => a.key === 'vc_first_purr').unlocked, true);
  assert.equal(day7.achievements.find((a) => a.key === 'vc_dedicated_human').unlocked, true);
  assert.equal(day7.streak.milestones.find((m) => m.days === 7).claimable, true);
  assert.equal(day7.streak.milestones.find((m) => m.days === 14).claimable, false);

  // Claim 7-day milestone (+50 Fish Coins) once; second attempt rejected
  const coinsBefore = day7.fish_coins;
  const ms = await svc.claimStreakMilestone('u4', 7, { now: new Date('2026-12-07T18:05:00Z') });
  assert.equal(ms.reward_coins, 50);
  assert.equal(ms.state.fish_coins, coinsBefore + 50);
  await assert.rejects(
    () => svc.claimStreakMilestone('u4', 7, { now: new Date('2026-12-07T18:06:00Z') }),
    (err) => err.code === 'MILESTONE_ALREADY_CLAIMED'
  );

  // Cat Collector achievement unlocks once when owning 3 cats (+100 Fish Coins)
  await svc.purchasePet('u4', 'orange_tabby', { now: new Date('2026-12-07T18:10:00Z') });
  const thirdBuy = await svc.purchasePet('u4', 'tuxedo', { now: new Date('2026-12-07T18:11:00Z') });
  assert.equal(thirdBuy.newly_unlocked.some((a) => a.key === 'vc_cat_collector'), true);
  assert.equal(thirdBuy.state.fish_coins, coinsBefore + 50 - 1000 - 1500 + 100);

  // Skip 2 days -> effective streak breaks to 0; interacting starts fresh at 1 while preserving best_streak = 7
  const afterMiss = await svc.getState('u4', { now: new Date('2026-12-10T10:00:00Z') });
  assert.equal(afterMiss.streak.current_streak, 0);
  assert.equal(afterMiss.streak.best_streak, 7);
  const restart = await svc.recordInteraction('u4', { action: 'pet' }, { now: new Date('2026-12-10T10:05:00Z') });
  assert.equal(restart.state.streak.current_streak, 1);
  assert.equal(restart.state.streak.best_streak, 7);
});

test('Database migration check: db.js additive schema contains all Virtual Cat tables and zero destructive SQL', () => {
  const dbSource = fs.readFileSync(new URL('../db.js', import.meta.url), 'utf8');
  const requiredTables = [
    'virtual_pets',
    'virtual_cat_daily_quests',
    'virtual_cat_streaks',
    'virtual_cat_streak_days',
    'virtual_cat_streak_milestones',
    'fish_coin_ledger',
    'virtual_cat_bonds',
    'user_achievements',
  ];
  for (const tbl of requiredTables) {
    assert.match(dbSource, new RegExp(`CREATE TABLE IF NOT EXISTS ${tbl}\\b`), `Missing CREATE TABLE IF NOT EXISTS ${tbl}`);
  }
  assert.doesNotMatch(dbSource, /\bDROP\s+TABLE\b/i, 'db.js must never contain DROP TABLE');
  assert.doesNotMatch(dbSource, /\bTRUNCATE\b/i, 'db.js must never contain TRUNCATE');
  assert.equal(VC_ACHIEVEMENTS.length, 6);
  assert.equal(STREAK_MILESTONES.map((m) => m.days).join(','), '7,14,30');
});

test('Achievements: Best Friends (Bond Lv 5), Meow Master (Cat Lv 10), and Generous Human (30 quests) unlock and pay exactly once', async () => {
  const db = createIsolatedDb();
  db.seedUser('u5', 0);
  const svc = createVirtualCatService(db);

  // Reach 30 claimed daily quests across 6 days (5 quests/day = 30 quests = 150 quest coins)
  // Plus enough pet interactions to push Black Mochi to Level 10 (450 XP) and Bonding Level 5 (400 XP)
  let dayIdx = 1;
  for (let d = 0; d < 6; d++) {
    const dt = new Date(`2026-12-0${dayIdx + d}T10:00:00Z`);
    // 8 interactions/day: feed, play, pet + 5 feeds/pets -> ~80 pet XP/day (480 XP after 6 days => Lv 10!)
    // Bonding XP/day: 35 + 7*8 = 91 XP/day (546 XP after 6 days => Bonding Lv 6!)
    await svc.recordInteraction('u5', { action: 'feed' }, { now: dt });
    await svc.recordInteraction('u5', { action: 'play' }, { now: dt });
    await svc.recordInteraction('u5', { action: 'pet' }, { now: dt });
    for (let i = 0; i < 5; i++) {
      await svc.recordInteraction('u5', { action: 'pet' }, { now: dt });
    }
    for (const q of DAILY_QUESTS) {
      await svc.claimDailyQuest('u5', q.key, { now: dt });
    }
  }

  const finalState = await svc.getState('u5', { now: new Date('2026-12-06T18:00:00Z') });
  assert.equal(finalState.pets[0].level >= 10, true);
  assert.equal(finalState.streak.bonding_level >= 5, true);
  assert.equal(finalState.achievements.find((a) => a.key === 'vc_first_purr').unlocked, true);
  assert.equal(finalState.achievements.find((a) => a.key === 'vc_best_friends').unlocked, true);
  assert.equal(finalState.achievements.find((a) => a.key === 'vc_meow_master').unlocked, true);
  assert.equal(finalState.achievements.find((a) => a.key === 'vc_generous_human').unlocked, true);

  // Exact Fish Coin total:
  // 30 quests * 5 = 150
  // First Purr (15) + Best Friends (40) + Meow Master (120) + Generous Human (140) = 315
  // Total = 465 Fish Coins — zero double-awards!
  assert.equal(finalState.fish_coins, 465);

  // Extra interaction must NOT re-award any already unlocked achievement
  await svc.recordInteraction('u5', { action: 'pet' }, { now: new Date('2026-12-06T19:00:00Z') });
  const afterExtra = await svc.getState('u5', { now: new Date('2026-12-06T19:05:00Z') });
  assert.equal(afterExtra.fish_coins, 465);
});

test('Cross-device persistence: website and Android clients share identical pets, coins, quests, achievements, and streak', async () => {
  const db = createIsolatedDb();
  db.seedUser('u_cross', 1500);
  const webService = createVirtualCatService(db);
  const androidService = createVirtualCatService(db);
  const now = new Date('2026-12-15T09:30:00Z');

  // Device A (Website): buy Orange Tabby (1000), rename, equip Cap, feed, and claim feed quest (+5)
  await webService.purchasePet('u_cross', 'orange_tabby', { now });
  await webService.updatePetProfile('u_cross', 'orange_tabby', { name: 'Clementine', accessory: 'cap' }, { now });
  await webService.recordInteraction('u_cross', { action: 'feed' }, { now }); // unlocks First Purr (+15)
  await webService.claimDailyQuest('u_cross', 'feed', { now }); // +5

  // Device B (Android): loads state for the same user -> must match 100%
  const androidView = await androidService.getState('u_cross', { now });
  assert.equal(androidView.fish_coins, 520); // 1500 - 1000 + 15 + 5
  assert.equal(androidView.active_species, 'orange_tabby');
  assert.equal(androidView.pets.length, 2);
  const activeOnAndroid = androidView.pets.find((p) => p.species_key === 'orange_tabby');
  assert.equal(activeOnAndroid.name, 'Clementine');
  assert.equal(activeOnAndroid.accessory, 'cap');
  assert.equal(androidView.quests.items.find((q) => q.key === 'feed').claimed, true);
  assert.equal(androidView.achievements.find((a) => a.key === 'vc_first_purr').unlocked, true);
  assert.equal(androidView.streak.current_streak, 1);
  assert.equal(androidView.streak.bonded_today, true);

  // Device B cannot duplicate-claim the quest or duplicate-buy the cat already claimed/bought on Device A
  await assert.rejects(
    () => androidService.claimDailyQuest('u_cross', 'feed', { now }),
    (err) => err.code === 'QUEST_ALREADY_CLAIMED'
  );
  await assert.rejects(
    () => androidService.purchasePet('u_cross', 'orange_tabby', { now }),
    (err) => err.code === 'ALREADY_OWNED'
  );

  // Device B switches back to Black Mochi -> Device A immediately sees Black Mochi active
  await androidService.setActivePet('u_cross', 'black', { now });
  const webRefreshed = await webService.getState('u_cross', { now });
  assert.equal(webRefreshed.active_species, 'black');
  assert.equal(webRefreshed.fish_coins, 520);

  // Ledger sum matches net balance change (-1000 + 15 + 5 = -980)
  const ledgerRows = await db.all('SELECT delta FROM fish_coin_ledger WHERE user_id = ?', ['u_cross']);
  const netDelta = ledgerRows.reduce((sum, r) => sum + Number(r.delta), 0);
  assert.equal(1500 + netDelta, 520);
});

test('Catalogue pricing & milestone integrity match specification', () => {
  const prices = Object.fromEntries(PET_CATALOG.map((p) => [p.key, p.price]));
  assert.deepEqual(prices, {
    black: 0,
    orange_tabby: 1000,
    tuxedo: 1500,
    grey: 2000,
    calico: 2500,
    cream_persian: 3000,
  });
  const totalDaily = DAILY_QUESTS.reduce((s, q) => s + q.reward, 0);
  assert.equal(totalDaily, 25);
});
