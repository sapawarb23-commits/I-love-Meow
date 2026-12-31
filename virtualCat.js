// virtualCat.js — server-authoritative Virtual Cat collection, Pet Shop,
// Daily Quests, Permanent Achievements, and Daily Bonding Streak logic.
//
// All Fish Coin credits/debits, purchases, quest claims, achievement unlocks,
// and streak milestones execute atomically inside database transactions.
// Client-supplied balances or reward values are never trusted.

import crypto from 'node:crypto';
import { ApiError, V } from './validate.js';

// ---- Extensible Pet Shop Catalogue ----
// Add new breeds here; backend validation, shop UI, and ownership checks
// automatically pick them up without schema changes.
export const PET_CATALOG = [
  {
    key: 'black',
    name: 'Black Mochi',
    defaultPetName: 'Mochi',
    price: 0,
    defaultOwned: true,
    emoji: '🐈‍⬛',
    badge: 'Starter',
    tagline: 'Your cozy midnight companion with warm golden eyes.',
  },
  {
    key: 'orange_tabby',
    name: 'Orange Tabby',
    defaultPetName: 'Marmalade',
    price: 1000,
    defaultOwned: false,
    emoji: '🧡',
    badge: 'Playful',
    tagline: 'Sunny ginger stripes with boundless orange-cat energy.',
  },
  {
    key: 'tuxedo',
    name: 'Tuxedo',
    defaultPetName: 'Biscuit',
    price: 1500,
    defaultOwned: false,
    emoji: '🎩',
    badge: 'Dapper',
    tagline: 'Crisp white mittens and a formal bib for tea time.',
  },
  {
    key: 'grey',
    name: 'Grey Cat',
    defaultPetName: 'Misty',
    price: 2000,
    defaultOwned: false,
    emoji: '🩶',
    badge: 'Cozy',
    tagline: 'Velvet storm-cloud fur made for rainy-day naps.',
  },
  {
    key: 'calico',
    name: 'Calico',
    defaultPetName: 'Patches',
    price: 2500,
    defaultOwned: false,
    emoji: '🎨',
    badge: 'Lucky',
    tagline: 'Charming patchwork coat in cream, peach and charcoal.',
  },
  {
    key: 'cream_persian',
    name: 'Cream Persian',
    defaultPetName: 'Pudding',
    price: 3000,
    defaultOwned: false,
    emoji: '👑',
    badge: 'Royal',
    tagline: 'Plush cloud-soft loaf who rules every cushion in sight.',
  },
];

// Preserved for returning users who selected the earlier free White Mochi skin
// in localStorage before the Pet Shop launched.
export const LEGACY_SPECIES = {
  white: {
    key: 'white',
    name: 'White Mochi',
    defaultPetName: 'Mochi',
    price: 0,
    defaultOwned: false,
    legacyOnly: true,
    emoji: '🐈',
    badge: 'Classic',
    tagline: 'Classic snowy Mochi preserved from your original save.',
  },
};

export function findSpecies(key) {
  return PET_CATALOG.find((s) => s.key === key) || LEGACY_SPECIES[key] || null;
}

export const ALLOWED_ACCESSORIES = ['none', 'cap', 'bow'];
export const ALLOWED_INTERACTIONS = ['feed', 'play', 'pet', 'sleep', 'room', 'treat', 'trick'];

// ---- Daily Quests (5 × 5 = 25 Fish Coins/day) ----
export const DAILY_QUESTS = [
  { key: 'feed', title: 'Feed your cat', description: 'Serve a tasty meal to your active cat.', target: 1, reward: 5, icon: '🐟' },
  { key: 'play', title: 'Play with your cat', description: 'Enjoy a playful session together.', target: 1, reward: 5, icon: '🧶' },
  { key: 'pet', title: 'Pet your cat', description: 'Share gentle pets and hear them purr.', target: 1, reward: 5, icon: '💗' },
  { key: 'interact', title: 'Spend time interacting', description: 'Complete 3 meaningful interactions today.', target: 3, reward: 5, icon: '✨' },
  { key: 'bond', title: 'Complete daily bonding', description: 'Log today’s daily bonding streak with any cat.', target: 1, reward: 5, icon: '🐾' },
];

// ---- Permanent Virtual Cat Achievements (stored in user_achievements) ----
// Total across all 6 achievements = 475 Fish Coins (meaningful & balanced).
export const VC_ACHIEVEMENTS = [
  {
    key: 'vc_first_purr',
    icon: '🐾',
    name: 'First Purr',
    description: 'Share your very first interaction with a cat.',
    reward: 15,
    target: 1,
    metric: (ctx) => ctx.totalInteractions,
  },
  {
    key: 'vc_best_friends',
    icon: '💗',
    name: 'Best Friends',
    description: 'Reach Bonding Level 5 with your companions.',
    reward: 40,
    target: 5,
    metric: (ctx) => ctx.bondingLevel,
  },
  {
    key: 'vc_dedicated_human',
    icon: '🔥',
    name: 'Dedicated Human',
    description: 'Reach a 7-day daily bonding streak.',
    reward: 60,
    target: 7,
    metric: (ctx) => ctx.bestStreak,
  },
  {
    key: 'vc_cat_collector',
    icon: '🐈',
    name: 'Cat Collector',
    description: 'Grow your collection to 3 owned cats.',
    reward: 100,
    target: 3,
    metric: (ctx) => ctx.ownedCatsCount,
  },
  {
    key: 'vc_meow_master',
    icon: '👑',
    name: 'Meow Master',
    description: 'Raise any cat to Level 10.',
    reward: 120,
    target: 10,
    metric: (ctx) => ctx.maxPetLevel,
  },
  {
    key: 'vc_generous_human',
    icon: '🎁',
    name: 'Generous Human',
    description: 'Complete and claim 30 daily quests.',
    reward: 140,
    target: 30,
    metric: (ctx) => ctx.completedQuestsCount,
  },
];

// ---- Streak Milestone Rewards (awarded once per tier) ----
export const STREAK_MILESTONES = [
  { days: 7, reward: 50, label: '7-Day Bond', icon: '🌟' },
  { days: 14, reward: 120, label: '14-Day Bond', icon: '🎀' },
  { days: 30, reward: 300, label: '30-Day Bond', icon: '🏆' },
];

// ---- Pure Date & Progression Helpers ----

export function todayUtc(now = new Date()) {
  return new Date(now).toISOString().slice(0, 10);
}

export function utcDayDiff(fromDate, toDate) {
  if (!fromDate || !toDate) return null;
  const a = Date.parse(`${fromDate}T00:00:00Z`);
  const b = Date.parse(`${toDate}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

export function computePetLevel(xp) {
  return Math.max(1, 1 + Math.floor(Math.max(0, Number(xp) || 0) / 50));
}

export function computeBondingLevel(bondingXp) {
  return Math.max(1, 1 + Math.floor(Math.max(0, Number(bondingXp) || 0) / 100));
}

export function computeNextStreak(prevState, todayStr) {
  const prevCurrent = Number(prevState?.current_streak) || 0;
  const prevBest = Number(prevState?.best_streak) || 0;
  const lastDate = prevState?.last_interaction_date || null;

  if (!lastDate) {
    return {
      current_streak: 1,
      best_streak: Math.max(prevBest, 1),
      last_interaction_date: todayStr,
      incremented: true,
    };
  }

  const diff = utcDayDiff(lastDate, todayStr);
  if (diff === null || diff <= 0) {
    // Same calendar day (or clock skew where lastDate > today): never increment again.
    return {
      current_streak: prevCurrent || 1,
      best_streak: Math.max(prevBest, prevCurrent || 1),
      last_interaction_date: lastDate,
      incremented: false,
    };
  }
  if (diff === 1) {
    const next = prevCurrent + 1;
    return {
      current_streak: next,
      best_streak: Math.max(prevBest, next),
      last_interaction_date: todayStr,
      incremented: true,
    };
  }
  // Missed at least one full calendar day -> reset current streak to 1; best_streak preserved.
  return {
    current_streak: 1,
    best_streak: Math.max(prevBest, 1),
    last_interaction_date: todayStr,
    incremented: true,
  };
}

export function effectiveCurrentStreak(streakRow, todayStr) {
  if (!streakRow || !streakRow.last_interaction_date) return 0;
  const diff = utcDayDiff(streakRow.last_interaction_date, todayStr);
  if (diff === null) return 0;
  if (diff <= 1) return Number(streakRow.current_streak) || 0;
  return 0;
}

function clampStat(n, fallback = 80) {
  const num = Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function buildRecentCalendar(todayStr, dayRows, count = 28) {
  const byDate = new Map(dayRows.map((r) => [r.interaction_date, Number(r.interactions_count) || 1]));
  const baseMs = Date.parse(`${todayStr}T00:00:00Z`);
  const days = [];
  for (let offset = count - 1; offset >= 0; offset--) {
    const d = new Date(baseMs - offset * 86_400_000).toISOString().slice(0, 10);
    days.push({
      date: d,
      bonded: byDate.has(d),
      interactions_count: byDate.get(d) || 0,
      is_today: d === todayStr,
    });
  }
  return days;
}

// ---- Factory allowing isolated DB injection for unit/transaction tests ----

export function createVirtualCatService(db) {
  async function ensureStarterSetup(tx, userId) {
    // Ensure default Black Mochi exists and at least one pet is active.
    await tx.run(
      `INSERT OR IGNORE INTO virtual_pets (user_id, species_key, name, is_active)
       VALUES (?, 'black', 'Mochi', 1)`,
      [userId]
    );
    const active = await tx.get(
      'SELECT species_key FROM virtual_pets WHERE user_id = ? AND is_active = 1',
      [userId]
    );
    if (!active) {
      await tx.run(
        `UPDATE virtual_pets SET is_active = 1 WHERE user_id = ? AND species_key = 'black'`,
        [userId]
      );
    }
    await tx.run(
      'INSERT OR IGNORE INTO virtual_cat_streaks (user_id) VALUES (?)',
      [userId]
    );
  }

  async function ensureDailyQuests(tx, userId, dateStr) {
    for (const q of DAILY_QUESTS) {
      await tx.run(
        `INSERT OR IGNORE INTO virtual_cat_daily_quests (user_id, quest_date, quest_key, progress, target, reward_coins)
         VALUES (?, ?, ?, 0, ?, ?)`,
        [userId, dateStr, q.key, q.target, q.reward]
      );
    }
  }

  async function creditCoins(tx, userId, amount, reason, refKey) {
    if (amount <= 0) return null;
    await tx.run(
      'UPDATE users SET fish_coins = fish_coins + ? WHERE id = ?',
      [amount, userId]
    );
    const userRow = await tx.get('SELECT fish_coins FROM users WHERE id = ?', [userId]);
    const balanceAfter = Number(userRow?.fish_coins) || 0;
    await tx.run(
      `INSERT OR IGNORE INTO fish_coin_ledger (id, user_id, delta, balance_after, reason, ref_key)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), userId, amount, balanceAfter, reason, refKey || null]
    );
    return balanceAfter;
  }

  async function gatherAchievementContext(tx, userId) {
    const streakRow = await tx.get('SELECT * FROM virtual_cat_streaks WHERE user_id = ?', [userId]);
    const petAgg = await tx.get(
      'SELECT COUNT(*) AS cnt, COALESCE(MAX(level), 1) AS max_level FROM virtual_pets WHERE user_id = ?',
      [userId]
    );
    const questAgg = await tx.get(
      'SELECT COUNT(*) AS cnt FROM virtual_cat_daily_quests WHERE user_id = ? AND claimed_at IS NOT NULL',
      [userId]
    );
    return {
      totalInteractions: Number(streakRow?.total_interactions) || 0,
      bondingLevel: Number(streakRow?.bonding_level) || 1,
      bestStreak: Math.max(Number(streakRow?.best_streak) || 0, Number(streakRow?.current_streak) || 0),
      ownedCatsCount: Number(petAgg?.cnt) || 1,
      maxPetLevel: Number(petAgg?.max_level) || 1,
      completedQuestsCount: Number(questAgg?.cnt) || 0,
    };
  }

  async function evaluateAndAwardAchievements(tx, userId) {
    const ctx = await gatherAchievementContext(tx, userId);
    const unlocked = [];
    for (const ach of VC_ACHIEVEMENTS) {
      if (ach.metric(ctx) < ach.target) continue;
      const inserted = await tx.run(
        `INSERT OR IGNORE INTO user_achievements (user_id, achievement_key) VALUES (?, ?)`,
        [userId, ach.key]
      );
      if (inserted.changes === 1) {
        await creditCoins(tx, userId, ach.reward, 'vc_achievement', ach.key);
        unlocked.push({
          key: ach.key,
          name: ach.name,
          icon: ach.icon,
          description: ach.description,
          reward: ach.reward,
        });
      }
    }
    return unlocked;
  }

  async function buildFullState(tx, userId, todayStr) {
    await ensureStarterSetup(tx, userId);
    await ensureDailyQuests(tx, userId, todayStr);

    const userRow = await tx.get('SELECT fish_coins FROM users WHERE id = ?', [userId]);
    const pets = await tx.all(
      'SELECT * FROM virtual_pets WHERE user_id = ? ORDER BY purchased_at ASC, species_key ASC',
      [userId]
    );
    const ownedSet = new Set(pets.map((p) => p.species_key));
    const activePet = pets.find((p) => Number(p.is_active) === 1) || pets[0];

    const questRows = await tx.all(
      'SELECT * FROM virtual_cat_daily_quests WHERE user_id = ? AND quest_date = ?',
      [userId, todayStr]
    );
    const questByKey = new Map(questRows.map((r) => [r.quest_key, r]));
    const quests = DAILY_QUESTS.map((def) => {
      const row = questByKey.get(def.key);
      const progress = Number(row?.progress) || 0;
      const target = Number(row?.target) || def.target;
      const completed = !!row?.completed_at || progress >= target;
      const claimed = !!row?.claimed_at;
      return {
        key: def.key,
        title: def.title,
        description: def.description,
        icon: def.icon,
        reward: def.reward,
        progress: Math.min(progress, target),
        target,
        completed,
        claimed,
        claimable: completed && !claimed,
      };
    });

    const streakRow = await tx.get('SELECT * FROM virtual_cat_streaks WHERE user_id = ?', [userId]);
    const dayRows = await tx.all(
      'SELECT interaction_date, interactions_count FROM virtual_cat_streak_days WHERE user_id = ? ORDER BY interaction_date DESC LIMIT 35',
      [userId]
    );
    const claimedMilestonesRows = await tx.all(
      'SELECT milestone_days, claimed_at FROM virtual_cat_streak_milestones WHERE user_id = ?',
      [userId]
    );
    const claimedMilestoneMap = new Map(claimedMilestonesRows.map((r) => [Number(r.milestone_days), r.claimed_at]));

    const effStreak = effectiveCurrentStreak(streakRow, todayStr);
    const bestStreak = Number(streakRow?.best_streak) || 0;
    const milestones = STREAK_MILESTONES.map((m) => {
      const claimed = claimedMilestoneMap.has(m.days);
      const eligible = Math.max(effStreak, bestStreak) >= m.days;
      return {
        days: m.days,
        label: m.label,
        icon: m.icon,
        reward: m.reward,
        eligible,
        claimed,
        claimable: eligible && !claimed,
        claimed_at: claimedMilestoneMap.get(m.days) || null,
      };
    });

    const achCtx = await gatherAchievementContext(tx, userId);
    const achRows = await tx.all(
      'SELECT achievement_key, unlocked_at FROM user_achievements WHERE user_id = ?',
      [userId]
    );
    const achUnlockedMap = new Map(achRows.map((r) => [r.achievement_key, r.unlocked_at]));
    const achievements = VC_ACHIEVEMENTS.map((a) => {
      const raw = a.metric(achCtx);
      const unlocked = achUnlockedMap.has(a.key);
      return {
        key: a.key,
        icon: a.icon,
        name: a.name,
        description: a.description,
        reward: a.reward,
        progress: Math.min(raw, a.target),
        target: a.target,
        unlocked,
        unlocked_at: achUnlockedMap.get(a.key) || null,
      };
    });

    const catalog = PET_CATALOG.map((item) => ({
      ...item,
      owned: ownedSet.has(item.key),
      active: activePet?.species_key === item.key,
    }));

    return {
      today: todayStr,
      fish_coins: Number(userRow?.fish_coins) || 0,
      active_species: activePet?.species_key || 'black',
      pets: pets.map((p) => ({
        species_key: p.species_key,
        name: p.name,
        accessory: p.accessory || 'none',
        hunger: Number(p.hunger),
        happiness: Number(p.happiness),
        energy: Number(p.energy),
        xp: Number(p.xp) || 0,
        level: Number(p.level) || 1,
        mood: p.mood || 'CURIOUS',
        is_active: Number(p.is_active) === 1,
        purchased_at: p.purchased_at,
      })),
      shop: catalog,
      quests: {
        date: todayStr,
        items: quests,
        total_available: DAILY_QUESTS.reduce((s, q) => s + q.reward, 0),
        claimed_today: quests.filter((q) => q.claimed).reduce((s, q) => s + q.reward, 0),
      },
      achievements,
      streak: {
        current_streak: effStreak,
        best_streak: bestStreak,
        last_interaction_date: streakRow?.last_interaction_date || null,
        bonded_today: streakRow?.last_interaction_date === todayStr,
        total_interactions: Number(streakRow?.total_interactions) || 0,
        bonding_level: Number(streakRow?.bonding_level) || 1,
        bonding_xp: Number(streakRow?.bonding_xp) || 0,
        bonding_xp_into_level: (Number(streakRow?.bonding_xp) || 0) % 100,
        bonding_xp_for_next: 100,
        calendar: buildRecentCalendar(todayStr, dayRows, 28),
        milestones,
      },
    };
  }

  // ---- Public Service Operations ----

  async function getState(userId, { now = new Date() } = {}) {
    const todayStr = todayUtc(now);
    return await db.withTransaction(async (tx) => {
      return await buildFullState(tx, userId, todayStr);
    });
  }

  // Non-destructive one-time migration of legacy localStorage Mochi save.
  // Preserves existing name, stats, level, accessory, and White Mochi if used,
  // without ever overwriting an already-progressed server record or fish_coins.
  async function migrateLegacyState(userId, legacy = {}, { now = new Date() } = {}) {
    const todayStr = todayUtc(now);
    return await db.withTransaction(async (tx) => {
      await ensureStarterSetup(tx, userId);

      const blackRow = await tx.get(
        `SELECT * FROM virtual_pets WHERE user_id = ? AND species_key = 'black'`,
        [userId]
      );

      const cleanName = typeof legacy.name === 'string' && legacy.name.trim()
        ? legacy.name.trim().slice(0, 18)
        : 'Mochi';
      const cleanAcc = ALLOWED_ACCESSORIES.includes(legacy.accessory) ? legacy.accessory : 'none';
      const cleanHunger = clampStat(legacy.hunger, 80);
      const cleanHappy = clampStat(legacy.happiness, 80);
      const cleanEnergy = clampStat(legacy.energy, 80);
      const legacyLevel = Math.max(1, Math.min(20, Math.round(Number(legacy.level) || 1)));
      const legacyXp = Math.max(0, (legacyLevel - 1) * 50);

      // Only apply legacy stats to Black Mochi if the server record is still pristine (xp === 0).
      if (blackRow && Number(blackRow.xp) === 0 && blackRow.name === 'Mochi') {
        await tx.run(
          `UPDATE virtual_pets
           SET name = ?, accessory = ?, hunger = ?, happiness = ?, energy = ?, xp = ?, level = ?, updated_at = datetime('now')
           WHERE user_id = ? AND species_key = 'black'`,
          [cleanName, cleanAcc, cleanHunger, cleanHappy, cleanEnergy, legacyXp, legacyLevel, userId]
        );
      }

      // If the user previously picked the free White Mochi, preserve ownership cleanly.
      if (legacy.cat === 'white') {
        await tx.run(
          `INSERT OR IGNORE INTO virtual_pets (user_id, species_key, name, accessory, hunger, happiness, energy, xp, level, is_active)
           VALUES (?, 'white', ?, ?, ?, ?, ?, ?, ?, 0)`,
          [userId, cleanName, cleanAcc, cleanHunger, cleanHappy, cleanEnergy, legacyXp, legacyLevel]
        );
        const ownedCount = Number((await tx.get('SELECT COUNT(*) AS c FROM virtual_pets WHERE user_id = ?', [userId]))?.c) || 1;
        if (ownedCount === 2 && Number(blackRow?.xp) === 0) {
          await tx.run('UPDATE virtual_pets SET is_active = 0 WHERE user_id = ?', [userId]);
          await tx.run(`UPDATE virtual_pets SET is_active = 1 WHERE user_id = ? AND species_key = 'white'`, [userId]);
        }
      }

      return await buildFullState(tx, userId, todayStr);
    });
  }

  async function purchasePet(userId, speciesKey, { now = new Date() } = {}) {
    const todayStr = todayUtc(now);
    const species = PET_CATALOG.find((s) => s.key === speciesKey);
    if (!species) {
      throw new ApiError(400, 'INVALID_SPECIES', 'That cat is not available in the Pet Shop.');
    }

    return await db.withTransaction(async (tx) => {
      await ensureStarterSetup(tx, userId);

      const existing = await tx.get(
        'SELECT species_key FROM virtual_pets WHERE user_id = ? AND species_key = ?',
        [userId, species.key]
      );
      if (existing) {
        throw new ApiError(409, 'ALREADY_OWNED', `You already own ${species.name}!`);
      }

      if (species.price > 0) {
        const debit = await tx.run(
          'UPDATE users SET fish_coins = fish_coins - ? WHERE id = ? AND fish_coins >= ?',
          [species.price, userId, species.price]
        );
        if (!debit.changes) {
          throw new ApiError(
            400,
            'INSUFFICIENT_FISH_COINS',
            `You need ${species.price.toLocaleString()} Fish Coins to adopt ${species.name}.`
          );
        }
        const afterUser = await tx.get('SELECT fish_coins FROM users WHERE id = ?', [userId]);
        await tx.run(
          `INSERT INTO fish_coin_ledger (id, user_id, delta, balance_after, reason, ref_key)
           VALUES (?, ?, ?, ?, 'pet_purchase', ?)`,
          [crypto.randomUUID(), userId, -species.price, Number(afterUser?.fish_coins) || 0, species.key]
        );
      }

      // Switch to the newly adopted cat immediately while keeping all other owned cats' state intact.
      await tx.run('UPDATE virtual_pets SET is_active = 0 WHERE user_id = ?', [userId]);
      await tx.run(
        `INSERT INTO virtual_pets (user_id, species_key, name, is_active)
         VALUES (?, ?, ?, 1)`,
        [userId, species.key, species.defaultPetName]
      );

      const newlyUnlocked = await evaluateAndAwardAchievements(tx, userId);
      const state = await buildFullState(tx, userId, todayStr);
      return {
        purchased: species,
        newly_unlocked: newlyUnlocked,
        state,
      };
    });
  }

  async function setActivePet(userId, speciesKey, { now = new Date() } = {}) {
    const todayStr = todayUtc(now);
    const species = findSpecies(speciesKey);
    if (!species) throw new ApiError(400, 'INVALID_SPECIES', 'Unknown cat species.');

    return await db.withTransaction(async (tx) => {
      await ensureStarterSetup(tx, userId);
      const owned = await tx.get(
        'SELECT species_key FROM virtual_pets WHERE user_id = ? AND species_key = ?',
        [userId, speciesKey]
      );
      if (!owned) {
        throw new ApiError(403, 'PET_NOT_OWNED', `Adopt ${species.name} in the Pet Shop first.`);
      }
      await tx.run('UPDATE virtual_pets SET is_active = 0 WHERE user_id = ?', [userId]);
      await tx.run(
        `UPDATE virtual_pets SET is_active = 1, updated_at = datetime('now') WHERE user_id = ? AND species_key = ?`,
        [userId, speciesKey]
      );
      return await buildFullState(tx, userId, todayStr);
    });
  }

  async function updatePetProfile(userId, speciesKey, updates = {}, { now = new Date() } = {}) {
    const todayStr = todayUtc(now);
    return await db.withTransaction(async (tx) => {
      await ensureStarterSetup(tx, userId);
      const pet = await tx.get(
        'SELECT * FROM virtual_pets WHERE user_id = ? AND species_key = ?',
        [userId, speciesKey]
      );
      if (!pet) throw new ApiError(404, 'PET_NOT_FOUND', 'You do not own this cat.');

      const fields = [];
      const values = [];
      if (updates.name !== undefined) {
        const clean = V.requiredString(updates.name, { field: 'name', min: 1, max: 18 });
        fields.push('name = ?');
        values.push(clean);
      }
      if (updates.accessory !== undefined) {
        V.oneOf(updates.accessory, ALLOWED_ACCESSORIES, { field: 'accessory' });
        fields.push('accessory = ?');
        values.push(updates.accessory);
      }
      if (!fields.length) throw new ApiError(400, 'NO_CHANGES', 'Nothing to update.');

      fields.push("updated_at = datetime('now')");
      await tx.run(
        `UPDATE virtual_pets SET ${fields.join(', ')} WHERE user_id = ? AND species_key = ?`,
        [...values, userId, speciesKey]
      );
      return await buildFullState(tx, userId, todayStr);
    });
  }

  async function recordInteraction(userId, { action, speciesKey } = {}, { now = new Date() } = {}) {
    V.oneOf(action, ALLOWED_INTERACTIONS, { field: 'action' });
    const todayStr = todayUtc(now);

    return await db.withTransaction(async (tx) => {
      await ensureStarterSetup(tx, userId);
      await ensureDailyQuests(tx, userId, todayStr);

      let pet;
      if (speciesKey) {
        pet = await tx.get(
          'SELECT * FROM virtual_pets WHERE user_id = ? AND species_key = ?',
          [userId, speciesKey]
        );
      } else {
        pet = await tx.get(
          'SELECT * FROM virtual_pets WHERE user_id = ? AND is_active = 1',
          [userId]
        );
      }
      if (!pet) throw new ApiError(404, 'PET_NOT_FOUND', 'No owned cat found.');

      let hunger = Number(pet.hunger);
      let happiness = Number(pet.happiness);
      let energy = Number(pet.energy);
      let mood = pet.mood || 'CURIOUS';
      let xpGain = 8;

      switch (action) {
        case 'feed':
          hunger = Math.min(100, hunger + 22);
          happiness = Math.min(100, happiness + 4);
          mood = 'HAPPY';
          xpGain = 10;
          break;
        case 'play':
          if (energy >= 15) {
            happiness = Math.min(100, happiness + 18);
            energy = Math.max(0, energy - 14);
            hunger = Math.max(0, hunger - 7);
            mood = 'PLAYFUL';
            xpGain = 12;
          } else {
            mood = 'SLEEPY';
            xpGain = 2;
          }
          break;
        case 'pet':
          happiness = Math.min(100, happiness + 10);
          mood = 'LOVED';
          xpGain = 10;
          break;
        case 'sleep':
          energy = Math.min(100, energy + 28);
          mood = 'SLEEPY';
          xpGain = 8;
          break;
        case 'treat':
          hunger = Math.min(100, hunger + 12);
          happiness = Math.min(100, happiness + 8);
          mood = 'HAPPY';
          xpGain = 10;
          break;
        case 'trick':
          happiness = Math.min(100, happiness + 8);
          mood = 'PROUD';
          xpGain = 10;
          break;
        case 'room':
          happiness = Math.min(100, happiness + 8);
          mood = 'CURIOUS';
          xpGain = 8;
          break;
      }

      const nextXp = (Number(pet.xp) || 0) + xpGain;
      const nextLevel = computePetLevel(nextXp);

      await tx.run(
        `UPDATE virtual_pets
         SET hunger = ?, happiness = ?, energy = ?, xp = ?, level = ?, mood = ?, updated_at = datetime('now')
         WHERE user_id = ? AND species_key = ?`,
        [hunger, happiness, energy, nextXp, nextLevel, mood, userId, pet.species_key]
      );

      // Update daily bonding streak (increments at most once per server UTC day).
      const streakRow = await tx.get('SELECT * FROM virtual_cat_streaks WHERE user_id = ?', [userId]);
      const nextStreak = computeNextStreak(streakRow, todayStr);

      const dayRow = await tx.get(
        'SELECT interactions_count FROM virtual_cat_streak_days WHERE user_id = ? AND interaction_date = ?',
        [userId, todayStr]
      );
      if (dayRow) {
        await tx.run(
          'UPDATE virtual_cat_streak_days SET interactions_count = interactions_count + 1 WHERE user_id = ? AND interaction_date = ?',
          [userId, todayStr]
        );
      } else {
        await tx.run(
          'INSERT INTO virtual_cat_streak_days (user_id, interaction_date, interactions_count) VALUES (?, ?, 1)',
          [userId, todayStr]
        );
      }

      // Bonding XP: +35 on first bonding interaction of the day, +8 on additional
      // interactions (capped at 10 interactions/day for bonding XP to avoid spam).
      const todayCount = (Number(dayRow?.interactions_count) || 0) + 1;
      const bondingXpGain = nextStreak.incremented ? 35 : (todayCount <= 10 ? 8 : 0);
      const nextBondingXp = (Number(streakRow?.bonding_xp) || 0) + bondingXpGain;
      const nextBondingLevel = computeBondingLevel(nextBondingXp);

      await tx.run(
        `UPDATE virtual_cat_streaks
         SET current_streak = ?, best_streak = ?, last_interaction_date = ?,
             total_interactions = total_interactions + 1,
             bonding_xp = ?, bonding_level = ?, updated_at = datetime('now')
         WHERE user_id = ?`,
        [
          nextStreak.current_streak,
          nextStreak.best_streak,
          nextStreak.last_interaction_date,
          nextBondingXp,
          nextBondingLevel,
          userId,
        ]
      );

      // Advance matching daily quests cleanly (never exceeding target).
      const questKeysToBump = ['interact', 'bond'];
      if (action === 'feed' || action === 'treat') questKeysToBump.push('feed');
      if (action === 'play') questKeysToBump.push('play');
      if (action === 'pet') questKeysToBump.push('pet');

      for (const qk of questKeysToBump) {
        const qRow = await tx.get(
          'SELECT progress, target, completed_at FROM virtual_cat_daily_quests WHERE user_id = ? AND quest_date = ? AND quest_key = ?',
          [userId, todayStr, qk]
        );
        if (!qRow) continue;
        const target = Number(qRow.target) || 1;
        const nextProgress = Math.min(target, (Number(qRow.progress) || 0) + 1);
        const nowCompleted = !qRow.completed_at && nextProgress >= target;
        if (nowCompleted) {
          await tx.run(
            `UPDATE virtual_cat_daily_quests
             SET progress = ?, completed_at = datetime('now')
             WHERE user_id = ? AND quest_date = ? AND quest_key = ?`,
            [nextProgress, userId, todayStr, qk]
          );
        } else if (nextProgress !== Number(qRow.progress)) {
          await tx.run(
            `UPDATE virtual_cat_daily_quests
             SET progress = ?
             WHERE user_id = ? AND quest_date = ? AND quest_key = ?`,
            [nextProgress, userId, todayStr, qk]
          );
        }
      }

      const newlyUnlocked = await evaluateAndAwardAchievements(tx, userId);
      const state = await buildFullState(tx, userId, todayStr);
      return {
        streak_incremented: nextStreak.incremented,
        newly_unlocked: newlyUnlocked,
        state,
      };
    });
  }

  async function claimDailyQuest(userId, questKey, { now = new Date() } = {}) {
    const def = DAILY_QUESTS.find((q) => q.key === questKey);
    if (!def) throw new ApiError(400, 'UNKNOWN_QUEST', 'Unknown daily quest.');
    const todayStr = todayUtc(now);

    return await db.withTransaction(async (tx) => {
      await ensureStarterSetup(tx, userId);
      await ensureDailyQuests(tx, userId, todayStr);

      const qRow = await tx.get(
        'SELECT * FROM virtual_cat_daily_quests WHERE user_id = ? AND quest_date = ? AND quest_key = ?',
        [userId, todayStr, questKey]
      );
      if (!qRow || !qRow.completed_at) {
        throw new ApiError(400, 'QUEST_NOT_COMPLETED', 'Complete this quest before claiming its reward.');
      }
      if (qRow.claimed_at) {
        throw new ApiError(409, 'QUEST_ALREADY_CLAIMED', 'You already claimed this quest today.');
      }

      // Atomic conditional claim guard against concurrent double-clicks.
      const claim = await tx.run(
        `UPDATE virtual_cat_daily_quests
         SET claimed_at = datetime('now')
         WHERE user_id = ? AND quest_date = ? AND quest_key = ? AND completed_at IS NOT NULL AND claimed_at IS NULL`,
        [userId, todayStr, questKey]
      );
      if (!claim.changes) {
        throw new ApiError(409, 'QUEST_ALREADY_CLAIMED', 'You already claimed this quest today.');
      }

      await creditCoins(tx, userId, def.reward, 'daily_quest', `${todayStr}:${questKey}`);
      const newlyUnlocked = await evaluateAndAwardAchievements(tx, userId);
      const state = await buildFullState(tx, userId, todayStr);
      return {
        quest_key: questKey,
        reward_coins: def.reward,
        newly_unlocked: newlyUnlocked,
        state,
      };
    });
  }

  async function claimStreakMilestone(userId, milestoneDays, { now = new Date() } = {}) {
    const days = Number(milestoneDays);
    const milestone = STREAK_MILESTONES.find((m) => m.days === days);
    if (!milestone) {
      throw new ApiError(400, 'INVALID_MILESTONE', 'Unknown streak milestone.');
    }
    const todayStr = todayUtc(now);

    return await db.withTransaction(async (tx) => {
      await ensureStarterSetup(tx, userId);
      const streakRow = await tx.get('SELECT * FROM virtual_cat_streaks WHERE user_id = ?', [userId]);
      const eff = effectiveCurrentStreak(streakRow, todayStr);
      const best = Number(streakRow?.best_streak) || 0;
      if (Math.max(eff, best) < milestone.days) {
        throw new ApiError(
          400,
          'MILESTONE_NOT_REACHED',
          `Reach a ${milestone.days}-day bonding streak to claim this reward.`
        );
      }

      const inserted = await tx.run(
        `INSERT OR IGNORE INTO virtual_cat_streak_milestones (user_id, milestone_days, reward_coins)
         VALUES (?, ?, ?)`,
        [userId, milestone.days, milestone.reward]
      );
      if (!inserted.changes) {
        throw new ApiError(409, 'MILESTONE_ALREADY_CLAIMED', 'You already claimed this streak milestone.');
      }

      await creditCoins(tx, userId, milestone.reward, 'streak_milestone', `streak_${milestone.days}`);
      const newlyUnlocked = await evaluateAndAwardAchievements(tx, userId);
      const state = await buildFullState(tx, userId, todayStr);
      return {
        milestone_days: milestone.days,
        reward_coins: milestone.reward,
        newly_unlocked: newlyUnlocked,
        state,
      };
    });
  }

  return {
    getState,
    migrateLegacyState,
    purchasePet,
    setActivePet,
    updatePetProfile,
    recordInteraction,
    claimDailyQuest,
    claimStreakMilestone,
  };
}
