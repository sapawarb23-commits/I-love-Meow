/* Virtual Cat Collection & Progression:
   Preserves existing Mochi room, animations, sounds, memories, weather,
   Study Buddy, and Pawprint Bond while adding multi-breed pixel-art cats,
   server-authoritative Pet Shop, Daily Quests, Permanent Achievements,
   and Daily Bonding Streak. */
(() => {
  if (typeof Meow === 'undefined' || !Meow.requireAuth()) return;
  Meow.renderNav('virtual-cat');

  const userKey = 'ilm_virtual_cat_' + (Meow.user?.id || 'guest');
  const migratedKey = 'ilm_virtual_cat_migrated_v1_' + (Meow.user?.id || 'guest');
  const defaults = {
    name: 'Mochi',
    cat: 'black',
    accessory: 'none',
    hunger: 80,
    happiness: 80,
    energy: 80,
    xp: 0,
    level: 1,
    x: 50,
    mood: 'CURIOUS',
  };

  let state = { ...defaults };
  try {
    state = { ...defaults, ...JSON.parse(localStorage.getItem(userKey) || '{}') };
  } catch {}

  const $ = (id) => document.getElementById(id);

  // Fallback catalog metadata (used for previewing when connected to a backend
  // that hasn't deployed the new routes yet; prices/balances are ALWAYS enforced server-side).
  const FALLBACK_SHOP = [
    { key: 'black', name: 'Black Mochi', defaultPetName: 'Mochi', price: 0, defaultOwned: true, emoji: '🐈‍⬛', badge: 'Starter', tagline: 'Your cozy midnight companion with warm golden eyes.', owned: true, active: true },
    { key: 'orange_tabby', name: 'Orange Tabby', defaultPetName: 'Marmalade', price: 1000, defaultOwned: false, emoji: '🧡', badge: 'Playful', tagline: 'Sunny ginger stripes with boundless orange-cat energy.', owned: false, active: false },
    { key: 'tuxedo', name: 'Tuxedo', defaultPetName: 'Biscuit', price: 1500, defaultOwned: false, emoji: '🎩', badge: 'Dapper', tagline: 'Crisp white mittens and a formal bib for tea time.', owned: false, active: false },
    { key: 'grey', name: 'Grey Cat', defaultPetName: 'Misty', price: 2000, defaultOwned: false, emoji: '🩶', badge: 'Cozy', tagline: 'Velvet storm-cloud fur made for rainy-day naps.', owned: false, active: false },
    { key: 'calico', name: 'Calico', defaultPetName: 'Patches', price: 2500, defaultOwned: false, emoji: '🎨', badge: 'Lucky', tagline: 'Charming patchwork coat in cream, peach and charcoal.', owned: false, active: false },
    { key: 'cream_persian', name: 'Cream Persian', defaultPetName: 'Pudding', price: 3000, defaultOwned: false, emoji: '👑', badge: 'Royal', tagline: 'Plush cloud-soft loaf who rules every cushion in sight.', owned: false, active: false },
  ];

  const FALLBACK_QUESTS = [
    { key: 'feed', title: 'Feed your cat', description: 'Serve a tasty meal to your active cat.', icon: '🐟', reward: 5, progress: 0, target: 1, completed: false, claimed: false, claimable: false },
    { key: 'play', title: 'Play with your cat', description: 'Enjoy a playful session together.', icon: '🧶', reward: 5, progress: 0, target: 1, completed: false, claimed: false, claimable: false },
    { key: 'pet', title: 'Pet your cat', description: 'Share gentle pets and hear them purr.', icon: '💗', reward: 5, progress: 0, target: 1, completed: false, claimed: false, claimable: false },
    { key: 'interact', title: 'Spend time interacting', description: 'Complete 3 meaningful interactions today.', icon: '✨', reward: 5, progress: 0, target: 3, completed: false, claimed: false, claimable: false },
    { key: 'bond', title: 'Complete daily bonding', description: 'Log today’s daily bonding streak with any cat.', icon: '🐾', reward: 5, progress: 0, target: 1, completed: false, claimed: false, claimable: false },
  ];

  const FALLBACK_ACHIEVEMENTS = [
    { key: 'vc_first_purr', icon: '🐾', name: 'First Purr', description: 'Share your very first interaction with a cat.', reward: 15, progress: 0, target: 1, unlocked: false },
    { key: 'vc_best_friends', icon: '💗', name: 'Best Friends', description: 'Reach Bonding Level 5 with your companions.', reward: 40, progress: 1, target: 5, unlocked: false },
    { key: 'vc_dedicated_human', icon: '🔥', name: 'Dedicated Human', description: 'Reach a 7-day daily bonding streak.', reward: 60, progress: 0, target: 7, unlocked: false },
    { key: 'vc_cat_collector', icon: '🐈', name: 'Cat Collector', description: 'Grow your collection to 3 owned cats.', reward: 100, progress: 1, target: 3, unlocked: false },
    { key: 'vc_meow_master', icon: '👑', name: 'Meow Master', description: 'Raise any cat to Level 10.', reward: 120, progress: 1, target: 10, unlocked: false },
    { key: 'vc_generous_human', icon: '🎁', name: 'Generous Human', description: 'Complete and claim 30 daily quests.', reward: 140, progress: 0, target: 30, unlocked: false },
  ];

  const FALLBACK_MILESTONES = [
    { days: 7, label: '7-Day Bond', icon: '🌟', reward: 50, eligible: false, claimed: false, claimable: false },
    { days: 14, label: '14-Day Bond', icon: '🎀', reward: 120, eligible: false, claimed: false, claimable: false },
    { days: 30, label: '30-Day Bond', icon: '🏆', reward: 300, eligible: false, claimed: false, claimable: false },
  ];

  let serverState = null;
  let serverSyncAvailable = false;
  let bondState = null;
  let previewSpeciesKey = null;
  let lastSyncAt = 0;

  // ==================== Multi-Breed Pixel-Art Sprite Renderer ====================
  const PALETTES = {
    black: {
      outline: '#17151d', body: '#292630', shade: '#201e27', light: '#514b5b',
      highlight: '#777080', ear: '#e88fa5', muzzle: '#f1d9d5', eye: '#f5d66f',
      shine: '#fff8dc', nose: '#e98da5', paw: '#514b5b',
    },
    white: {
      outline: '#a99d91', body: '#fff8ed', shade: '#e8ded1', light: '#ffffff',
      highlight: '#fffdf8', ear: '#efa0b2', muzzle: '#f3deda', eye: '#8fbd87',
      shine: '#ffffff', nose: '#df879e', paw: '#ffffff',
    },
    orange_tabby: {
      outline: '#7a3d1d', body: '#ee9449', shade: '#cf6d2a', light: '#ffbc7a',
      highlight: '#ffe0b8', ear: '#f2a2a8', muzzle: '#fff0dc', eye: '#6ec47b',
      shine: '#ffffff', nose: '#e57c85', paw: '#fff0dc', stripe: '#b8541c',
    },
    tuxedo: {
      outline: '#15141b', body: '#26242f', shade: '#1a1822', light: '#4e495e',
      highlight: '#7a758a', ear: '#e88fa5', muzzle: '#ffffff', eye: '#8cd67b',
      shine: '#ffffff', nose: '#e88fa5', paw: '#ffffff', bib: '#ffffff',
    },
    grey: {
      outline: '#4f5666', body: '#959eae', shade: '#737c8d', light: '#bcc4d2',
      highlight: '#dde3ee', ear: '#eaa3b3', muzzle: '#e5e9f1', eye: '#70c2d8',
      shine: '#ffffff', nose: '#df91a4', paw: '#dce1eb',
    },
    calico: {
      outline: '#5f4944', body: '#fff6e9', shade: '#e8dac6', light: '#ffffff',
      highlight: '#fffdf9', ear: '#efa2b0', muzzle: '#fffaf3', eye: '#d6a44e',
      shine: '#ffffff', nose: '#e5889c', paw: '#ffffff',
      patchOrange: '#eb8f47', patchDark: '#352f3d',
    },
    cream_persian: {
      outline: '#967c63', body: '#f8e6cb', shade: '#e2c59c', light: '#fff6e6',
      highlight: '#fffbf2', ear: '#f1a8b5', muzzle: '#fff4e3', eye: '#6cb0ea',
      shine: '#ffffff', nose: '#e894a6', paw: '#fff6e6', fluff: '#edd2ac',
    },
  };

  const svgNS = 'http://www.w3.org/2000/svg';

  function renderCatSprite(svg, speciesKey, { animated = false } = {}) {
    if (!svg) return;
    const p = PALETTES[speciesKey] || PALETTES.black;
    svg.innerHTML = '';

    const pixel = (x, y, color, parent = svg) => {
      const r = document.createElementNS(svgNS, 'rect');
      r.setAttribute('x', x);
      r.setAttribute('y', y);
      r.setAttribute('width', '1');
      r.setAttribute('height', '1');
      r.setAttribute('fill', color);
      parent.appendChild(r);
    };
    const block = (x, y, w, h, color, parent = svg) => {
      for (let yy = y; yy < y + h; yy++) {
        for (let xx = x; xx < x + w; xx++) pixel(xx, yy, color, parent);
      }
    };
    const group = (className) => {
      const g = document.createElementNS(svgNS, 'g');
      g.setAttribute('class', className);
      svg.appendChild(g);
      return g;
    };

    // Curled tail behind the body
    const tail = group('cat-tail');
    [[5, 17], [4, 18], [3, 19], [3, 20], [4, 21], [5, 21], [6, 20], [6, 19]].forEach(([x, y]) => pixel(x, y, p.outline, tail));
    [[5, 18], [4, 19], [4, 20], [5, 20]].forEach(([x, y]) => pixel(x, y, p.body, tail));
    if (speciesKey === 'cream_persian') {
      pixel(3, 18, p.outline, tail);
      pixel(4, 18, p.fluff, tail);
      pixel(5, 19, p.light, tail);
    } else if (speciesKey === 'calico') {
      pixel(4, 19, p.patchOrange, tail);
      pixel(4, 20, p.patchDark, tail);
    } else if (speciesKey === 'orange_tabby') {
      pixel(4, 19, p.stripe, tail);
    }

    // Ears
    block(6, 3, 3, 5, p.outline);
    block(15, 3, 3, 5, p.outline);
    block(7, 4, 1, 3, p.ear);
    block(16, 4, 1, 3, p.ear);
    pixel(6, 2, p.outline); pixel(8, 2, p.outline);
    pixel(15, 2, p.outline); pixel(17, 2, p.outline);
    pixel(7, 3, p.outline); pixel(16, 3, p.outline);

    // Round kawaii head
    const headRows = [[5, 8], [6, 10], [7, 12], [8, 14], [9, 16], [10, 18], [11, 18], [12, 18], [13, 18], [14, 18], [15, 16], [16, 14], [17, 10]];
    headRows.forEach(([y, w]) => block((24 - w) / 2, y, w, 1, p.outline));
    const faceRows = [[6, 6], [7, 8], [8, 10], [9, 12], [10, 14], [11, 14], [12, 14], [13, 14], [14, 14], [15, 12], [16, 10]];
    faceRows.forEach(([y, w]) => block((24 - w) / 2, y, w, 1, p.body));

    // Plump body
    const bodyRows = [[14, 10], [15, 14], [16, 16], [17, 16], [18, 16], [19, 16], [20, 14], [21, 12], [22, 10]];
    bodyRows.forEach(([y, w]) => block((24 - w) / 2, y, w, 1, p.outline));
    const bodyInner = [[15, 10], [16, 12], [17, 14], [18, 14], [19, 14], [20, 12], [21, 10]];
    bodyInner.forEach(([y, w]) => block((24 - w) / 2, y, w, 1, p.body));

    // Breed-specific coat markings
    if (speciesKey === 'orange_tabby') {
      // Forehead tabby M + cheek & side stripes
      pixel(10, 7, p.stripe); pixel(12, 7, p.stripe); pixel(14, 7, p.stripe);
      pixel(11, 8, p.stripe); pixel(13, 8, p.stripe);
      pixel(5, 11, p.stripe); pixel(6, 11, p.stripe);
      pixel(17, 11, p.stripe); pixel(18, 11, p.stripe);
      block(6, 17, 2, 1, p.stripe); block(16, 17, 2, 1, p.stripe);
      block(6, 19, 2, 1, p.stripe); block(16, 19, 2, 1, p.stripe);
      block(10, 18, 4, 3, p.muzzle);
    } else if (speciesKey === 'tuxedo') {
      // Crisp white tuxedo chest bib & white chin
      block(9, 15, 6, 1, p.bib);
      block(10, 16, 4, 4, p.bib);
      block(11, 20, 2, 1, p.bib);
    } else if (speciesKey === 'grey') {
      // Soft silver chest + gentle coat shading
      block(10, 17, 4, 3, p.muzzle);
      pixel(6, 10, p.shade); pixel(17, 10, p.shade);
      pixel(7, 18, p.shade); pixel(16, 18, p.shade);
    } else if (speciesKey === 'calico') {
      // Asymmetric orange & charcoal calico patches
      block(6, 6, 4, 3, p.patchOrange);
      block(5, 9, 3, 2, p.patchOrange);
      block(14, 6, 4, 3, p.patchDark);
      block(16, 9, 3, 2, p.patchDark);
      block(6, 17, 3, 3, p.patchDark);
      block(15, 16, 3, 3, p.patchOrange);
    } else if (speciesKey === 'cream_persian') {
      // Extra fluffy Persian cheek tufts & warm biscuit ruff
      block(9, 16, 6, 3, p.light);
      block(5, 12, 1, 3, p.fluff);
      block(18, 12, 1, 3, p.fluff);
      block(7, 6, 2, 1, p.fluff);
      block(15, 6, 2, 1, p.fluff);
    }

    // Paws base
    block(7, 21, 4, 2, p.paw);
    block(13, 21, 4, 2, p.paw);
    block(8, 22, 3, 1, p.highlight);
    block(13, 22, 3, 1, p.highlight);

    // Face: eyes, cheeks, muzzle, nose, smile
    block(7, 10, 3, 3, p.outline);
    block(14, 10, 3, 3, p.outline);
    block(8, 10, 2, 2, p.eye);
    block(14, 10, 2, 2, p.eye);
    pixel(8, 10, p.shine);
    pixel(14, 10, p.shine);
    pixel(9, 12, p.shade);
    pixel(15, 12, p.shade);
    block(5, 13, 2, 1, p.ear);
    block(17, 13, 2, 1, p.ear);
    block(10, 14, 4, 2, p.muzzle);
    pixel(11, 14, p.nose);
    pixel(12, 14, p.nose);
    pixel(11, 16, p.outline);
    pixel(12, 16, p.outline);
    pixel(10, 17, p.outline);
    pixel(13, 17, p.outline);

    // Whiskers & forehead shine
    [[4, 14], [5, 15], [18, 14], [17, 15]].forEach(([x, y]) => pixel(x, y, p.highlight));
    if (speciesKey !== 'orange_tabby') block(10, 7, 4, 1, p.light);

    // Animated legs & blinking eyelids (for live room sprite)
    if (animated) {
      const legs = group('cat-legs');
      const leftLeg = document.createElementNS(svgNS, 'g');
      leftLeg.setAttribute('class', 'cat-leg-left');
      legs.appendChild(leftLeg);
      const rightLeg = document.createElementNS(svgNS, 'g');
      rightLeg.setAttribute('class', 'cat-leg-right');
      legs.appendChild(rightLeg);
      block(7, 21, 4, 2, p.outline, leftLeg);
      block(8, 21, 2, 1, p.paw, leftLeg);
      block(13, 21, 4, 2, p.outline, rightLeg);
      block(14, 21, 2, 1, p.paw, rightLeg);

      const lids = group('cat-eyelids');
      block(8, 10, 2, 2, p.body, lids);
      block(14, 10, 2, 2, p.body, lids);
    }
  }

  function catSvgHtml(speciesKey) {
    const tmp = document.createElementNS(svgNS, 'svg');
    tmp.setAttribute('viewBox', '0 0 24 24');
    tmp.setAttribute('shape-rendering', 'crispEdges');
    renderCatSprite(tmp, speciesKey, { animated: false });
    return tmp.outerHTML;
  }

  // ==================== Tab Switching ====================
  function activateTab(tabName) {
    document.querySelectorAll('.vc-tab').forEach((btn) => {
      const on = btn.dataset.tab === tabName;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', String(on));
    });
    document.querySelectorAll('.vc-panel').forEach((panel) => {
      const on = panel.id === 'panel-' + tabName;
      panel.hidden = !on;
      panel.classList.toggle('active', on);
    });
  }

  document.querySelectorAll('.vc-tab').forEach((btn) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
  });
  $('open-shop-shortcut')?.addEventListener('click', () => activateTab('shop'));

  // ==================== Sync Helpers & Coin Display ====================
  function currentBalance() {
    if (serverState && Number.isFinite(Number(serverState.fish_coins))) return Number(serverState.fish_coins);
    if (bondState && Number.isFinite(Number(bondState.fish_coins))) return Number(bondState.fish_coins);
    if (Meow.user && Number.isFinite(Number(Meow.user.fish_coins))) return Number(Meow.user.fish_coins);
    return null;
  }

  function updateStoredUserCoins(coins) {
    if (!Number.isFinite(Number(coins)) || !Meow.user) return;
    Meow.user.fish_coins = Number(coins);
    try {
      const store = localStorage.getItem('ilm_token') ? localStorage : sessionStorage;
      store.setItem('ilm_user', JSON.stringify(Meow.user));
    } catch {}
  }

  function applyServerState(next) {
    if (!next) return;
    serverState = next;
    serverSyncAvailable = true;
    lastSyncAt = Date.now();
    $('vc-sync-banner').hidden = true;
    updateStoredUserCoins(next.fish_coins);

    // Sync active pet into local room state while keeping memories/diary intact
    const activePet = (next.pets || []).find((p) => p.is_active) || (next.pets || [])[0];
    if (activePet) {
      state.cat = activePet.species_key;
      state.name = activePet.name;
      state.accessory = activePet.accessory || 'none';
      state.hunger = activePet.hunger;
      state.happiness = activePet.happiness;
      state.energy = activePet.energy;
      state.xp = activePet.xp || 0;
      state.level = activePet.level || 1;
      state.mood = activePet.mood || state.mood;
    }

    render();
    renderHubSections();
  }

  function announceUnlockedAchievements(list) {
    if (!Array.isArray(list) || !list.length) return;
    list.forEach((ach, idx) => {
      setTimeout(() => {
        Meow.toast(`${ach.icon} Achievement unlocked: ${ach.name} (+${ach.reward} 🐟)`);
        if (idx === 0) Meow.confettiBurst();
      }, idx * 1400);
    });
  }

  async function loadServerProgression() {
    try {
      let data = await Meow.api('/api/virtual-cat/state');
      // One-time non-destructive migration of existing localStorage Mochi save
      if (!localStorage.getItem(migratedKey)) {
        const raw = localStorage.getItem(userKey);
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (parsed && (parsed.name || parsed.cat || parsed.level > 1 || parsed.accessory !== 'none')) {
              data = await Meow.api('/api/virtual-cat/migrate', {
                method: 'POST',
                body: {
                  name: parsed.name,
                  cat: parsed.cat,
                  accessory: parsed.accessory,
                  hunger: parsed.hunger,
                  happiness: parsed.happiness,
                  energy: parsed.energy,
                  level: parsed.level,
                },
              });
            }
          } catch {}
        }
        localStorage.setItem(migratedKey, '1');
      }
      applyServerState(data);
    } catch (err) {
      serverSyncAvailable = false;
      $('vc-sync-banner').hidden = false;
      renderHubSections();
    }
  }

  // ==================== Render Summary, Collection, Shop, Quests, Achievements, Streak ====================
  function renderSummaryStrip() {
    const coins = currentBalance();
    const coinsText = coins === null ? '—' : coins.toLocaleString();
    $('vc-balance-top').textContent = coinsText;
    $('shop-balance-val').textContent = coinsText;
    if ($('fish-coins-count') && coins !== null) $('fish-coins-count').textContent = coins.toLocaleString();

    const streak = serverState?.streak;
    const days = Number(streak?.current_streak) || 0;
    $('vc-streak-top').textContent = days + (days === 1 ? ' day' : ' days');
    $('vc-bond-lvl-top').textContent = 'Bond Lv. ' + (Number(streak?.bonding_level) || 1);
    const ownedCount = serverState?.pets?.length || 1;
    $('vc-owned-top').textContent = ownedCount + (ownedCount === 1 ? ' cat owned' : ' cats owned');

    // Tab badges for claimable quests & milestones
    const claimableQuests = (serverState?.quests?.items || []).filter((q) => q.claimable).length;
    const qBadge = $('vc-quests-badge');
    if (qBadge) {
      qBadge.hidden = claimableQuests === 0;
      qBadge.textContent = String(claimableQuests);
    }
    const claimableMilestones = (serverState?.streak?.milestones || []).filter((m) => m.claimable).length;
    const sBadge = $('vc-streak-badge');
    if (sBadge) {
      sBadge.hidden = claimableMilestones === 0;
      sBadge.textContent = String(claimableMilestones);
    }
  }

  function renderOwnedCollectionSwitcher() {
    const wrap = $('owned-cat-choices');
    if (!wrap) return;
    const pets = serverState?.pets?.length
      ? serverState.pets
      : [{ species_key: state.cat || 'black', name: state.name || 'Mochi', level: state.level || 1, is_active: true }];

    wrap.innerHTML = pets.map((petRow) => {
      const selected = petRow.species_key === state.cat;
      return `
        <button type="button" class="owned-cat-btn ${selected ? 'selected' : ''}" data-owned-cat="${Meow.escapeHtml(petRow.species_key)}">
          ${catSvgHtml(petRow.species_key)}
          <b>${Meow.escapeHtml(petRow.name || 'Mochi')}</b>
          <small>Lv. ${Number(petRow.level) || 1}</small>
        </button>
      `;
    }).join('');

    wrap.querySelectorAll('[data-owned-cat]').forEach((btn) => {
      btn.addEventListener('click', () => switchOwnedCat(btn.dataset.ownedCat));
    });
  }

  async function switchOwnedCat(speciesKey) {
    if (speciesKey === state.cat) return;
    if (!serverSyncAvailable) {
      state.cat = speciesKey;
      render();
      renderHubSections();
      return;
    }
    try {
      const updated = await Meow.api('/api/virtual-cat/pets/active', {
        method: 'POST',
        body: { species_key: speciesKey },
      });
      applyServerState(updated);
      message(`${state.name} hopped into the room!`, 'HAPPY');
      playSound('arrive');
      heart();
      if (window.ilmTrack) window.ilmTrack('mochi', 'cat_style_selected', { item: speciesKey });
    } catch (err) {
      Meow.toast(err.message);
    }
  }

  function renderPetShop() {
    const grid = $('vc-shop-grid');
    if (!grid) return;
    const items = serverState?.shop || FALLBACK_SHOP;

    grid.innerHTML = items.map((item) => {
      const statusLabel = item.active ? 'Active' : (item.owned ? 'Owned' : item.badge);
      const priceLabel = item.price === 0 ? 'FREE' : `🐟 ${item.price.toLocaleString()}`;
      const actionBtn = item.active
        ? `<button type="button" class="btn btn-ghost" data-shop-action="room" data-species="${item.key}">In Room ✓</button>`
        : item.owned
          ? `<button type="button" class="btn btn-primary" data-shop-action="switch" data-species="${item.key}">Switch</button>`
          : `<button type="button" class="btn btn-primary" data-shop-action="preview" data-species="${item.key}">Preview &amp; Adopt</button>`;

      return `
        <article class="vc-shop-card ${item.owned ? 'is-owned' : ''} ${item.active ? 'is-active' : ''}">
          <div class="vc-shop-top">
            <span class="vc-shop-badge">${Meow.escapeHtml(statusLabel)}</span>
            <span aria-hidden="true">${item.emoji}</span>
          </div>
          <div class="vc-shop-stage" data-shop-action="preview" data-species="${item.key}" role="button" tabindex="0" aria-label="Preview ${Meow.escapeHtml(item.name)}">
            ${catSvgHtml(item.key)}
          </div>
          <h3 class="vc-shop-name">${Meow.escapeHtml(item.name)}</h3>
          <p class="vc-shop-tagline">${Meow.escapeHtml(item.tagline)}</p>
          <div class="vc-shop-price-row">
            <span class="vc-price-tag ${item.price === 0 ? 'free' : ''}">${priceLabel}</span>
          </div>
          <div class="vc-shop-actions">${actionBtn}</div>
        </article>
      `;
    }).join('');

    grid.querySelectorAll('[data-shop-action]').forEach((el) => {
      const trigger = () => {
        const action = el.dataset.shopAction;
        const species = el.dataset.species;
        if (action === 'preview') openShopPreview(species);
        else if (action === 'switch') {
          switchOwnedCat(species).then(() => activateTab('room'));
        } else if (action === 'room') {
          activateTab('room');
        }
      };
      el.addEventListener('click', trigger);
      if (el.tagName !== 'BUTTON') {
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            trigger();
          }
        });
      }
    });
  }

  function closeShopPreview() {
    previewSpeciesKey = null;
    $('vc-preview-modal')?.classList.remove('open');
  }

  function openShopPreview(speciesKey) {
    const items = serverState?.shop || FALLBACK_SHOP;
    const item = items.find((i) => i.key === speciesKey);
    if (!item) return;
    previewSpeciesKey = speciesKey;
    const coins = currentBalance();
    const canAfford = coins !== null && coins >= item.price;

    const card = $('vc-preview-card');
    card.innerHTML = `
      <button type="button" class="vc-modal-close" id="vc-preview-close" aria-label="Close preview">✕</button>
      <span class="vc-shop-badge">${Meow.escapeHtml(item.owned ? 'In your collection' : item.badge)}</span>
      <div class="vc-preview-room">${catSvgHtml(item.key)}</div>
      <h3 class="vc-modal-title">${Meow.escapeHtml(item.name)}</h3>
      <p class="vc-section-sub" style="margin:0 auto;">${Meow.escapeHtml(item.tagline)}</p>
      <div class="vc-modal-balance">
        <span>Price: <b>${item.price === 0 ? 'Free' : '🐟 ' + item.price.toLocaleString()}</b></span>
        <span>Balance: <b>🐟 ${coins === null ? '—' : coins.toLocaleString()}</b></span>
      </div>
      <div class="vc-modal-actions">
        <button type="button" class="btn btn-ghost" id="vc-preview-cancel">Close</button>
        ${item.owned
          ? `<button type="button" class="btn btn-primary" id="vc-preview-confirm">${item.active ? 'Visit in Room' : 'Switch to Cat'}</button>`
          : `<button type="button" class="btn btn-primary" id="vc-preview-confirm" ${(!serverSyncAvailable || !canAfford) ? 'disabled' : ''}>${
              !serverSyncAvailable
                ? 'Backend update needed'
                : (canAfford ? `Adopt · 🐟 ${item.price.toLocaleString()}` : `Need ${(item.price - (coins || 0)).toLocaleString()} more 🐟`)
            }</button>`}
      </div>
    `;

    card.querySelector('#vc-preview-close').addEventListener('click', closeShopPreview);
    card.querySelector('#vc-preview-cancel').addEventListener('click', closeShopPreview);
    card.querySelector('#vc-preview-confirm').addEventListener('click', async () => {
      if (item.owned) {
        closeShopPreview();
        if (!item.active) await switchOwnedCat(item.key);
        activateTab('room');
        return;
      }
      await confirmPurchasePet(item);
    });

    $('vc-preview-modal').classList.add('open');
  }

  async function confirmPurchasePet(item) {
    if (!serverSyncAvailable) {
      Meow.toast('Server sync required to adopt pets with Fish Coins.');
      return;
    }
    const btn = $('vc-preview-confirm');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Adopting…';
    }
    try {
      const result = await Meow.api('/api/virtual-cat/shop/purchase', {
        method: 'POST',
        body: { species_key: item.key },
      });
      applyServerState(result.state);
      closeShopPreview();
      activateTab('room');
      playSound('arrive');
      heart();
      Meow.confettiBurst();
      Meow.toast(`Welcome home, ${item.name}! 🐾`);
      announceUnlockedAchievements(result.newly_unlocked);
    } catch (err) {
      Meow.toast(err.message);
      if (btn) {
        btn.disabled = false;
        btn.textContent = `Adopt · 🐟 ${item.price.toLocaleString()}`;
      }
    }
  }

  $('vc-preview-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'vc-preview-modal') closeShopPreview();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('vc-preview-modal')?.classList.contains('open')) {
      closeShopPreview();
    }
  });

  // Cross-device live sync: when returning to this browser tab or Android app,
  // refresh server state so Fish Coins, owned cats, quests, and streaks match.
  function refreshCrossDeviceState() {
    if (!serverSyncAvailable || document.hidden) return;
    if (Date.now() - lastSyncAt < 8000) return;
    lastSyncAt = Date.now();
    Meow.api('/api/virtual-cat/state')
      .then((fresh) => applyServerState(fresh))
      .catch(() => {});
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshCrossDeviceState();
  });
  window.addEventListener('focus', refreshCrossDeviceState);

  function renderDailyQuests() {
    const listEl = $('vc-quest-list');
    if (!listEl) return;
    const questData = serverState?.quests;
    const items = questData?.items || FALLBACK_QUESTS;
    const claimedToday = Number(questData?.claimed_today) || 0;
    const totalAvailable = Number(questData?.total_available) || 25;

    $('quests-earned-val').textContent = `${claimedToday} / ${totalAvailable} 🐟`;
    $('quests-date-val').textContent = questData?.date ? `UTC ${questData.date}` : 'Resets daily (UTC)';
    $('quests-overall-bar').style.width = Math.min(100, Math.round((claimedToday / Math.max(1, totalAvailable)) * 100)) + '%';

    listEl.innerHTML = items.map((q) => {
      const pct = Math.min(100, Math.round((q.progress / Math.max(1, q.target)) * 100));
      let btnHtml;
      if (q.claimed) {
        btnHtml = `<button type="button" class="vc-quest-btn claimed" disabled>Claimed ✓</button>`;
      } else if (q.claimable && serverSyncAvailable) {
        btnHtml = `<button type="button" class="vc-quest-btn claim" data-claim-quest="${Meow.escapeHtml(q.key)}">Claim +${q.reward} 🐟</button>`;
      } else {
        btnHtml = `<button type="button" class="vc-quest-btn pending" disabled>+${q.reward} 🐟</button>`;
      }
      return `
        <article class="vc-quest-row ${q.claimable ? 'is-claimable' : ''} ${q.claimed ? 'is-claimed' : ''}">
          <div class="vc-quest-icon" aria-hidden="true">${q.icon}</div>
          <div class="vc-quest-main">
            <b>${Meow.escapeHtml(q.title)}</b>
            <small>${Meow.escapeHtml(q.description)}</small>
            <div class="vc-quest-bar-row">
              <div class="vc-progress-track"><div class="vc-progress-fill" style="width:${pct}%"></div></div>
              <span>${q.progress} / ${q.target}</span>
            </div>
          </div>
          ${btnHtml}
        </article>
      `;
    }).join('');

    listEl.querySelectorAll('[data-claim-quest]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.claimQuest;
        btn.disabled = true;
        btn.textContent = 'Claiming…';
        try {
          const res = await Meow.api(`/api/virtual-cat/quests/${encodeURIComponent(key)}/claim`, { method: 'POST' });
          applyServerState(res.state);
          playSound('arrive');
          Meow.toast(`+${res.reward_coins} Fish Coins claimed! 🐟`);
          announceUnlockedAchievements(res.newly_unlocked);
        } catch (err) {
          Meow.toast(err.message);
          renderDailyQuests();
        }
      });
    });
  }

  function renderAchievements() {
    const grid = $('vc-ach-grid');
    if (!grid) return;
    const list = serverState?.achievements || FALLBACK_ACHIEVEMENTS;
    const unlockedCount = list.filter((a) => a.unlocked).length;
    $('ach-count-val').textContent = `${unlockedCount} / ${list.length}`;

    grid.innerHTML = list.map((a) => {
      const pct = Math.min(100, Math.round((a.progress / Math.max(1, a.target)) * 100));
      return `
        <article class="vc-ach-card ${a.unlocked ? 'unlocked' : ''}">
          <div class="vc-ach-badge" aria-hidden="true">${a.icon}</div>
          <div class="vc-ach-info">
            <div class="vc-ach-top">
              <b>${Meow.escapeHtml(a.name)}</b>
              <span class="vc-reward-pill">${a.unlocked ? 'Unlocked ✓' : `+${a.reward} 🐟`}</span>
            </div>
            <p>${Meow.escapeHtml(a.description)}</p>
            <div class="vc-quest-bar-row">
              <div class="vc-progress-track"><div class="vc-progress-fill" style="width:${pct}%"></div></div>
              <span>${a.progress} / ${a.target}</span>
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderStreakSection() {
    const s = serverState?.streak;
    const current = Number(s?.current_streak) || 0;
    const best = Number(s?.best_streak) || 0;
    const bondLvl = Number(s?.bonding_level) || 1;
    const totalInt = Number(s?.total_interactions) || 0;
    const xpInto = Number(s?.bonding_xp_into_level) || 0;
    const xpNext = Number(s?.bonding_xp_for_next) || 100;

    $('streak-current-num').textContent = String(current);
    $('streak-best-num').textContent = best + (best === 1 ? ' day' : ' days');
    $('streak-bond-lvl').textContent = 'Level ' + bondLvl;
    $('streak-total-interactions').textContent = totalInt.toLocaleString();
    $('streak-bond-xp-text').textContent = `${xpInto} / ${xpNext} XP`;
    $('streak-bond-xp-bar').style.width = Math.min(100, Math.round((xpInto / Math.max(1, xpNext)) * 100)) + '%';

    $('streak-headline').textContent = s?.bonded_today
      ? `Bonded today! ${current}-day streak active 💗`
      : (current > 0 ? `Interact today to reach day ${current + 1}! 🐾` : 'Interact with any cat to start your streak!');

    // 28-day calendar
    const calEl = $('vc-calendar-grid');
    if (calEl) {
      const days = s?.calendar || (() => {
        const out = [];
        const nowMs = Date.now();
        for (let i = 27; i >= 0; i--) {
          const d = new Date(nowMs - i * 86_400_000).toISOString().slice(0, 10);
          out.push({ date: d, bonded: false, interactions_count: 0, is_today: i === 0 });
        }
        return out;
      })();

      calEl.innerHTML = days.map((day) => {
        const dayNum = Number(day.date.slice(8, 10));
        return `
          <div class="vc-cal-day ${day.bonded ? 'bonded' : ''} ${day.is_today ? 'is-today' : ''}" title="${Meow.escapeHtml(day.date)}${day.bonded ? ` · ${day.interactions_count} interactions` : ' · No bonding'}">
            <span class="cal-paw" aria-hidden="true">${day.bonded ? '🐾' : '·'}</span>
            <span class="cal-num">${dayNum}</span>
          </div>
        `;
      }).join('');
    }

    // 7 / 14 / 30-day milestone cards
    const msEl = $('vc-milestones-grid');
    if (msEl) {
      const milestones = s?.milestones || FALLBACK_MILESTONES;
      msEl.innerHTML = milestones.map((m) => {
        let btnHtml;
        if (m.claimed) {
          btnHtml = `<button type="button" class="vc-quest-btn claimed" disabled>Claimed ✓</button>`;
        } else if (m.claimable && serverSyncAvailable) {
          btnHtml = `<button type="button" class="vc-quest-btn claim" data-claim-milestone="${m.days}">Claim +${m.reward} 🐟</button>`;
        } else {
          const rem = Math.max(0, m.days - Math.max(current, best));
          btnHtml = `<button type="button" class="vc-quest-btn pending" disabled>${rem > 0 ? `${rem}d left` : 'Locked'}</button>`;
        }
        return `
          <article class="vc-milestone-card ${m.claimable ? 'claimable' : ''} ${m.claimed ? 'claimed' : ''}">
            <span class="ms-icon" aria-hidden="true">${m.icon}</span>
            <b>${Meow.escapeHtml(m.label)}</b>
            <span class="ms-reward">+${m.reward} Fish Coins</span>
            ${btnHtml}
          </article>
        `;
      }).join('');

      msEl.querySelectorAll('[data-claim-milestone]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const days = Number(btn.dataset.claimMilestone);
          btn.disabled = true;
          btn.textContent = 'Claiming…';
          try {
            const res = await Meow.api(`/api/virtual-cat/streaks/milestones/${days}/claim`, { method: 'POST' });
            applyServerState(res.state);
            playSound('arrive');
            Meow.confettiBurst();
            Meow.toast(`🎉 ${days}-day milestone! +${res.reward_coins} Fish Coins!`);
            announceUnlockedAchievements(res.newly_unlocked);
          } catch (err) {
            Meow.toast(err.message);
            renderStreakSection();
          }
        });
      });
    }
  }

  function renderHubSections() {
    renderSummaryStrip();
    renderOwnedCollectionSwitcher();
    renderPetShop();
    renderDailyQuests();
    renderAchievements();
    renderStreakSection();
  }

  async function syncServerInteraction(action) {
    if (!serverSyncAvailable) return;
    try {
      const res = await Meow.api('/api/virtual-cat/interact', {
        method: 'POST',
        body: { action, species_key: state.cat },
      });
      applyServerState(res.state);
      if (res.streak_incremented) {
        Meow.toast(`🔥 Daily bonding streak: Day ${res.state.streak.current_streak}!`);
      }
      announceUnlockedAchievements(res.newly_unlocked);
    } catch {
      /* non-fatal: local room interaction already responded smoothly */
    }
  }

  // ==================== Existing Pawprint Bond (Preserved) ====================
  function bondTier(days) {
    if (days >= 30) return 'Forever Family';
    if (days >= 14) return 'Best Buddies';
    if (days >= 7) return 'Little Companion';
    if (days >= 3) return 'Familiar Face';
    return 'New Friend';
  }
  function renderBond() {
    if (!bondState) return;
    const days = Number(bondState.current_bond) || 0;
    $('bond-level').textContent = bondTier(days);
    $('bond-count').textContent = days + (days === 1 ? ' day together' : ' days together');
    $('bond-best').textContent = 'Best: ' + (Number(bondState.best_bond) || days) + ' days';
    $('paw-saves-count').textContent = (Number(bondState.paw_saves) || 0) + ' / 3';
    $('fish-coins-count').textContent = Number(bondState.fish_coins) || 0;
    $('bond-meter-fill').style.width = Math.min(100, Math.max(4, (days / 30) * 100)) + '%';
    $('bond-greeting').textContent = bondState.greeting || 'Mochi is happy you are here! 💗';
    $('bond-recovery-actions').hidden = !bondState.pending_recovery;
    $('bond-restore-btn').disabled = Number(bondState.fish_coins) < 100;
    $('bond-restore-btn').textContent = Number(bondState.fish_coins) < 100
      ? '🐟 Need 100 Fish Coins'
      : '💗 Restore for 100 coins';
    renderSummaryStrip();
  }
  async function loadBond() {
    try {
      bondState = await Meow.api('/api/virtual-cat/bond');
      renderBond();
      speak('welcome', true);
      if (bondState.pending_recovery) {
        message(bondState.greeting, 'WORRIED');
        speak('welcome', true);
      } else if (bondState.first_visit || bondState.protected_days) {
        speak('welcome', true);
        message(bondState.greeting, 'HAPPY');
        if (bondState.protected_days) heart();
      }
    } catch (err) {
      $('bond-greeting').textContent = 'Mochi could not check your pawprints just now. ' + err.message;
    }
  }
  $('bond-restore-btn').addEventListener('click', async () => {
    if (!bondState?.pending_recovery) return;
    if (Number(bondState.fish_coins) < 100) {
      $('bond-greeting').textContent = 'You need 100 Fish Coins to bring your pawprints back. Play a game or finish quests to earn more! 🐟';
      return;
    }
    if (!window.confirm('Spend 100 Fish Coins to restore your Pawprint Bond?')) return;
    const button = $('bond-restore-btn');
    button.disabled = true;
    try {
      bondState = await Meow.api('/api/virtual-cat/bond/restore', { method: 'POST' });
      if (window.ilmTrack) window.ilmTrack('mochi', 'pawprint_bond_restored');
      renderBond();
      if (serverSyncAvailable) loadServerProgression();
      message(bondState.greeting, 'LOVED');
      heart();
      speak('welcome', true);
      playSound('arrive');
    } catch (err) {
      $('bond-greeting').textContent = err.message;
      button.disabled = false;
    }
  });
  $('bond-restart-btn').addEventListener('click', async () => {
    if (!window.confirm('Start a new Pawprint Bond? Your cats, level, accessories and all permanent progress will stay safe.')) return;
    const button = $('bond-restart-btn');
    button.disabled = true;
    try {
      bondState = await Meow.api('/api/virtual-cat/bond/start-fresh', { method: 'POST' });
      if (window.ilmTrack) window.ilmTrack('mochi', 'pawprint_bond_restarted');
      renderBond();
      message(bondState.greeting, 'CURIOUS');
    } catch (err) {
      $('bond-greeting').textContent = err.message;
      button.disabled = false;
    }
  });

  // ==================== Sound Engine (Preserved) ====================
  const pet = $('pixel-pet');
  const room = $('pixel-room');
  let soundEnabled = true;
  let audioContext = null;
  let noiseBuffer = null;
  let masterGain = null;

  function getAudio() {
    if (!soundEnabled) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioContext) {
      audioContext = new AC();
      masterGain = audioContext.createGain();
      masterGain.gain.value = 1.9;
      const limiter = audioContext.createDynamicsCompressor();
      limiter.threshold.value = -8;
      limiter.knee.value = 12;
      limiter.ratio.value = 5;
      masterGain.connect(limiter);
      limiter.connect(audioContext.destination);
    }
    if (audioContext.state === 'suspended') audioContext.resume();
    if (!noiseBuffer) {
      noiseBuffer = audioContext.createBuffer(1, audioContext.sampleRate, audioContext.sampleRate);
      const d = noiseBuffer.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return audioContext;
  }
  function tone(freq, delay, duration, wave = 'sine', volume = 0.025, endFreq = freq) {
    const ctx = getAudio();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = wave;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), t + duration);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(volume, t + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    o.connect(g);
    g.connect(masterGain || ctx.destination);
    o.start(t);
    o.stop(t + duration + 0.03);
  }
  function purrSound() {
    const ctx = getAudio();
    if (!ctx) return;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    s.buffer = noiseBuffer;
    s.loop = true;
    f.type = 'lowpass';
    f.frequency.value = 180;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.045, t + 0.12);
    for (let n = 0.18; n < 1.35; n += 0.22) {
      g.gain.setValueAtTime(0.045, t + n);
      g.gain.linearRampToValueAtTime(0.018, t + n + 0.09);
      g.gain.linearRampToValueAtTime(0.045, t + n + 0.18);
    }
    g.gain.linearRampToValueAtTime(0.0001, t + 1.55);
    s.connect(f);
    f.connect(g);
    g.connect(masterGain || ctx.destination);
    s.start(t);
    s.stop(t + 1.6);
    tone(42, 0, 1.45, 'sine', 0.018, 38);
  }
  function playSound(kind) {
    if (!getAudio()) return;
    if (kind === 'pet') { purrSound(); tone(520, 0.04, 0.18, 'sine', 0.012, 680); }
    if (kind === 'feed') { tone(680, 0, 0.12, 'triangle', 0.025, 820); tone(920, 0.13, 0.18, 'sine', 0.018, 620); tone(380, 0.32, 0.12, 'triangle', 0.012, 300); }
    if (kind === 'play') { tone(520, 0, 0.12, 'triangle', 0.025, 880); tone(740, 0.12, 0.14, 'sine', 0.02, 1040); tone(980, 0.26, 0.2, 'sine', 0.018, 620); }
    if (kind === 'sleep') { tone(440, 0, 0.35, 'sine', 0.018, 330); tone(330, 0.28, 0.5, 'sine', 0.014, 220); purrSound(); }
    if (kind === 'walk') { tone(125, 0, 0.045, 'sine', 0.009, 95); tone(145, 0.11, 0.045, 'sine', 0.008, 105); }
    if (kind === 'arrive') { tone(620, 0, 0.16, 'sine', 0.02, 820); tone(820, 0.15, 0.22, 'sine', 0.018, 980); }
    if (kind === 'scratch') { tone(170, 0, 0.24, 'triangle', 0.025, 110); tone(210, 0.22, 0.2, 'triangle', 0.022, 140); purrSound(); }
    if (kind === 'fish') { tone(760, 0, 0.16, 'sine', 0.025, 980); tone(1040, 0.16, 0.2, 'sine', 0.02, 760); }
    if (kind === 'yarn') { tone(460, 0, 0.1, 'triangle', 0.026, 720); tone(880, 0.1, 0.16, 'sine', 0.022, 540); }
    if (kind === 'water') { tone(620, 0, 0.3, 'sine', 0.018, 500); tone(740, 0.2, 0.3, 'sine', 0.015, 620); }
  }
  const soundButton = $('sound-toggle');
  soundButton?.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    soundButton.textContent = soundEnabled ? '🔊 Sound on' : '🔇 Sound off';
    soundButton.setAttribute('aria-pressed', String(soundEnabled));
    if (window.ilmTrack) window.ilmTrack('mochi', soundEnabled ? 'sound_enabled' : 'sound_disabled');
    if (soundEnabled) playSound('arrive');
  });

  // ==================== Room Rendering & Care Interactions ====================
  function drawCat() {
    renderCatSprite($('cat-sprite'), state.cat, { animated: true });
  }
  function save() {
    localStorage.setItem(userKey, JSON.stringify(state));
  }
  function render() {
    if (document.activeElement !== $('cat-name')) $('cat-name').value = state.name;
    $('room-title-label').textContent = `🏡 ${(state.name || 'MOCHI').toUpperCase()}'S ROOM`;
    $('hunger-value').textContent = state.hunger + '%';
    $('happy-value').textContent = state.happiness + '%';
    $('energy-value').textContent = state.energy + '%';
    $('hunger-bar').style.width = state.hunger + '%';
    $('happy-bar').style.width = state.happiness + '%';
    $('energy-bar').style.width = state.energy + '%';
    $('mood-label').textContent = 'MOOD: ' + state.mood;
    $('cat-level').textContent = 'Level ' + state.level;
    const xpLabel = $('cat-xp-label');
    if (xpLabel) xpLabel.textContent = serverSyncAvailable ? `(${(Number(state.xp) || 0) % 50}/50 XP)` : '';
    document.querySelectorAll('.accessory-choice').forEach((b) => {
      b.classList.toggle('selected', b.dataset.accessory === state.accessory);
    });
    $('pixel-accessory').className = 'pixel-accessory ' + (state.accessory === 'none' ? '' : state.accessory);
    drawCat();
    save();
  }
  function message(t, mood) {
    $('action-message').textContent = t;
    if (mood) {
      state.mood = mood;
      $('mood-label').textContent = 'MOOD: ' + mood;
    }
    save();
  }
  function heart() {
    pet.classList.add('show-heart');
    setTimeout(() => pet.classList.remove('show-heart'), 850);
  }

  const speechLines = {
    welcome: ["YAYYY! YOU'RE BACK!! 💗", 'MY HOOMAN!! 🥺', 'I SAVED YOU A PURR!', 'BEST DAY EVER!!'],
    feed: ['NOM NOM NOM! 🐟', 'TASTY TASTY!', 'MY FAVOURITE!', 'ONE MORE BITE? 🥺'],
    play: ['CATCH ME IF YOU CAN!', 'WHEEEEE!!', 'THAT WAS SO FUN!', 'AGAIN AGAIN!!'],
    pet: ['hehe... more pets pls', 'PURRRR... 💗', "THAT'S THE SPOT!", 'I LOVE THIS!'],
    sleep: ['five more minutes... zZ', 'tiny nap time...', "don't let the bugs bite 🌙"],
    room: ['I FOUND A THING!', 'LOOK WHAT I CAN DO!', 'DID YOU SEE THAT?!', 'teehee 🐾'],
    idle: ['psst... i love you 🥺', 'are you looking at me?', 'mrrp?', 'you smell like snacks', 'i am very smol', 'boop my nose!'],
  };
  let speechTimer = null;
  let lastSpeech = '';
  let lastIdleSpeech = 0;

  function speak(kind = 'idle', force = false) {
    const bubble = $('pixel-speech');
    if (!bubble) return;
    if (!force && Math.random() > (kind === 'idle' ? 0.34 : 0.58)) return;
    const choices = speechLines[kind] || speechLines.idle;
    let line = choices[Math.floor(Math.random() * choices.length)];
    if (choices.length > 1 && line === lastSpeech) {
      line = choices[(choices.indexOf(line) + 1 + Math.floor(Math.random() * (choices.length - 1))) % choices.length];
    }
    lastSpeech = line;
    bubble.textContent = line;
    bubble.classList.remove('show');
    void bubble.offsetWidth;
    bubble.classList.add('show');
    clearTimeout(speechTimer);
    speechTimer = setTimeout(() => bubble.classList.remove('show'), 2500);
  }

  let reactionTimer;
  function react(symbol, kind = '') {
    const bubble = $('cat-reaction');
    if (!bubble) return;
    bubble.textContent = symbol;
    bubble.className = 'cat-reaction ' + kind + ' visible';
    clearTimeout(reactionTimer);
    reactionTimer = setTimeout(() => bubble.classList.remove('visible'), 1100);
  }
  function walkTo(pct) {
    const old = parseFloat(pet.style.left) || state.x || 50;
    const next = Math.max(12, Math.min(88, pct));
    pet.classList.toggle('faces-left', next < old);
    pet.classList.add('walking');
    pet.classList.remove('sleeping');
    pet.style.left = next + '%';
    state.x = next;
    clearTimeout(pet.walkTimer);
    pet.walkTimer = setTimeout(() => pet.classList.remove('walking'), 720);
    save();
  }

  let nameSaveTimer = null;
  $('cat-name').addEventListener('input', (e) => {
    state.name = e.target.value.slice(0, 18);
    $('room-title-label').textContent = `🏡 ${(state.name || 'MOCHI').toUpperCase()}'S ROOM`;
    save();
    clearTimeout(nameSaveTimer);
    const trimmed = state.name.trim();
    if (serverSyncAvailable && trimmed) {
      nameSaveTimer = setTimeout(async () => {
        try {
          const updated = await Meow.api(`/api/virtual-cat/pets/${encodeURIComponent(state.cat)}`, {
            method: 'PATCH',
            body: { name: trimmed },
          });
          applyServerState(updated);
        } catch {}
      }, 650);
    }
  });

  document.querySelectorAll('.accessory-choice').forEach((b) => {
    b.addEventListener('click', async () => {
      state.accessory = b.dataset.accessory;
      render();
      message('Looking stylish, ' + state.name + '!', 'HAPPY');
      heart();
      if (window.ilmTrack) window.ilmTrack('mochi', 'accessory_selected', { item: b.dataset.accessory });
      if (serverSyncAvailable) {
        try {
          const updated = await Meow.api(`/api/virtual-cat/pets/${encodeURIComponent(state.cat)}`, {
            method: 'PATCH',
            body: { accessory: state.accessory },
          });
          applyServerState(updated);
        } catch {}
      }
    });
  });

  document.querySelectorAll('[data-action]').forEach((b) => {
    b.addEventListener('click', () => {
      pet.classList.remove('sleeping');
      const action = b.dataset.action;
      switch (action) {
        case 'feed':
          speak('feed');
          state.hunger = Math.min(100, state.hunger + 22);
          state.happiness = Math.min(100, state.happiness + 4);
          message(state.name + ' is excited for dinner!', 'HAPPY');
          react('🐟', 'fish');
          playSound('feed');
          pet.classList.add('excited');
          setTimeout(() => pet.classList.remove('excited'), 850);
          break;
        case 'play':
          if (state.energy < 15) {
            message(state.name + ' is too sleepy to play. Let them rest!', 'SLEEPY');
            break;
          }
          speak('play');
          state.happiness = Math.min(100, state.happiness + 18);
          state.energy = Math.max(0, state.energy - 14);
          state.hunger = Math.max(0, state.hunger - 7);
          message(state.name + ' is chasing the yarn!', 'PLAYFUL');
          react('🧶', 'yarn');
          playSound('play');
          pet.classList.add('excited');
          setTimeout(() => pet.classList.remove('excited'), 900);
          walkTo(25 + Math.random() * 50);
          break;
        case 'pet':
          speak('pet');
          state.happiness = Math.min(100, state.happiness + 10);
          message(state.name + ' is purring.', 'LOVED');
          heart();
          react('♪', 'purr');
          playSound('pet');
          pet.classList.add('purring');
          setTimeout(() => pet.classList.remove('purring'), 1600);
          break;
        case 'sleep':
          speak('sleep');
          state.energy = Math.min(100, state.energy + 28);
          walkTo(84);
          pet.classList.add('sleeping');
          message(state.name + ' curled up in the cozy bed.', 'SLEEPY');
          react('Z z z', 'sleep');
          playSound('sleep');
          break;
      }
      if (!serverSyncAvailable) {
        state.level = Math.max(state.level, 1 + Math.floor((state.happiness + state.hunger + state.energy) / 150));
      }
      render();
      syncServerInteraction(action);
      if (window.ilmTrack) window.ilmTrack('mochi', 'care_action', { item: action });
    });
  });

  function moveTo(clientX) {
    const rect = room.getBoundingClientRect();
    const pct = Math.max(12, Math.min(88, ((clientX - rect.left) / rect.width) * 100));
    walkTo(pct);
    message(state.name + ' came over to say hello!', 'CURIOUS');
    playSound('arrive');
  }

  function roomInteractionSpec(key) {
    const n = state.name || 'Mochi';
    return {
      scratch: { x: 87, emoji: '🐾', text: n + ' sharpened those tiny claws!', mood: 'PLAYFUL', sound: 'scratch', happy: 12, energy: -3 },
      fish: { x: 76, emoji: '🐠', text: n + ' is mesmerised by the fishies!', mood: 'CURIOUS', sound: 'fish', happy: 8, energy: -2 },
      butterfly: { x: 23, emoji: '🦋', text: n + ' watched a butterfly flutter by!', mood: 'EXCITED', sound: 'play', happy: 12, energy: -4 },
      yarn: { x: 61, emoji: '🧶', text: n + ' pounced on the yarn ball!', mood: 'PLAYFUL', sound: 'yarn', happy: 14, energy: -7 },
      water: { x: 23, emoji: '💧', text: n + ' had a refreshing drink!', mood: 'REFRESHED', sound: 'water', happy: 4, energy: 3 },
    }[key];
  }

  room.querySelectorAll('[data-interact]').forEach((object) => {
    object.addEventListener('click', (e) => {
      e.stopPropagation();
      const item = roomInteractionSpec(object.dataset.interact);
      if (!item) return;
      walkTo(item.x);
      state.happiness = Math.max(0, Math.min(100, state.happiness + item.happy));
      state.energy = Math.max(0, Math.min(100, state.energy + item.energy));
      message(item.text, item.mood);
      speak('room');
      react(item.emoji, object.dataset.interact);
      playSound(item.sound);
      heart();
      render();
      syncServerInteraction('room');
      if (window.ilmTrack) window.ilmTrack('mochi', 'room_interaction', { item: object.dataset.interact });
    });
  });

  room.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    moveTo(e.clientX);
  });

  pet.addEventListener('click', (e) => {
    e.stopPropagation();
    state.happiness = Math.min(100, state.happiness + 5);
    heart();
    react('♥', 'purr');
    message(state.name + ' says meow!', 'LOVED');
    playSound('pet');
    pet.classList.add('purring');
    setTimeout(() => pet.classList.remove('purring'), 1600);
    render();
    syncServerInteraction('pet');
    if (window.ilmTrack) window.ilmTrack('mochi', 'pet_cat');
  });
  pet.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      pet.click();
    }
  });

  pet.style.left = state.x + '%';
  render();
  renderHubSections();
  loadBond();
  loadServerProgression();

  // Gentle idle wandering
  let direction = 1;
  setInterval(() => {
    if (document.hidden || pet.classList.contains('sleeping') || pet.classList.contains('walking')) return;
    const x = parseFloat(pet.style.left) || 50;
    if (x > 82) direction = -1;
    if (x < 18) direction = 1;
    walkTo(x + direction * 4);
    if (Date.now() - lastIdleSpeech > 45000 && Math.random() < 0.22) {
      speak('idle', true);
      lastIdleSpeech = Date.now();
    }
  }, 4200);

  // ==================== Mochi Memories, Mini-Games & Tricks (Preserved) ====================
  state.activityCounts = state.activityCounts || {};
  state.treatCounts = state.treatCounts || {};
  state.tricks = Array.isArray(state.tricks) ? state.tricks : [];
  state.diary = Array.isArray(state.diary) ? state.diary : [];
  state.milestones = state.milestones || {};
  state.playSessions = Number(state.playSessions) || 0;
  state.lastPlayAt = state.lastPlayAt || '';
  let hideSeekActive = false;
  let butterflyGameActive = false;
  let mischiefBusy = false;

  function diaryNote(note) {
    state.diary.unshift({ note, at: new Date().toISOString() });
    state.diary = state.diary.slice(0, 8);
    save();
    renderMochiMemories();
  }
  function unlockMilestone(key, note) {
    if (state.milestones[key]) return;
    state.milestones[key] = true;
    diaryNote('🏅 ' + note);
    speak('room', true);
  }
  function rememberActivity(activity) {
    state.activityCounts[activity] = (Number(state.activityCounts[activity]) || 0) + 1;
    if (activity === 'play') {
      state.playSessions++;
      state.lastPlayAt = new Date().toISOString();
      if (state.playSessions === 1) unlockMilestone('first_play', 'Your first play session together!');
      if (state.playSessions === 5) unlockMilestone('five_plays', 'Five play sessions! Mochi loves playtime.');
    }
    if (activity === 'pet' && state.activityCounts.pet === 10) unlockMilestone('ten_pets', 'Ten lovely pets shared!');
    save();
    renderMochiMemories();
  }
  function favoriteFrom(counts, labels) {
    const entries = Object.entries(counts || {}).filter(([, n]) => Number(n) > 0).sort((a, b) => b[1] - a[1]);
    return entries.length ? (labels[entries[0][0]] || entries[0][0]) : 'Not yet decided';
  }
  function renderMochiMemories() {
    $('favorite-activity').textContent = favoriteFrom(state.activityCounts, {
      feed: 'Treat time', play: 'Playing', pet: 'Cuddles', sleep: 'Naps', yarn: 'Yarn play', butterfly: 'Butterfly watching',
    });
    $('favorite-treat').textContent = favoriteFrom(state.treatCounts, {
      fish: 'Fish bites 🐟', berry: 'Berry nibbles 🍓', cookie: 'Paw cookies 🍪',
    });
    $('last-play-session').textContent = state.lastPlayAt ? new Date(state.lastPlayAt).toLocaleString() : 'This is the first hello!';
    $('tricks-learned').textContent = state.tricks.length;
    const diary = $('mochi-diary');
    diary.innerHTML = '';
    if (!state.diary.length) {
      const li = document.createElement('li');
      li.textContent = 'Mochi is waiting to make her first memory!';
      diary.appendChild(li);
    }
    state.diary.slice(0, 5).forEach((entry) => {
      const li = document.createElement('li');
      li.textContent = entry.note;
      diary.appendChild(li);
    });
  }

  document.querySelectorAll('[data-action]').forEach((button) => {
    button.addEventListener('click', () => {
      const action = button.dataset.action;
      rememberActivity(action);
      if (action === 'play') diaryNote('🧶 You played together. ' + state.name + ' had the best time!');
      if (action === 'sleep') {
        diaryNote('🌙 ' + state.name + ' curled up for a dreamy nap.');
        let dream = $('mochi-dream');
        if (!dream) {
          dream = document.createElement('span');
          dream.id = 'mochi-dream';
          dream.className = 'dream-bubble';
          pet.appendChild(dream);
        }
        const dreams = ['🧶 yarn mountains', '🐟 a fishy kingdom', '🦋 butterfly clouds', '💗 endless cuddles'];
        dream.textContent = '💭 ' + dreams[Math.floor(Math.random() * dreams.length)];
        setTimeout(() => dream?.remove(), 9000);
      }
    });
  });

  room.querySelectorAll('[data-interact]').forEach((object) => {
    object.addEventListener('click', () => {
      const key = object.dataset.interact;
      if (key === 'yarn' || key === 'butterfly') rememberActivity(key);
      if (key === 'yarn') diaryNote('🧶 ' + state.name + ' pounced on the favourite yarn!');
    });
  });

  document.querySelectorAll('[data-treat]').forEach((button) => {
    button.addEventListener('click', () => {
      const treat = button.dataset.treat;
      state.treatCounts[treat] = (Number(state.treatCounts[treat]) || 0) + 1;
      state.hunger = Math.min(100, state.hunger + ({ fish: 13, berry: 7, cookie: 10 }[treat] || 8));
      state.happiness = Math.min(100, state.happiness + 8);
      const messages = {
        fish: 'NOM! Fish is a classic favourite!',
        berry: 'A berry boop! Sweet and juicy!',
        cookie: 'CRONCH! Paw cookies are delicious!',
      };
      $('treat-status').textContent = messages[treat];
      message(state.name + ' enjoyed a little treat!', 'HAPPY');
      react('♥', 'fish');
      playSound('feed');
      heart();
      if (Object.values(state.treatCounts).reduce((a, b) => a + b, 0) === 1) {
        unlockMilestone('first_treat', 'You shared your first special treat!');
      }
      save();
      render();
      renderMochiMemories();
      syncServerInteraction('treat');
      if (window.ilmTrack) window.ilmTrack('mochi', 'treat_given', { item: treat });
    });
  });

  document.querySelectorAll('[data-trick]').forEach((button) => {
    button.addEventListener('click', () => {
      const trick = button.dataset.trick;
      const labels = { wave: 'wave hello', dance: 'dance', sit: 'sit pretty', highfive: 'give a high-five' };
      if (!state.tricks.includes(trick)) state.tricks.push(trick);
      pet.classList.remove('mochi-trick-wave', 'mochi-trick-dance', 'mochi-trick-sit', 'mochi-trick-highfive');
      pet.classList.add('mochi-trick-' + trick);
      $('trick-status').textContent = state.name + ' learned to ' + labels[trick] + '! ✨';
      message(state.name + ' learned a new trick!', 'PROUD');
      speak('room', true);
      react('✨', 'purr');
      playSound('play');
      diaryNote('✨ ' + state.name + ' learned to ' + labels[trick] + '!');
      if (state.tricks.length === 4) unlockMilestone('all_tricks', 'Learned all four tricks!');
      save();
      renderMochiMemories();
      syncServerInteraction('trick');
      if (window.ilmTrack) window.ilmTrack('mochi', 'trick_practiced', { item: trick });
      setTimeout(() => pet.classList.remove('mochi-trick-' + trick), 2600);
    });
  });

  $('hide-seek-btn').addEventListener('click', () => {
    if (hideSeekActive) return;
    hideSeekActive = true;
    pet.classList.add('mochi-hiding');
    if (window.ilmTrack) window.ilmTrack('mochi', 'hide_seek_started');
    $('game-status').textContent = `🙈 ${state.name} is hiding! Tap somewhere in the room to find them!`;
    speak('room', true);
    diaryNote(`🙈 ${state.name} played hide and seek!`);
    setTimeout(() => {
      if (hideSeekActive) {
        hideSeekActive = false;
        pet.classList.remove('mochi-hiding');
        $('game-status').textContent = `${state.name} peeked out from behind the furniture!`;
      }
    }, 18000);
  });
  room.addEventListener('click', (e) => {
    if (!hideSeekActive || e.target.closest('button')) return;
    hideSeekActive = false;
    pet.classList.remove('mochi-hiding');
    state.happiness = Math.min(100, state.happiness + 8);
    message(`YOU FOUND ${state.name.toUpperCase()}!! Best seeker ever! 💗`, 'EXCITED');
    $('game-status').textContent = '🎉 Found! +8 happiness';
    react('💗', 'purr');
    playSound('arrive');
    heart();
    render();
    syncServerInteraction('play');
    unlockMilestone('first_hide_seek', 'You won your first hide-and-seek game!');
    if (window.ilmTrack) window.ilmTrack('mochi', 'hide_seek_completed');
  });
  $('butterfly-game-btn').addEventListener('click', () => {
    butterflyGameActive = true;
    if (window.ilmTrack) window.ilmTrack('mochi', 'butterfly_game_started');
    const butterfly = room.querySelector('[data-interact="butterfly"]');
    butterfly.style.left = (15 + Math.random() * 65) + '%';
    butterfly.style.top = (12 + Math.random() * 34) + '%';
    $('game-status').textContent = '🦋 Catch the fluttering butterfly! Tap the butterfly in the room!';
    speak('play', true);
  });
  room.querySelector('[data-interact="butterfly"]').addEventListener('click', () => {
    if (!butterflyGameActive) return;
    butterflyGameActive = false;
    state.happiness = Math.min(100, state.happiness + 10);
    $('game-status').textContent = `🦋 Caught it! ${state.name} is delighted (+10 happiness).`;
    diaryNote('🦋 You caught a butterfly together!');
    message(state.name + ' did a tiny happy hop!', 'EXCITED');
    react('🦋', 'yarn');
    playSound('play');
    render();
    syncServerInteraction('play');
    unlockMilestone('first_butterfly', 'You caught your first butterfly together!');
    if (window.ilmTrack) window.ilmTrack('mochi', 'butterfly_game_completed');
  });

  $('photo-mode-btn').addEventListener('click', () => {
    const svg = $('cat-sprite').cloneNode(true);
    svg.setAttribute('x', '36');
    svg.setAttribute('y', '30');
    svg.setAttribute('width', '168');
    svg.setAttribute('height', '168');
    const accessory = state.accessory === 'bow' ? '🎀' : state.accessory === 'cap' ? '🧢' : '';
    const art = '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="270" viewBox="0 0 240 270"><rect width="240" height="270" rx="18" fill="#fff0f5"/><rect x="10" y="10" width="220" height="250" rx="12" fill="#fffaf0" stroke="#d88caf" stroke-width="4"/><text x="120" y="27" text-anchor="middle" font-size="13" fill="#9d5577">MOCHI MOMENT</text>' + svg.outerHTML + '<text x="120" y="224" text-anchor="middle" font-size="18" fill="#70445a">' + String(state.name).replace(/[&<>"]/g, '') + '</text><text x="120" y="246" text-anchor="middle" font-size="12" fill="#b66a89">' + accessory + '  ♡ captured with love ♡</text></svg>';
    const blob = new Blob([art], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mochi-memory.svg';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    $('game-status').textContent = `📸 A snapshot of ${state.name} has been saved!`;
    if (window.ilmTrack) window.ilmTrack('mochi', 'photo_saved');
    diaryNote('📸 You took a picture of ' + state.name + '!');
    unlockMilestone('first_photo', 'You captured your first companion photo!');
  });

  function scheduleMischief() {
    setTimeout(() => {
      if (!document.hidden && !mischiefBusy && !pet.classList.contains('sleeping') && Math.random() < 0.72) {
        mischiefBusy = true;
        const moments = [
          { text: `WHOOPS! ${state.name} tipped the little plant over! 🌱`, line: 'I DID NOT DO THAT. 🙀', action: () => { $('room-plant')?.classList.add('plant-tipped'); } },
          { text: `${state.name} is hiding behind the furniture... peekaboo!`, line: 'you cannot see me hehe', action: () => { pet.classList.add('mochi-hiding'); setTimeout(() => pet.classList.remove('mochi-hiding'), 5000); } },
          { text: `${state.name} dashed after a butterfly! 🦋`, line: 'COME BACK, FLUTTER FRIEND!', action: () => { walkTo(18 + Math.random() * 60); } },
          { text: `${state.name} is pretending to be asleep. Shhh... 😴`, line: 'zZ... definitely awake...', action: () => { pet.classList.add('sleeping'); setTimeout(() => pet.classList.remove('sleeping'), 4500); } },
        ];
        const moment = moments[Math.floor(Math.random() * moments.length)];
        moment.action();
        message(moment.text, 'MISCHIEVOUS');
        speak('room', true);
        diaryNote('😼 ' + moment.text);
        setTimeout(() => {
          $('room-plant')?.classList.remove('plant-tipped');
          mischiefBusy = false;
        }, 5500);
      }
      scheduleMischief();
    }, 90000 + Math.random() * 90000);
  }
  const plant = room.querySelector('.room-plant');
  if (plant) plant.id = 'room-plant';
  renderMochiMemories();
  scheduleMischief();

  // ==================== Cozy Life Day/Night & Opt-In Weather (Preserved) ====================
  const weatherButton = $('weather-enable-btn');
  const weatherStatus = $('weather-status');
  const weatherLayer = $('weather-layer');
  const timeStatus = $('cozy-time-status');

  function updateDayNight() {
    const hour = new Date().getHours();
    let mode;
    let label;
    if (hour >= 6 && hour < 10) { mode = 'dawn'; label = '🌅 Good morning — the world is waking up'; }
    else if (hour >= 10 && hour < 17) { mode = 'day'; label = '☀️ Sunny little daytime'; }
    else if (hour >= 17 && hour < 20) { mode = 'sunset'; label = '🌇 Golden hour with your companion'; }
    else { mode = 'night'; label = '🌙 Cozy night-time — stars are out'; }
    room.dataset.time = mode;
    timeStatus.textContent = label;
    if (mode === 'night' && !pet.classList.contains('sleeping')) room.classList.add('night-cozy');
    else room.classList.remove('night-cozy');
  }
  updateDayNight();
  setInterval(updateDayNight, 60000);

  const weatherLooks = {
    clear: { label: 'sunny', emoji: '☀️', line: 'SUNSHINE!! Let us bask in the warm rays!', className: 'weather-sunny' },
    partly: { label: 'partly cloudy', emoji: '🌤️', line: 'The clouds look like tiny fluffy sheep!', className: 'weather-cloudy' },
    cloudy: { label: 'cloudy', emoji: '☁️', line: 'A perfect day for window watching.', className: 'weather-cloudy' },
    fog: { label: 'foggy', emoji: '🌫️', line: 'The world looks like a mysterious dream...', className: 'weather-fog' },
    rain: { label: 'rainy', emoji: '🌧️', line: 'Rainy window cuddles? Votes YES.', className: 'weather-rain' },
    snow: { label: 'snowy', emoji: '❄️', line: 'SNOWFLAKES!! Time to boop them all!', className: 'weather-snow' },
    storm: { label: 'stormy', emoji: '⛈️', line: 'A little thunder! Staying cozy with you.', className: 'weather-storm' },
  };
  function weatherKind(code) {
    if (code === 0) return 'clear';
    if (code === 1 || code === 2) return 'partly';
    if (code === 3) return 'cloudy';
    if (code === 45 || code === 48) return 'fog';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
    if (code >= 95 && code <= 99) return 'storm';
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
    return 'cloudy';
  }
  weatherButton.addEventListener('click', () => {
    if (!navigator.geolocation) {
      weatherStatus.textContent = 'This browser does not support location. You can still enjoy the day/night cycle!';
      return;
    }
    weatherButton.disabled = true;
    weatherStatus.textContent = 'Asking permission for your local weather…';
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const lat = position.coords.latitude;
          const lon = position.coords.longitude;
          const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(lat) + '&longitude=' + encodeURIComponent(lon) + '&current=temperature_2m,weather_code,is_day&timezone=auto';
          const response = await fetch(url, { headers: { Accept: 'application/json' } });
          if (!response.ok) throw new Error('Weather service unavailable');
          const data = await response.json();
          const kind = weatherKind(Number(data.current?.weather_code));
          const look = weatherLooks[kind];
          Object.keys(weatherLooks).forEach((k) => room.classList.remove(weatherLooks[k].className));
          room.classList.add(look.className);
          weatherLayer.textContent = kind === 'rain' ? '〰　⋰　⋱　〰　⋰　⋱' : kind === 'snow' ? '❄　✦　❄　✧　❄' : '';
          weatherStatus.textContent = look.emoji + ' ' + look.label + ' · ' + Math.round(data.current.temperature_2m) + '°C · live local weather';
          $('weather-enable-btn').textContent = '↻ Refresh weather';
          message(look.line, 'COZY');
          speak('room', true);
        } catch {
          weatherStatus.textContent = 'Could not load weather right now. Please try again later.';
        } finally {
          weatherButton.disabled = false;
        }
      },
      (error) => {
        weatherStatus.textContent = error.code === 1
          ? 'Location permission was declined. No worries — enjoy the day/night cycle.'
          : 'Could not get your location. Try again when you like.';
        weatherButton.disabled = false;
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 15 * 60 * 1000 }
    );
  });
})();
