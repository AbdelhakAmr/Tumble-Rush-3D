import test from 'node:test';
import assert from 'node:assert/strict';
import type { PersistentSave } from './types';
import {
  computeDifficulty,
  createDefaultSave,
  FRIENDS,
  loadSave,
  persistSave,
  purchaseOrSelectFriend,
  purchaseOrSelectSkin,
  purchaseOrSelectTrail,
  SAVE_STORAGE_KEY,
} from './progression';

test('difficulty scales monotonically with checkpoint and stays bounded', () => {
  const d0 = computeDifficulty(0);
  const d3 = computeDifficulty(3);
  const d20 = computeDifficulty(20);

  assert.equal(d0.hazardSpeedMult, 1);
  assert.ok(d3.hazardSpeedMult > d0.hazardSpeedMult);
  assert.ok(d3.bridgeCollapseDelay < d0.bridgeCollapseDelay);
  assert.ok(d20.hazardSpeedMult <= 2.4);
  assert.ok(d20.bridgeCollapseDelay >= 0.24);
});

test('skin and trail purchasing deducts coins and equips item', () => {
  const save = { ...createDefaultSave(), coins: 60 };
  const afterTooExpensive = purchaseOrSelectSkin(save, 'golden_champ');
  assert.equal(afterTooExpensive.selectedSkin, 'crash_dummy');
  assert.equal(afterTooExpensive.coins, 60);

  const afterBuy = purchaseOrSelectSkin(save, 'toy_knight');
  assert.equal(afterBuy.selectedSkin, 'toy_knight');
  assert.equal(afterBuy.coins, 35);
  assert.ok(afterBuy.unlockedSkins.includes('toy_knight'));

  // Selecting already unlocked skin does not charge again
  const backToDummy = purchaseOrSelectSkin(afterBuy, 'crash_dummy');
  assert.equal(backToDummy.selectedSkin, 'crash_dummy');
  assert.equal(backToDummy.coins, 35);

  const afterTrail = purchaseOrSelectTrail(backToDummy, 'rainbow_ribbon');
  assert.equal(afterTrail.selectedTrail, 'rainbow_ribbon');
  assert.equal(afterTrail.coins, 15);
});

test('friends list purchasing deducts coins, unlocks powers, and preserves legacy saves', () => {
  assert.ok(FRIENDS.length >= 6);
  const fresh = createDefaultSave();
  assert.equal(fresh.selectedFriend, 'buddy_bot');
  assert.deepEqual(fresh.unlockedFriends, ['buddy_bot']);

  const blocked = purchaseOrSelectFriend(fresh, 'turbo_fox');
  assert.equal(blocked.selectedFriend, 'buddy_bot');
  assert.equal(blocked.unlockedFriends.includes('turbo_fox'), false);

  const rich = { ...fresh, coins: 90 };
  const bought = purchaseOrSelectFriend(rich, 'turbo_fox');
  assert.equal(bought.selectedFriend, 'turbo_fox');
  assert.equal(bought.coins, 35);
  assert.ok(bought.unlockedFriends.includes('turbo_fox'));

  const reEquipped = purchaseOrSelectFriend(bought, 'buddy_bot');
  assert.equal(reEquipped.selectedFriend, 'buddy_bot');
  assert.equal(reEquipped.coins, 35);

  // Legacy save missing unlockedFriends/selectedFriend defaults safely
  const mem = new Map<string, string>();
  mem.set(SAVE_STORAGE_KEY, JSON.stringify({ coins: 40, selectedSkin: 'crash_dummy' }));
  const legacyLoaded = loadSave({ getItem: (k) => mem.get(k) ?? null });
  assert.equal(legacyLoaded.selectedFriend, 'buddy_bot');
  assert.deepEqual(legacyLoaded.unlockedFriends, ['buddy_bot']);
});

test('save persistence round-trips via storage interface', () => {
  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };

  const custom = {
    ...createDefaultSave(),
    coins: 145,
    bestDistance: 320,
    bestCheckpoints: 4,
    bestWipeoutImpact: 28.4,
    unlockedFriends: ['buddy_bot', 'shield_bear'] as PersistentSave['unlockedFriends'],
    selectedFriend: 'shield_bear' as const,
    muted: true,
  };
  persistSave(custom, mockStorage);
  const loaded = loadSave(mockStorage);
  assert.equal(loaded.coins, 145);
  assert.equal(loaded.bestDistance, 320);
  assert.equal(loaded.bestCheckpoints, 4);
  assert.equal(loaded.bestWipeoutImpact, 28.4);
  assert.equal(loaded.selectedFriend, 'shield_bear');
  assert.ok(loaded.unlockedFriends.includes('shield_bear'));
  assert.equal(loaded.muted, true);
});

test('fresh save starts with 0 coins and blocks buying any paid skin or trail', () => {
  const fresh = createDefaultSave();
  assert.equal(fresh.coins, 0);
  const blockedSkin = purchaseOrSelectSkin(fresh, 'toy_knight');
  assert.equal(blockedSkin.selectedSkin, 'crash_dummy');
  assert.equal(blockedSkin.unlockedSkins.includes('toy_knight'), false);

  const blockedTrail = purchaseOrSelectTrail(fresh, 'rainbow_ribbon');
  assert.equal(blockedTrail.selectedTrail, 'cloud_puffs');
  assert.equal(blockedTrail.unlockedTrails.includes('rainbow_ribbon'), false);
});

