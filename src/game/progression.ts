import type {
  DifficultyProfile,
  FriendDefinition,
  FriendId,
  PersistentSave,
  PowerUpType,
  SkinDefinition,
  SkinId,
  TrailDefinition,
  TrailId,
} from './types';

export const SAVE_STORAGE_KEY = 'tumble_rush_3d_save_v1';

export const SKINS: SkinDefinition[] = [
  {
    id: 'crash_dummy',
    name: 'Crash Dummy',
    subtitle: 'Hazard-yellow stunt tester',
    cost: 0,
    primaryColor: 0xfacc15,
    secondaryColor: 0x1e293b,
    accentColor: 0xf97316,
    visorColor: 0x0f172a,
    swatchHex: '#FACC15',
    accentHex: '#1E293B',
  },
  {
    id: 'toy_knight',
    name: 'Toy Knight',
    subtitle: 'Cobalt plate & crimson crest',
    cost: 25,
    primaryColor: 0x3b82f6,
    secondaryColor: 0xe2e8f0,
    accentColor: 0xef4444,
    visorColor: 0x1e293b,
    swatchHex: '#3B82F6',
    accentHex: '#EF4444',
  },
  {
    id: 'astro_bot',
    name: 'Astro Hopper',
    subtitle: 'Pearl shell & cyan visor',
    cost: 50,
    primaryColor: 0xf8fafc,
    secondaryColor: 0x475569,
    accentColor: 0x06b6d4,
    visorColor: 0x22d3ee,
    swatchHex: '#F8FAFC',
    accentHex: '#06B6D4',
  },
  {
    id: 'ninja_block',
    name: 'Shadow Block',
    subtitle: 'Midnight suit & jade trim',
    cost: 80,
    primaryColor: 0x1e293b,
    secondaryColor: 0x0f172a,
    accentColor: 0x10b981,
    visorColor: 0x34d399,
    swatchHex: '#1E293B',
    accentHex: '#10B981',
  },
  {
    id: 'golden_champ',
    name: 'Gilded Trophy',
    subtitle: 'Brushed championship gold',
    cost: 120,
    primaryColor: 0xf59e0b,
    secondaryColor: 0xfef3c7,
    accentColor: 0xffffff,
    visorColor: 0x78350f,
    swatchHex: '#F59E0B',
    accentHex: '#FEF3C7',
  },
];

export const TRAILS: TrailDefinition[] = [
  {
    id: 'cloud_puffs',
    name: 'Cloud Puffs',
    subtitle: 'Soft white toy-box puffs',
    cost: 0,
    colors: [0xffffff, 0xe2e8f0, 0xcbd5e1],
    swatchHex: '#E2E8F0',
  },
  {
    id: 'rainbow_ribbon',
    name: 'Prism Pop',
    subtitle: 'Vibrant arcade confetti',
    cost: 20,
    colors: [0xef4444, 0xfacc15, 0x22c55e, 0x3b82f6, 0xa855f7],
    swatchHex: '#EC4899',
  },
  {
    id: 'spark_stars',
    name: 'Starburst',
    subtitle: 'Gold & sky kinetic sparks',
    cost: 45,
    colors: [0xfacc15, 0xfef08a, 0x38bdf8],
    swatchHex: '#FACC15',
  },
  {
    id: 'neon_ember',
    name: 'Rocket Ember',
    subtitle: 'Fiery tangerine boost sparks',
    cost: 70,
    colors: [0xf97316, 0xef4444, 0xfde047],
    swatchHex: '#F97316',
  },
];

export const FRIENDS: FriendDefinition[] = [
  {
    id: 'buddy_bot',
    name: 'Buddy-Bot',
    powerTitle: 'Laser Interceptor',
    powerDescription: 'Blocks incoming cannonballs with cyan beams and strikes bosses.',
    cost: 0,
    primaryColor: 0x06b6d4,
    secondaryColor: 0xf8fafc,
    accentColor: 0xfacc15,
    beamColor: 0x38bdf8,
    swatchHex: '#06B6D4',
    accentHex: '#FACC15',
  },
  {
    id: 'shield_bear',
    name: 'Bouncer Bear',
    powerTitle: 'Force-Push & Heavy Slam',
    powerDescription: 'Repels close crates and bosses with shockwaves and ragdoll slams (2 dmg).',
    cost: 30,
    primaryColor: 0xd97706,
    secondaryColor: 0xfef3c7,
    accentColor: 0x10b981,
    beamColor: 0x34d399,
    swatchHex: '#D97706',
    accentHex: '#10B981',
  },
  {
    id: 'turbo_fox',
    name: 'Turbo Fox',
    powerTitle: 'Nitro Speed & Coin Magnet',
    powerDescription: 'Boosts move & vehicle speed (+22%) and pulls nearby coins right to you.',
    cost: 55,
    primaryColor: 0xf97316,
    secondaryColor: 0xf8fafc,
    accentColor: 0x38bdf8,
    beamColor: 0xf97316,
    swatchHex: '#F97316',
    accentHex: '#38BDF8',
  },
  {
    id: 'heal_drone',
    name: 'Medic Drone',
    powerTitle: 'Auto-Heal & Void Rescue',
    powerDescription: 'Restores +1 Heart every 18s and lifts you back up from void falls.',
    cost: 85,
    primaryColor: 0x10b981,
    secondaryColor: 0xf8fafc,
    accentColor: 0xf43f5e,
    beamColor: 0x4ade80,
    swatchHex: '#10B981',
    accentHex: '#F43F5E',
  },
  {
    id: 'bomber_pup',
    name: 'Boomer Pup',
    powerTitle: 'Bomb Barrage',
    powerDescription: 'Launches mini-rockets that ragdoll bosses (2 dmg) and blast cannonballs.',
    cost: 110,
    primaryColor: 0xef4444,
    secondaryColor: 0xfef08a,
    accentColor: 0xfacc15,
    beamColor: 0xf97316,
    swatchHex: '#EF4444',
    accentHex: '#FACC15',
  },
  {
    id: 'gravity_owl',
    name: 'Astro Owl',
    powerTitle: 'Moon Feather & Bullet-Time',
    powerDescription: 'Grants gentle floaty jumps, 2x Bullet-Time recharge, and gravity boss slams.',
    cost: 150,
    primaryColor: 0x8b5cf6,
    secondaryColor: 0xe2e8f0,
    accentColor: 0xfacc15,
    beamColor: 0xc084fc,
    swatchHex: '#8B5CF6',
    accentHex: '#FACC15',
  },
];

export const POWERUP_META: Record<
  PowerUpType,
  { label: string; duration: number; colorHex: string; colorNum: number }
> = {
  low_grav: {
    label: 'Moon Boots',
    duration: 10,
    colorHex: '#38BDF8',
    colorNum: 0x38bdf8,
  },
  super_punch: {
    label: 'Mega Punch',
    duration: 10,
    colorHex: '#F97316',
    colorNum: 0xf97316,
  },
  giant: {
    label: 'Giant Size',
    duration: 9,
    colorHex: '#A855F7',
    colorNum: 0xa855f7,
  },
  mini: {
    label: 'Mini Mode',
    duration: 9,
    colorHex: '#10B981',
    colorNum: 0x10b981,
  },
};

export function createDefaultSave(): PersistentSave {
  return {
    coins: 0,
    bestDistance: 0,
    bestCheckpoints: 0,
    bestWipeoutImpact: 0,
    unlockedSkins: ['crash_dummy'],
    unlockedTrails: ['cloud_puffs'],
    unlockedFriends: ['buddy_bot'],
    selectedSkin: 'crash_dummy',
    selectedTrail: 'cloud_puffs',
    selectedFriend: 'buddy_bot',
    muted: false,
  };
}

export function loadSave(storage?: Pick<Storage, 'getItem'>): PersistentSave {
  const defaults = createDefaultSave();
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return defaults;
    const raw = store.getItem(SAVE_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PersistentSave>;
    const validSkinIds = new Set(SKINS.map((s) => s.id));
    const validTrailIds = new Set(TRAILS.map((t) => t.id));
    const validFriendIds = new Set(FRIENDS.map((f) => f.id));
    const unlockedSkins = Array.isArray(parsed.unlockedSkins)
      ? Array.from(new Set(['crash_dummy', ...parsed.unlockedSkins])).filter((id): id is SkinId =>
          validSkinIds.has(id as SkinId),
        )
      : defaults.unlockedSkins;
    const unlockedTrails = Array.isArray(parsed.unlockedTrails)
      ? Array.from(new Set(['cloud_puffs', ...parsed.unlockedTrails])).filter((id): id is TrailId =>
          validTrailIds.has(id as TrailId),
        )
      : defaults.unlockedTrails;
    const unlockedFriends = Array.isArray(parsed.unlockedFriends)
      ? Array.from(new Set(['buddy_bot', ...parsed.unlockedFriends])).filter(
          (id): id is FriendId => validFriendIds.has(id as FriendId),
        )
      : defaults.unlockedFriends;

    return {
      coins:
        typeof parsed.coins === 'number' && Number.isFinite(parsed.coins) && parsed.coins >= 0
          ? Math.floor(parsed.coins)
          : defaults.coins,
      bestDistance:
        typeof parsed.bestDistance === 'number' &&
        Number.isFinite(parsed.bestDistance) &&
        parsed.bestDistance >= 0
          ? Math.floor(parsed.bestDistance)
          : 0,
      bestCheckpoints:
        typeof parsed.bestCheckpoints === 'number' &&
        Number.isFinite(parsed.bestCheckpoints) &&
        parsed.bestCheckpoints >= 0
          ? Math.floor(parsed.bestCheckpoints)
          : 0,
      bestWipeoutImpact:
        typeof parsed.bestWipeoutImpact === 'number' &&
        Number.isFinite(parsed.bestWipeoutImpact) &&
        parsed.bestWipeoutImpact >= 0
          ? Math.round(parsed.bestWipeoutImpact * 10) / 10
          : 0,
      unlockedSkins,
      unlockedTrails,
      unlockedFriends,
      selectedSkin:
        typeof parsed.selectedSkin === 'string' &&
        unlockedSkins.includes(parsed.selectedSkin as SkinId)
          ? (parsed.selectedSkin as SkinId)
          : defaults.selectedSkin,
      selectedTrail:
        typeof parsed.selectedTrail === 'string' &&
        unlockedTrails.includes(parsed.selectedTrail as TrailId)
          ? (parsed.selectedTrail as TrailId)
          : defaults.selectedTrail,
      selectedFriend:
        typeof parsed.selectedFriend === 'string' &&
        unlockedFriends.includes(parsed.selectedFriend as FriendId)
          ? (parsed.selectedFriend as FriendId)
          : defaults.selectedFriend,
      muted: Boolean(parsed.muted),
    };
  } catch {
    return defaults;
  }
}

export function persistSave(save: PersistentSave, storage?: Pick<Storage, 'setItem'>): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return;
    store.setItem(SAVE_STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Ignore storage quota errors
  }
}

export function computeDifficulty(checkpoint: number): DifficultyProfile {
  const c = Math.max(0, checkpoint);
  return {
    checkpoint: c,
    hazardSpeedMult: Math.min(2.4, 1 + c * 0.16),
    gapScale: Math.min(1.5, 1 + c * 0.07),
    hazardCountBonus: Math.min(3, Math.floor(c / 2)),
    cannonRateMult: Math.min(2.2, 1 + c * 0.14),
    bridgeCollapseDelay: Math.max(0.24, 0.52 - c * 0.04),
  };
}

export function purchaseOrSelectSkin(save: PersistentSave, skinId: SkinId): PersistentSave {
  const skin = SKINS.find((s) => s.id === skinId);
  if (!skin) return save;
  if (save.unlockedSkins.includes(skinId)) {
    return { ...save, selectedSkin: skinId };
  }
  if (save.coins < skin.cost) {
    return save;
  }
  return {
    ...save,
    coins: save.coins - skin.cost,
    unlockedSkins: [...save.unlockedSkins, skinId],
    selectedSkin: skinId,
  };
}

export function purchaseOrSelectTrail(save: PersistentSave, trailId: TrailId): PersistentSave {
  const trail = TRAILS.find((t) => t.id === trailId);
  if (!trail) return save;
  if (save.unlockedTrails.includes(trailId)) {
    return { ...save, selectedTrail: trailId };
  }
  if (save.coins < trail.cost) {
    return save;
  }
  return {
    ...save,
    coins: save.coins - trail.cost,
    unlockedTrails: [...save.unlockedTrails, trailId],
    selectedTrail: trailId,
  };
}

export function purchaseOrSelectFriend(save: PersistentSave, friendId: FriendId): PersistentSave {
  const friend = FRIENDS.find((f) => f.id === friendId);
  if (!friend) return save;
  if (save.unlockedFriends.includes(friendId)) {
    return { ...save, selectedFriend: friendId };
  }
  if (save.coins < friend.cost) {
    return save;
  }
  return {
    ...save,
    coins: save.coins - friend.cost,
    unlockedFriends: [...save.unlockedFriends, friendId],
    selectedFriend: friendId,
  };
}

export function getSkinDef(id: SkinId): SkinDefinition {
  return SKINS.find((s) => s.id === id) ?? SKINS[0];
}

export function getTrailDef(id: TrailId): TrailDefinition {
  return TRAILS.find((t) => t.id === id) ?? TRAILS[0];
}

export function getFriendDef(id: FriendId): FriendDefinition {
  return FRIENDS.find((f) => f.id === id) ?? FRIENDS[0];
}
