import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialCursor, generateChunkBatch } from './levelGen';

test('procedural level generator produces continuous chunks with periodic checkpoints', () => {
  const cursor = createInitialCursor(42);
  const { chunks } = generateChunkBatch(cursor, 16);

  assert.equal(chunks.length, 16);
  assert.equal(chunks[0].kind, 'start');
  assert.equal(chunks[3].kind, 'boss_arena');
  assert.equal(chunks[4].kind, 'checkpoint');
  assert.equal(chunks[7].kind, 'boss_arena');
  assert.equal(chunks[8].kind, 'checkpoint');
  assert.equal(chunks[11].kind, 'boss_arena');
  assert.equal(chunks[12].kind, 'checkpoint');

  // Verify Z and Y continuity across all adjacent chunks
  for (let i = 1; i < chunks.length; i++) {
    const prev = chunks[i - 1];
    const curr = chunks[i];
    assert.equal(curr.zStart, prev.zEnd, `Chunk ${i} zStart must match prev zEnd`);
    assert.ok(curr.zEnd < curr.zStart, `Chunk ${i} must advance toward -Z`);
    assert.ok(
      Math.abs(curr.yOffset - prev.yExit) < 1e-6,
      `Chunk ${i} yOffset must match prev yExit`,
    );
    assert.notEqual(curr.kind, prev.kind, `Chunk ${i} should not immediately repeat previous kind`);
  }

  // Verify difficulty increases after checkpoints
  assert.ok(chunks[9].difficulty.hazardSpeedMult > chunks[1].difficulty.hazardSpeedMult);
});

test('seeded generation is deterministic', () => {
  const a = generateChunkBatch(createInitialCursor(999), 8).chunks;
  const b = generateChunkBatch(createInitialCursor(999), 8).chunks;
  assert.deepEqual(a, b);
});
