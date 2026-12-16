import { computeDifficulty } from './progression';
import type { ChunkBlueprint, ChunkKind } from './types';

const HAZARD_KINDS: ChunkKind[] = [
  'hammers',
  'wipeout_bars',
  'collapsing_bridge',
  'trampoline_gap',
  'cannon_gauntlet',
  'ice_slide',
  'prop_playground',
  'vehicle_speedway',
];

export function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export interface LevelPlanCursor {
  nextIndex: number;
  nextZ: number;
  currentY: number;
  checkpointCount: number;
  lastKind: ChunkKind | null;
  seed: number;
}

export function createInitialCursor(seed = 1337): LevelPlanCursor {
  return {
    nextIndex: 0,
    nextZ: 8, // start plaza extends behind spawn (z=0) to z=+8 and forward to z=-10
    currentY: 0,
    checkpointCount: 0,
    lastKind: null,
    seed,
  };
}

export function generateNextChunk(cursor: LevelPlanCursor): {
  chunk: ChunkBlueprint;
  nextCursor: LevelPlanCursor;
} {
  const idx = cursor.nextIndex;
  const rng = mulberry32(cursor.seed + idx * 7919);

  if (idx === 0) {
    const length = 18;
    const chunk: ChunkBlueprint = {
      index: 0,
      kind: 'start',
      zStart: cursor.nextZ,
      zEnd: cursor.nextZ - length,
      length,
      width: 14,
      yOffset: cursor.currentY,
      yExit: cursor.currentY,
      difficulty: computeDifficulty(0),
      seed: Math.floor(rng() * 1_000_000),
    };
    return {
      chunk,
      nextCursor: {
        ...cursor,
        nextIndex: 1,
        nextZ: chunk.zEnd,
        currentY: chunk.yExit,
        lastKind: 'start',
      },
    };
  }

  // Every 4th chunk (indices 4, 8, 12, ...) is a safe checkpoint; chunk immediately before it (3, 7, 11, ...) is a boss arena!
  const isCheckpoint = idx % 4 === 0;
  const isBossArena = idx % 4 === 3;
  const checkpointForChunk = isCheckpoint ? cursor.checkpointCount + 1 : cursor.checkpointCount;
  const difficulty = computeDifficulty(cursor.checkpointCount);

  let kind: ChunkKind;
  if (isCheckpoint) {
    kind = 'checkpoint';
  } else if (isBossArena) {
    kind = 'boss_arena';
  } else if (idx === 1) {
    // First obstacle chunk right in view of spawn: dramatic hammers or wipeout bars
    kind = rng() < 0.55 ? 'hammers' : 'wipeout_bars';
  } else if (idx === 2) {
    // Second chunk guarantees players experience vehicles or trampolines early
    kind = rng() < 0.55 ? 'vehicle_speedway' : 'trampoline_gap';
  } else {
    const candidates = HAZARD_KINDS.filter((k) => k !== cursor.lastKind);
    kind = candidates[Math.floor(rng() * candidates.length)];
  }

  let length = 22;
  let width = 10;
  let yDelta = 0;

  switch (kind) {
    case 'checkpoint':
      length = 12;
      width = 12;
      yDelta = 0;
      break;
    case 'boss_arena':
      length = 26;
      width = 16;
      yDelta = 0;
      break;
    case 'hammers':
      length = 22 + difficulty.hazardCountBonus * 2;
      width = 10;
      yDelta = 0;
      break;
    case 'wipeout_bars':
      length = 20;
      width = 13;
      yDelta = 0;
      break;
    case 'collapsing_bridge':
      length = 22;
      width = 10;
      yDelta = 0;
      break;
    case 'trampoline_gap':
      length = 24;
      width = 10;
      yDelta = 1.5;
      break;
    case 'cannon_gauntlet':
      length = 24;
      width = 11;
      yDelta = 0;
      break;
    case 'ice_slide':
      length = 26;
      width = 10;
      yDelta = -3.2; // downhill slippery chute!
      break;
    case 'prop_playground':
      length = 20;
      width = 12;
      yDelta = 0;
      break;
    case 'vehicle_speedway':
      length = 26;
      width = 13;
      yDelta = 0;
      break;
  }

  const chunk: ChunkBlueprint = {
    index: idx,
    kind,
    zStart: cursor.nextZ,
    zEnd: cursor.nextZ - length,
    length,
    width,
    yOffset: cursor.currentY,
    yExit: cursor.currentY + yDelta,
    difficulty,
    seed: Math.floor(rng() * 1_000_000),
  };

  return {
    chunk,
    nextCursor: {
      ...cursor,
      nextIndex: idx + 1,
      nextZ: chunk.zEnd,
      currentY: chunk.yExit,
      checkpointCount: checkpointForChunk,
      lastKind: kind,
    },
  };
}

export function generateChunkBatch(
  cursor: LevelPlanCursor,
  count: number,
): { chunks: ChunkBlueprint[]; cursor: LevelPlanCursor } {
  const chunks: ChunkBlueprint[] = [];
  let cur = cursor;
  for (let i = 0; i < count; i++) {
    const res = generateNextChunk(cur);
    chunks.push(res.chunk);
    cur = res.nextCursor;
  }
  return { chunks, cursor: cur };
}
