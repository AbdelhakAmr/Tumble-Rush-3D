export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type PowerUpType = 'low_grav' | 'super_punch' | 'giant' | 'mini';

export type VehicleKind = 'kart' | 'buggy' | 'jet_scooter';

export type BossKind =
  | 'hammerbot'
  | 'cannonbelly'
  | 'king_wipeout'
  | 'frost_titan'
  | 'turbo_bull'
  | 'hyper_dragon';

export type SkinId =
  | 'crash_dummy'
  | 'toy_knight'
  | 'astro_bot'
  | 'ninja_block'
  | 'golden_champ';

export type TrailId = 'cloud_puffs' | 'rainbow_ribbon' | 'spark_stars' | 'neon_ember';

export type FriendId =
  | 'buddy_bot'
  | 'shield_bear'
  | 'turbo_fox'
  | 'heal_drone'
  | 'bomber_pup'
  | 'gravity_owl';

export interface SkinDefinition {
  id: SkinId;
  name: string;
  subtitle: string;
  cost: number;
  primaryColor: number;
  secondaryColor: number;
  accentColor: number;
  visorColor: number;
  swatchHex: string;
  accentHex: string;
}

export interface TrailDefinition {
  id: TrailId;
  name: string;
  subtitle: string;
  cost: number;
  colors: number[];
  swatchHex: string;
}

export interface FriendDefinition {
  id: FriendId;
  name: string;
  powerTitle: string;
  powerDescription: string;
  cost: number;
  primaryColor: number;
  secondaryColor: number;
  accentColor: number;
  beamColor: number;
  swatchHex: string;
  accentHex: string;
}

export interface PersistentSave {
  coins: number;
  bestDistance: number;
  bestCheckpoints: number;
  bestWipeoutImpact: number;
  unlockedSkins: SkinId[];
  unlockedTrails: TrailId[];
  unlockedFriends: FriendId[];
  selectedSkin: SkinId;
  selectedTrail: TrailId;
  selectedFriend: FriendId;
  muted: boolean;
}

export interface ActivePowerUpState {
  type: PowerUpType;
  label: string;
  remaining: number;
  duration: number;
  colorHex: string;
}

export interface BossHudState {
  name: string;
  subtitle: string;
  hp: number;
  maxHp: number;
  stunned: boolean;
  ragdolling?: boolean;
}

export interface HudSnapshot {
  phase: GamePhase;
  distance: number;
  checkpoints: number;
  runCoins: number;
  totalCoins: number;
  hearts: number;
  maxHearts: number;
  isLimp: boolean;
  isClinging: boolean;
  isSlowMo: boolean;
  isFirstPerson: boolean;
  slowMoEnergy: number; // 0..100
  isGrabbing: boolean;
  drivingVehicle: VehicleKind | null;
  grabPrompt: string | null;
  isReplayActive: boolean;
  hasReplayClip: boolean;
  replayProgress: number; // 0..1
  peakWipeoutImpact: number;
  activePowerUp: ActivePowerUpState | null;
  boss: BossHudState | null;
  buddyStatus: string | null;
  bannerText: string | null;
  bestDistance: number;
  bestCheckpoints: number;
}

export interface DifficultyProfile {
  checkpoint: number;
  hazardSpeedMult: number;
  gapScale: number;
  hazardCountBonus: number;
  cannonRateMult: number;
  bridgeCollapseDelay: number;
}

export type ChunkKind =
  | 'start'
  | 'hammers'
  | 'wipeout_bars'
  | 'collapsing_bridge'
  | 'trampoline_gap'
  | 'cannon_gauntlet'
  | 'ice_slide'
  | 'prop_playground'
  | 'vehicle_speedway'
  | 'boss_arena'
  | 'checkpoint';

export interface ChunkBlueprint {
  index: number;
  kind: ChunkKind;
  zStart: number; // closer to 0 (entry edge)
  zEnd: number;   // more negative (exit edge)
  length: number;
  width: number;
  yOffset: number; // elevation at entry
  yExit: number;   // elevation at exit
  difficulty: DifficultyProfile;
  seed: number;
}
