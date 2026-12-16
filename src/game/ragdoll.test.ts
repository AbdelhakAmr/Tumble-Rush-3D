import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import { ActiveRagdoll, GROUP_PROPS, GROUP_RAGDOLL, GROUP_WORLD } from './ragdoll';
import { SKINS } from './progression';

function createTestPhysicsRig() {
  const world = new CANNON.World({
    gravity: new CANNON.Vec3(0, -22, 0),
    allowSleep: false,
  });
  world.broadphase = new CANNON.SAPBroadphase(world);
  (world.solver as CANNON.GSSolver).iterations = 10;

  const defaultPhysMat = new CANNON.Material('default');
  const ragdollPhysMat = new CANNON.Material('ragdoll');
  const footPhysMat = new CANNON.Material('foot');
  const trampolinePhysMat = new CANNON.Material('trampoline');

  world.addContactMaterial(
    new CANNON.ContactMaterial(defaultPhysMat, ragdollPhysMat, {
      friction: 0.28,
      restitution: 0.12,
    }),
  );
  world.addContactMaterial(
    new CANNON.ContactMaterial(defaultPhysMat, footPhysMat, {
      friction: 0.0,
      restitution: 0.0,
    }),
  );
  world.addContactMaterial(
    new CANNON.ContactMaterial(trampolinePhysMat, footPhysMat, {
      friction: 0.05,
      restitution: 0.25,
    }),
  );

  // Long floor deck at topY = 0
  const floor = new CANNON.Body({
    mass: 0,
    material: defaultPhysMat,
    position: new CANNON.Vec3(0, -0.7, -30),
    collisionFilterGroup: GROUP_WORLD,
    collisionFilterMask: GROUP_RAGDOLL | GROUP_PROPS,
  });
  floor.addShape(new CANNON.Box(new CANNON.Vec3(8, 0.7, 45)));
  world.addBody(floor);

  const ragdoll = new ActiveRagdoll(
    world,
    ragdollPhysMat,
    SKINS[0],
    undefined,
    footPhysMat,
  );
  ragdoll.resetPose(0, 0.05, 0);

  return {
    world,
    ragdoll,
    floor,
    defaultPhysMat,
    trampolinePhysMat,
  };
}

test('active ragdoll maintains upright stance when idle and runs briskly forward on W', () => {
  const { world, ragdoll } = createTestPhysicsRig();
  const FIXED_DT = 1 / 60;

  // Settle idle for 0.5s
  for (let i = 0; i < 30; i++) {
    ragdoll.step(FIXED_DT, { x: 0, z: 0 }, 0, false, false, false, () => 'normal');
    world.step(FIXED_DT);
  }
  assert.equal(ragdoll.grounded, true);
  assert.ok(
    ragdoll.parts.pelvis.body.position.y > 0.72,
    `expected pelvis y > 0.72, got ${ragdoll.parts.pelvis.body.position.y}`,
  );

  // Run forward (-Z) for 1.5s
  for (let i = 0; i < 90; i++) {
    ragdoll.step(FIXED_DT, { x: 0, z: -1 }, 0, false, false, false, () => 'normal');
    world.step(FIXED_DT);
  }
  const distForward = -ragdoll.parts.pelvis.body.position.z;
  assert.ok(distForward > 10, `expected ragdoll to travel > 10m in 1.5s, traveled ${distForward.toFixed(2)}m`);
  assert.ok(
    ragdoll.parts.pelvis.body.position.y > 0.72,
    `expected ragdoll to stay standing while running, pelvis y=${ragdoll.parts.pelvis.body.position.y.toFixed(2)}`,
  );
});

test('active ragdoll jumps high, bounces on trampoline, and handles limp/grab safely', () => {
  const { world, ragdoll, defaultPhysMat, trampolinePhysMat } = createTestPhysicsRig();
  const FIXED_DT = 1 / 60;

  // Test jump
  let maxY = 0;
  for (let i = 0; i < 45; i++) {
    ragdoll.step(FIXED_DT, { x: 0, z: -1 }, 0, i === 2, i >= 2 && i < 30, false, () => 'normal');
    world.step(FIXED_DT);
    maxY = Math.max(maxY, ragdoll.parts.pelvis.body.position.y);
  }
  assert.ok(maxY > 2.1, `expected jump peak > 2.1m, got ${maxY.toFixed(2)}m`);

  // Test trampoline pad step & bounce
  ragdoll.resetPose(0, 0.05, 0);
  const tramp = new CANNON.Body({
    mass: 0,
    material: trampolinePhysMat,
    position: new CANNON.Vec3(0, -0.1, -6),
    collisionFilterGroup: GROUP_WORLD,
    collisionFilterMask: GROUP_RAGDOLL | GROUP_PROPS,
  });
  tramp.addShape(new CANNON.Box(new CANNON.Vec3(2.6, 0.18, 2.3)));
  world.addBody(tramp);

  let bounced = false;
  for (let i = 0; i < 60; i++) {
    const res = ragdoll.step(
      FIXED_DT,
      { x: 0, z: -1 },
      0,
      false,
      false,
      false,
      (b) => (b === tramp ? 'trampoline' : 'normal'),
    );
    if (res.bouncedTrampoline) bounced = true;
    world.step(FIXED_DT);
  }
  assert.equal(bounced, true, 'expected running onto trampoline pad to trigger mega-bounce');

  // Test grab & throw preserves collisionFilterMask and moves crate forward
  ragdoll.resetPose(0, 0.05, 0);
  const crate = new CANNON.Body({
    mass: 11,
    material: defaultPhysMat,
    position: new CANNON.Vec3(0, 0.55, -1.5),
    collisionFilterGroup: GROUP_PROPS,
    collisionFilterMask: GROUP_WORLD | GROUP_RAGDOLL | GROUP_PROPS,
  });
  crate.addShape(new CANNON.Box(new CANNON.Vec3(0.475, 0.475, 0.475)));
  world.addBody(crate);

  const grabbed = ragdoll.tryGrab([crate]);
  assert.equal(grabbed, crate);
  assert.equal(crate.collisionFilterMask & GROUP_RAGDOLL, 0);

  for (let i = 0; i < 20; i++) {
    ragdoll.step(FIXED_DT, { x: 0, z: -1 }, 0, false, false, false, () => 'normal');
    world.step(FIXED_DT);
  }
  assert.ok(-ragdoll.parts.pelvis.body.position.z > 0.5, 'expected player to still walk forward while holding crate');

  assert.equal(ragdoll.throwGrabbed(), true);
  assert.notEqual(crate.collisionFilterMask & GROUP_RAGDOLL, 0);
  assert.ok(crate.velocity.z < -10, `expected thrown crate velocity z < -10, got ${crate.velocity.z}`);

  // Test limp dive toggle
  assert.equal(ragdoll.toggleLimp(), true);
  for (let i = 0; i < 40; i++) {
    ragdoll.step(FIXED_DT, { x: 0, z: 0 }, 0, false, false, false, () => 'normal');
    world.step(FIXED_DT);
  }
  assert.ok(ragdoll.parts.torso.body.position.y < 1.1, 'expected limp ragdoll torso to collapse');
});

test('falling ragdoll grabs nearby wall/obstacle and climbs up on Space', () => {
  const { world, ragdoll, defaultPhysMat } = createTestPhysicsRig();
  const FIXED_DT = 1 / 60;

  // Build a vertical wall right in front (-Z = -0.8) extending from y=0 to y=6
  const wall = new CANNON.Body({
    mass: 0,
    material: defaultPhysMat,
    position: new CANNON.Vec3(0, 3, -1.0),
    collisionFilterGroup: GROUP_WORLD,
    collisionFilterMask: GROUP_RAGDOLL | GROUP_PROPS,
  });
  wall.addShape(new CANNON.Box(new CANNON.Vec3(3, 3, 0.35)));
  world.addBody(wall);

  // Drop ragdoll mid-air beside the wall (pelvis at y=4.0, falling downward)
  ragdoll.resetPose(0, 3.2, -0.15);
  for (const p of ragdoll.partList) {
    p.body.velocity.set(0, -3.5, 0);
  }

  let grabbed = false;
  for (let i = 0; i < 20; i++) {
    const res = ragdoll.step(FIXED_DT, { x: 0, z: 0 }, 0, false, false, false, () => 'normal');
    if (res.grabbedWall) grabbed = true;
    world.step(FIXED_DT);
    if (grabbed) break;
  }
  assert.equal(grabbed, true, 'expected falling ragdoll to grab adjacent wall');
  assert.equal(ragdoll.isClinging, true);

  // Press Space to climb/vault up
  const climbRes = ragdoll.step(FIXED_DT, { x: 0, z: 0 }, 0, true, true, false, () => 'normal');
  assert.equal(climbRes.climbedWall, true);
  assert.equal(ragdoll.isClinging, false);
  assert.ok(ragdoll.parts.pelvis.body.velocity.y > 7, 'expected climb up to impart strong upward boost');
});

test('ragdoll mounts vehicle cleanly, disables self-collision, and ejects on dismount', () => {
  const { world, ragdoll, defaultPhysMat } = createTestPhysicsRig();
  const FIXED_DT = 1 / 60;

  const vehiclePhysMat = new CANNON.Material('vehicle');
  world.addContactMaterial(
    new CANNON.ContactMaterial(vehiclePhysMat, defaultPhysMat, {
      friction: 0.0,
      restitution: 0.05,
    }),
  );

  const kart = new CANNON.Body({
    mass: 38,
    material: vehiclePhysMat,
    position: new CANNON.Vec3(2.5, 0.55, -2),
    collisionFilterGroup: GROUP_PROPS,
    collisionFilterMask: GROUP_WORLD | GROUP_RAGDOLL | GROUP_PROPS,
  });
  kart.addShape(new CANNON.Box(new CANNON.Vec3(0.76, 0.34, 1.08)));
  world.addBody(kart);

  ragdoll.mountVehicle(kart, 'kart');
  assert.equal(ragdoll.seatedVehicle?.kind, 'kart');
  assert.equal(kart.collisionFilterMask & GROUP_RAGDOLL, 0);

  const startZ = kart.position.z;
  for (let i = 0; i < 40; i++) {
    kart.force.z -= 48 * kart.mass;
    ragdoll.step(FIXED_DT, { x: 0, z: -1 }, 0, false, false, false, () => 'normal');
    world.step(FIXED_DT);
  }
  assert.ok(
    startZ - kart.position.z > 4.5,
    `expected mounted kart to accelerate freely forward > 4.5m, moved ${(startZ - kart.position.z).toFixed(2)}m`,
  );
  assert.ok(
    Math.hypot(
      ragdoll.parts.pelvis.body.position.x - kart.position.x,
      ragdoll.parts.pelvis.body.position.z - kart.position.z,
    ) < 0.8,
    'expected seated ragdoll pelvis to stay anchored inside vehicle',
  );

  ragdoll.dismountVehicle(true);
  assert.equal(ragdoll.seatedVehicle, null);
  assert.notEqual(kart.collisionFilterMask & GROUP_RAGDOLL, 0);
});



