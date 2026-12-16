import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import type { SkinDefinition, VehicleKind } from './types';

export const GROUP_WORLD = 1;
export const GROUP_RAGDOLL = 2;
export const GROUP_PROPS = 4;

export type LimbKey =
  | 'pelvis'
  | 'torso'
  | 'head'
  | 'upperArmL'
  | 'lowerArmL'
  | 'upperArmR'
  | 'lowerArmR'
  | 'upperLegL'
  | 'lowerLegL'
  | 'upperLegR'
  | 'lowerLegR';

export interface LimbPart {
  key: LimbKey;
  body: CANNON.Body;
  mesh: THREE.Group;
  baseSize: [number, number, number];
  colliderKind: 'box' | 'sphere' | 'legUpper' | 'legLower';
  baseMass: number;
}

interface JointSpec {
  constraint: CANNON.ConeTwistConstraint;
  basePivotA: [number, number, number];
  basePivotB: [number, number, number];
}

// Pre-allocated scratch math objects (zero GC in render loop)
const _up = new THREE.Vector3(0, 1, 0);
const _targetQuat = new THREE.Quaternion();
const _currQuat = new THREE.Quaternion();
const _deltaQuat = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _euler = new THREE.Euler();
const _cannonRayFrom = new CANNON.Vec3();
const _cannonRayTo = new CANNON.Vec3();
const _handOffsetL = new CANNON.Vec3();
const _handOffsetR = new CANNON.Vec3();

export class ActiveRagdoll {
  public readonly parts: Record<LimbKey, LimbPart>;
  public readonly partList: LimbPart[] = [];
  public readonly rootGroup = new THREE.Group();
  private readonly joints: JointSpec[] = [];

  // Shared skin-driven materials (roughness varied >= 0.25 between matte body & glossy visor/trim)
  private readonly primaryMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    roughness: 0.58,
    metalness: 0.08,
  });
  private readonly secondaryMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.72,
    metalness: 0.12,
  });
  private readonly accentMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    roughness: 0.28,
    metalness: 0.35,
  });
  private readonly visorMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.14,
    metalness: 0.65,
  });
  private readonly whiteDetailMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.35,
    metalness: 0.05,
  });

  public isLimp = false;
  public isClinging = false;
  public grounded = false;
  public groundSurface: 'normal' | 'ice' | 'trampoline' | 'bridge' = 'normal';
  public groundY = 0;
  public coyoteTimer = 0;
  public jumpBufferTimer = 0;
  public justJumpedTimer = 0;
  public stunTimer = 0;
  public punchTimer = 0;
  public clingCooldown = 0;
  public facingYaw = 0; // 0 = facing -Z
  public currentScale = 1;
  private stridePhase = 0;

  // Two-handed grab constraints
  private grabConstraints: CANNON.PointToPointConstraint[] = [];
  public grabbedBody: CANNON.Body | null = null;
  private grabbedOriginalMask: number | null = null;

  // Fall wall / obstacle cling constraints
  private clingConstraints: CANNON.PointToPointConstraint[] = [];
  public clingBody: CANNON.Body | null = null;
  private clingNormal = new THREE.Vector3(0, 0, 1);

  // Drivable vehicle seating
  public seatedVehicle: { body: CANNON.Body; kind: VehicleKind } | null = null;
  private seatConstraints: CANNON.PointToPointConstraint[] = [];
  private vehicleOriginalMask: number | null = null;
  private seatLimbOriginalMasks = new Map<CANNON.Body, number>();

  private readonly world: CANNON.World;
  private readonly physicsMat: CANNON.Material;
  private readonly footPhysicsMat: CANNON.Material;
  private onImpactCallback?: (speed: number, pos: THREE.Vector3) => void;

  constructor(
    world: CANNON.World,
    physicsMat: CANNON.Material,
    skin: SkinDefinition,
    onImpact?: (speed: number, pos: THREE.Vector3) => void,
    footPhysicsMat?: CANNON.Material,
  ) {
    this.world = world;
    this.physicsMat = physicsMat;
    this.footPhysicsMat = footPhysicsMat ?? physicsMat;
    this.onImpactCallback = onImpact;

    // Build 11 articulated ragdoll parts
    const pelvis = this.makeLimb('pelvis', [0.42, 0.22, 0.26], 10, [0, 0.90, 0], 'box');
    const torso = this.makeLimb('torso', [0.48, 0.44, 0.28], 14, [0, 1.28, 0], 'box');
    const head = this.makeLimb('head', [0.24, 0.24, 0.24], 5, [0, 1.77, 0], 'sphere');

    const upperArmL = this.makeLimb('upperArmL', [0.14, 0.26, 0.14], 2.5, [-0.36, 1.30, 0], 'box');
    const lowerArmL = this.makeLimb('lowerArmL', [0.13, 0.25, 0.13], 2.0, [-0.36, 1.02, 0], 'box');
    const upperArmR = this.makeLimb('upperArmR', [0.14, 0.26, 0.14], 2.5, [0.36, 1.30, 0], 'box');
    const lowerArmR = this.makeLimb('lowerArmR', [0.13, 0.25, 0.13], 2.0, [0.36, 1.02, 0], 'box');

    const upperLegL = this.makeLimb('upperLegL', [0.17, 0.30, 0.17], 4.0, [-0.14, 0.62, 0], 'legUpper');
    const lowerLegL = this.makeLimb('lowerLegL', [0.15, 0.30, 0.15], 3.5, [-0.14, 0.30, 0], 'legLower');
    const upperLegR = this.makeLimb('upperLegR', [0.17, 0.30, 0.17], 4.0, [0.14, 0.62, 0], 'legUpper');
    const lowerLegR = this.makeLimb('lowerLegR', [0.15, 0.30, 0.15], 3.5, [0.14, 0.30, 0], 'legLower');

    this.parts = {
      pelvis,
      torso,
      head,
      upperArmL,
      lowerArmL,
      upperArmR,
      lowerArmR,
      upperLegL,
      lowerLegL,
      upperLegR,
      lowerLegR,
    };

    // Decorate each part as a composite multi-part toy-box assembly
    this.buildCompositeVisuals();

    // Connect joints
    this.linkJoint(pelvis, torso, [0, 0.14, 0], [0, -0.24, 0], 0.42, 0.35);
    this.linkJoint(torso, head, [0, 0.25, 0], [0, -0.24, 0], 0.45, 0.45);

    this.linkJoint(torso, upperArmL, [-0.28, 0.16, 0], [0, 0.14, 0], 1.25, 0.8);
    this.linkJoint(upperArmL, lowerArmL, [0, -0.14, 0], [0, 0.14, 0], 1.15, 0.35);
    this.linkJoint(torso, upperArmR, [0.28, 0.16, 0], [0, 0.14, 0], 1.25, 0.8);
    this.linkJoint(upperArmR, lowerArmR, [0, -0.14, 0], [0, 0.14, 0], 1.15, 0.35);

    this.linkJoint(pelvis, upperLegL, [-0.14, -0.12, 0], [0, 0.16, 0], 0.95, 0.35);
    this.linkJoint(upperLegL, lowerLegL, [0, -0.16, 0], [0, 0.16, 0], 1.05, 0.25);
    this.linkJoint(pelvis, upperLegR, [0.14, -0.12, 0], [0, 0.16, 0], 0.95, 0.35);
    this.linkJoint(upperLegR, lowerLegR, [0, -0.16, 0], [0, 0.16, 0], 1.05, 0.25);

    this.applySkin(skin);
  }

  private addShapesForPart(
    body: CANNON.Body,
    colliderKind: LimbPart['colliderKind'],
    size: [number, number, number],
    scale: number,
  ): void {
    body.shapes.length = 0;
    body.shapeOffsets.length = 0;
    body.shapeOrientations.length = 0;

    if (colliderKind === 'sphere') {
      body.addShape(new CANNON.Sphere(size[0] * scale));
    } else if (colliderKind === 'legUpper') {
      body.addShape(new CANNON.Sphere(0.10 * scale), new CANNON.Vec3(0, 0.06 * scale, 0));
      body.addShape(new CANNON.Sphere(0.10 * scale), new CANNON.Vec3(0, -0.06 * scale, 0));
    } else if (colliderKind === 'legLower') {
      body.addShape(new CANNON.Sphere(0.135 * scale), new CANNON.Vec3(0, -0.055 * scale, 0));
      body.addShape(new CANNON.Sphere(0.095 * scale), new CANNON.Vec3(0, 0.08 * scale, 0));
    } else {
      body.addShape(
        new CANNON.Box(
          new CANNON.Vec3((size[0] * scale) / 2, (size[1] * scale) / 2, (size[2] * scale) / 2),
        ),
      );
    }
  }

  private makeLimb(
    key: LimbKey,
    size: [number, number, number],
    mass: number,
    pos: [number, number, number],
    colliderKind: LimbPart['colliderKind'],
  ): LimbPart {
    const isLeg = colliderKind === 'legUpper' || colliderKind === 'legLower';
    const body = new CANNON.Body({
      mass,
      material: isLeg ? this.footPhysicsMat : this.physicsMat,
      position: new CANNON.Vec3(pos[0], pos[1], pos[2]),
      linearDamping: 0.08,
      angularDamping: 0.22,
      collisionFilterGroup: GROUP_RAGDOLL,
      collisionFilterMask: GROUP_WORLD | GROUP_PROPS,
    });
    this.addShapesForPart(body, colliderKind, size, 1);
    body.updateMassProperties();
    body.updateBoundingRadius();
    body.allowSleep = false;

    if (key === 'head' || key === 'torso' || key === 'pelvis') {
      body.addEventListener('collide', (ev: { contact: CANNON.ContactEquation; body: CANNON.Body }) => {
        if (!this.onImpactCallback) return;
        const relVel = Math.abs(ev.contact.getImpactVelocityAlongNormal());
        if (relVel > 5.5) {
          this.onImpactCallback(
            relVel,
            new THREE.Vector3(body.position.x, body.position.y, body.position.z),
          );
        }
      });
    }

    this.world.addBody(body);

    const mesh = new THREE.Group();
    this.rootGroup.add(mesh);

    const part: LimbPart = {
      key,
      body,
      mesh,
      baseSize: size,
      colliderKind,
      baseMass: mass,
    };
    this.partList.push(part);
    return part;
  }

  private buildCompositeVisuals(): void {
    // Pelvis: shorts + utility belt + buckle
    const pelvisG = this.parts.pelvis.mesh;
    const pelvisCore = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.26), this.secondaryMat);
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.08, 0.29), this.accentMat);
    belt.position.y = 0.06;
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.04), this.whiteDetailMat);
    buckle.position.set(0, 0.06, -0.145);
    pelvisG.add(pelvisCore, belt, buckle);

    // Torso: chest armor + shoulder pads + front emblem + toy jetpack
    const torsoG = this.parts.torso.mesh;
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.44, 0.28), this.primaryMat);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.08, 12), this.accentMat);
    collar.position.y = 0.21;
    const emblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), this.accentMat);
    emblem.position.set(0, 0.04, -0.145);
    emblem.scale.set(1.1, 1.1, 0.45);
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.28, 0.14), this.secondaryMat);
    pack.position.set(0, 0.02, 0.18);
    const thrusterL = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.12, 10), this.accentMat);
    thrusterL.position.set(-0.08, -0.14, 0.18);
    const thrusterR = thrusterL.clone();
    thrusterR.position.x = 0.08;
    torsoG.add(chest, collar, emblem, pack, thrusterL, thrusterR);

    // Head: helmet + glossy visor + crest fin + twin ear pods
    const headG = this.parts.head.mesh;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 14), this.primaryMat);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.14), this.visorMat);
    visor.position.set(0, 0.02, -0.17);
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), this.whiteDetailMat);
    eyeL.position.set(-0.075, 0.03, -0.235);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.075;
    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.26), this.accentMat);
    crest.position.set(0, 0.22, 0.02);
    const earL = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 10), this.accentMat);
    earL.rotation.z = Math.PI / 2;
    earL.position.set(-0.23, 0.01, 0);
    const earR = earL.clone();
    earR.position.x = 0.23;
    headG.add(skull, visor, eyeL, eyeR, crest, earL, earR);

    // Arms + Gloves
    (['upperArmL', 'upperArmR'] as LimbKey[]).forEach((k) => {
      const g = this.parts[k].mesh;
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.068, 0.26, 10), this.primaryMat);
      const cuff = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 10), this.accentMat);
      cuff.position.y = 0.12;
      g.add(sleeve, cuff);
    });
    (['lowerArmL', 'lowerArmR'] as LimbKey[]).forEach((k) => {
      const g = this.parts[k].mesh;
      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.058, 0.24, 10), this.secondaryMat);
      const glove = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 10), this.accentMat);
      glove.position.y = -0.13;
      g.add(forearm, glove);
    });

    // Legs + Knee pads + Chunky Toy Boots
    (['upperLegL', 'upperLegR'] as LimbKey[]).forEach((k) => {
      const g = this.parts[k].mesh;
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.078, 0.30, 10), this.secondaryMat);
      const knee = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 10), this.accentMat);
      knee.position.set(0, -0.13, -0.02);
      g.add(thigh, knee);
    });
    (['lowerLegL', 'lowerLegR'] as LimbKey[]).forEach((k) => {
      const g = this.parts[k].mesh;
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.07, 0.26, 10), this.primaryMat);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.11, 0.26), this.accentMat);
      boot.position.set(0, -0.12, -0.045);
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.27), this.whiteDetailMat);
      sole.position.set(0, -0.17, -0.045);
      g.add(shin, boot, sole);
    });

    this.rootGroup.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
  }

  private linkJoint(
    partA: LimbPart,
    partB: LimbPart,
    pivotA: [number, number, number],
    pivotB: [number, number, number],
    angle: number,
    twistAngle: number,
  ): void {
    const constraint = new CANNON.ConeTwistConstraint(partA.body, partB.body, {
      pivotA: new CANNON.Vec3(pivotA[0], pivotA[1], pivotA[2]),
      pivotB: new CANNON.Vec3(pivotB[0], pivotB[1], pivotB[2]),
      axisA: new CANNON.Vec3(0, 1, 0),
      axisB: new CANNON.Vec3(0, 1, 0),
      angle,
      twistAngle,
      collideConnected: false,
    });
    this.world.addConstraint(constraint);
    this.joints.push({ constraint, basePivotA: pivotA, basePivotB: pivotB });
  }

  public setFirstPersonView(enabled: boolean): void {
    this.parts.head.mesh.visible = !enabled;
  }

  public applySkin(skin: SkinDefinition): void {
    this.primaryMat.color.setHex(skin.primaryColor);
    this.secondaryMat.color.setHex(skin.secondaryColor);
    this.accentMat.color.setHex(skin.accentColor);
    this.visorMat.color.setHex(skin.visorColor);
    this.primaryMat.metalness = skin.id === 'golden_champ' ? 0.72 : 0.08;
    this.primaryMat.roughness = skin.id === 'golden_champ' ? 0.22 : 0.58;
  }

  public setScale(scale: number): void {
    if (Math.abs(this.currentScale - scale) < 0.01) return;
    const prevScale = this.currentScale;
    this.currentScale = scale;
    const liftY = scale > prevScale ? (scale - prevScale) * 0.75 : 0;
    for (const part of this.partList) {
      part.mesh.scale.setScalar(scale);
      if (liftY > 0) part.body.position.y += liftY;
      this.addShapesForPart(part.body, part.colliderKind, part.baseSize, scale);
      part.body.mass = part.baseMass * Math.pow(scale, 2.2) * (this.seatedVehicle ? 0.04 : 1);
      part.body.updateMassProperties();
      part.body.updateBoundingRadius();
    }
    for (const j of this.joints) {
      j.constraint.pivotA.set(
        j.basePivotA[0] * scale,
        j.basePivotA[1] * scale,
        j.basePivotA[2] * scale,
      );
      j.constraint.pivotB.set(
        j.basePivotB[0] * scale,
        j.basePivotB[1] * scale,
        j.basePivotB[2] * scale,
      );
    }
  }

  public resetPose(x: number, y: number, z: number): void {
    this.dismountVehicle(false);
    this.releaseCling(false);
    this.releaseGrab();
    this.isLimp = false;
    this.stunTimer = 0;
    this.punchTimer = 0;
    this.clingCooldown = 0;
    this.justJumpedTimer = 0;
    this.jumpBufferTimer = 0;
    this.coyoteTimer = 0.12;
    this.facingYaw = 0;
    this.stridePhase = 0;

    const offsets: Record<LimbKey, [number, number, number]> = {
      pelvis: [0, 0.90, 0],
      torso: [0, 1.28, 0],
      head: [0, 1.77, 0],
      upperArmL: [-0.36, 1.30, 0],
      lowerArmL: [-0.36, 1.02, 0],
      upperArmR: [0.36, 1.30, 0],
      lowerArmR: [0.36, 1.02, 0],
      upperLegL: [-0.14, 0.62, 0],
      lowerLegL: [-0.14, 0.30, 0],
      upperLegR: [0.14, 0.62, 0],
      lowerLegR: [0.14, 0.30, 0],
    };

    for (const part of this.partList) {
      const off = offsets[part.key];
      part.body.position.set(
        x + off[0] * this.currentScale,
        y + off[1] * this.currentScale,
        z + off[2] * this.currentScale,
      );
      part.body.velocity.set(0, 0, 0);
      part.body.angularVelocity.set(0, 0, 0);
      part.body.force.set(0, 0, 0);
      part.body.torque.set(0, 0, 0);
      part.body.quaternion.set(0, 0, 0, 1);
    }
    this.syncMeshes();
  }

  public toggleLimp(): boolean {
    if (this.seatedVehicle) {
      this.dismountVehicle(true);
    }
    if (this.isClinging) {
      this.releaseCling(false);
    }
    this.isLimp = !this.isLimp;
    if (this.isLimp) {
      this.releaseGrab();
      // Slight dramatic dive impulse forward when going limp
      const fx = -Math.sin(this.facingYaw);
      const fz = -Math.cos(this.facingYaw);
      this.parts.torso.body.applyImpulse(new CANNON.Vec3(fx * 28, 18, fz * 28));
    } else {
      // Hop slightly when snapping back to active balance
      this.parts.pelvis.body.velocity.y = Math.max(this.parts.pelvis.body.velocity.y, 3.2);
    }
    return this.isLimp;
  }

  public mountVehicle(vehicleBody: CANNON.Body, kind: VehicleKind): void {
    this.releaseCling(false);
    this.releaseGrab();
    this.dismountVehicle(false);
    this.isLimp = false;
    this.stunTimer = 0;

    this.vehicleOriginalMask = vehicleBody.collisionFilterMask;
    vehicleBody.collisionFilterMask = vehicleBody.collisionFilterMask & ~GROUP_RAGDOLL;

    // Set seated rider parts lightweight and non-snagging so driving/steering has zero artificial drag
    const massScale = Math.pow(this.currentScale, 2.2) * 0.04;
    for (const part of this.partList) {
      this.seatLimbOriginalMasks.set(part.body, part.body.collisionFilterMask);
      part.body.collisionFilterMask = 0;
      part.body.mass = part.baseMass * massScale;
      part.body.updateMassProperties();
    }

    const seatY = kind === 'buggy' ? 0.62 : kind === 'jet_scooter' ? 0.50 : 0.46;
    const seatOffset = new CANNON.Vec3(0, seatY, 0.14);
    const wp = vehicleBody.pointToWorldFrame(seatOffset);

    const vq = vehicleBody.quaternion;
    _currQuat.set(vq.x, vq.y, vq.z, vq.w);
    _forward.set(0, 0, -1).applyQuaternion(_currQuat);
    this.facingYaw = Math.atan2(-_forward.x, -_forward.z);

    this.parts.pelvis.body.position.copy(wp);
    this.parts.torso.body.position.set(wp.x, wp.y + 0.38 * this.currentScale, wp.z);
    this.parts.head.body.position.set(wp.x, wp.y + 0.85 * this.currentScale, wp.z);
    this.parts.upperLegL.body.position.set(wp.x - 0.16, wp.y - 0.04, wp.z + _forward.z * 0.25);
    this.parts.upperLegR.body.position.set(wp.x + 0.16, wp.y - 0.04, wp.z + _forward.z * 0.25);
    this.parts.lowerLegL.body.position.set(wp.x - 0.16, wp.y - 0.16, wp.z + _forward.z * 0.48);
    this.parts.lowerLegR.body.position.set(wp.x + 0.16, wp.y - 0.16, wp.z + _forward.z * 0.48);

    for (const part of this.partList) {
      part.body.quaternion.copy(vq);
      part.body.velocity.set(vehicleBody.velocity.x, vehicleBody.velocity.y, vehicleBody.velocity.z);
      part.body.angularVelocity.set(0, 0, 0);
    }

    // Single PointToPointConstraint on pelvis avoids over-constraining the chassis yaw/translation
    const cPelvis = new CANNON.PointToPointConstraint(
      this.parts.pelvis.body,
      new CANNON.Vec3(0, 0, 0),
      vehicleBody,
      seatOffset,
      85 * this.currentScale,
    );
    this.world.addConstraint(cPelvis);
    this.seatConstraints = [cPelvis];
    this.seatedVehicle = { body: vehicleBody, kind };
  }

  public dismountVehicle(eject: boolean): void {
    for (const c of this.seatConstraints) {
      this.world.removeConstraint(c);
    }
    this.seatConstraints = [];
    for (const [b, mask] of this.seatLimbOriginalMasks.entries()) {
      b.collisionFilterMask = mask;
    }
    this.seatLimbOriginalMasks.clear();
    const normalMassScale = Math.pow(this.currentScale, 2.2);
    for (const part of this.partList) {
      part.body.mass = part.baseMass * normalMassScale;
      part.body.updateMassProperties();
    }
    if (this.seatedVehicle && this.vehicleOriginalMask !== null) {
      this.seatedVehicle.body.collisionFilterMask = this.vehicleOriginalMask;
    }
    const prevVehicle = this.seatedVehicle;
    this.seatedVehicle = null;
    this.vehicleOriginalMask = null;

    if (eject && prevVehicle) {
      const fx = -Math.sin(this.facingYaw);
      const fz = -Math.cos(this.facingYaw);
      for (const part of this.partList) {
        part.body.position.y += 0.78;
        part.body.velocity.y = Math.max(part.body.velocity.y, 8.8);
        part.body.velocity.x += fx * 2.8;
        part.body.velocity.z += fz * 2.8;
      }
      this.justJumpedTimer = 0.22;
    }
  }

  public releaseCling(climbUp: boolean): void {
    for (const c of this.clingConstraints) {
      this.world.removeConstraint(c);
    }
    this.clingConstraints = [];
    const hadCling = this.isClinging;
    this.isClinging = false;
    this.clingBody = null;
    if (hadCling) {
      this.clingCooldown = 0.55;
    }
    if (climbUp && hadCling) {
      this.isLimp = false;
      this.stunTimer = 0;
      const climbVel = 11.4 * Math.sqrt(this.currentScale);
      const pushX = -this.clingNormal.x * 5.4;
      const pushZ = -this.clingNormal.z * 5.4;
      for (const p of this.partList) {
        p.body.velocity.y = Math.max(p.body.velocity.y, climbVel);
        p.body.velocity.x = pushX;
        p.body.velocity.z = pushZ;
      }
      this.justJumpedTimer = 0.22;
    }
  }

  private tryFallWallOrObstacleGrab(): boolean {
    if (
      this.grounded ||
      this.isClinging ||
      this.clingCooldown > 0 ||
      this.seatedVehicle ||
      this.grabbedBody
    ) {
      return false;
    }

    const pelvis = this.parts.pelvis.body;
    const torso = this.parts.torso.body;
    // Trigger when falling downward past walls, ledges, or obstacles
    if (pelvis.velocity.y > -1.6) return false;

    const probeY = torso.position.y + 0.25 * this.currentScale;
    const reach = 1.42 * this.currentScale;

    let bestDist = Infinity;
    let bestBody: CANNON.Body | null = null;
    const bestHitPoint = new CANNON.Vec3();
    const bestNormal = new CANNON.Vec3();

    // 8 radial directions + 4 downward-edge directions to catch platform rims & moving obstacles
    const dirs: [number, number, number][] = [
      [0, 0, -1],
      [0.707, 0, -0.707],
      [-0.707, 0, -0.707],
      [1, 0, 0],
      [-1, 0, 0],
      [0.707, 0, 0.707],
      [-0.707, 0, 0.707],
      [0, 0, 1],
      [0, -0.5, -0.866],
      [0.866, -0.5, 0],
      [-0.866, -0.5, 0],
      [0, -0.5, 0.866],
    ];

    for (const [dx, dy, dz] of dirs) {
      _cannonRayFrom.set(torso.position.x, probeY, torso.position.z);
      _cannonRayTo.set(
        torso.position.x + dx * reach,
        probeY + dy * reach,
        torso.position.z + dz * reach,
      );
      this.world.raycastAll(
        _cannonRayFrom,
        _cannonRayTo,
        {
          collisionFilterMask: GROUP_WORLD | GROUP_PROPS,
          skipBackfaces: true,
        },
        (res) => {
          if (!res.body || !res.body.collisionResponse) return;
          // For flat static floors directly below, don't cling; cling to walls/ledges/sides or ANY obstacle/kinematic/dynamic body!
          const isDynamicOrKinematic = res.body.type !== CANNON.Body.STATIC;
          const isWallOrEdge =
            Math.abs(res.hitNormalWorld.y) < 0.72 ||
            res.hitPointWorld.y > pelvis.position.y + 0.1 * this.currentScale;
          if (!isDynamicOrKinematic && !isWallOrEdge) return;

          const dist = res.distance;
          if (dist < bestDist) {
            bestDist = dist;
            bestBody = res.body;
            bestHitPoint.copy(res.hitPointWorld);
            bestNormal.copy(res.hitNormalWorld);
          }
        },
      );
    }

    if (!bestBody) return false;

    const targetBody = bestBody as CANNON.Body;
    // Convert hit point & slight shoulder spread into targetBody's local frame so hands stay locked even on moving hammers/spinners!
    const sideX = -bestNormal.z;
    const sideZ = bestNormal.x;
    const sideLen = Math.hypot(sideX, sideZ);
    const sx = sideLen > 0.05 ? (sideX / sideLen) * 0.24 * this.currentScale : 0.24 * this.currentScale;
    const sz = sideLen > 0.05 ? (sideZ / sideLen) * 0.24 * this.currentScale : 0;

    const worldAnchorL = new CANNON.Vec3(bestHitPoint.x - sx, bestHitPoint.y, bestHitPoint.z - sz);
    const worldAnchorR = new CANNON.Vec3(bestHitPoint.x + sx, bestHitPoint.y, bestHitPoint.z + sz);
    const localAnchorL = targetBody.pointToLocalFrame(worldAnchorL);
    const localAnchorR = targetBody.pointToLocalFrame(worldAnchorR);

    _handOffsetL.set(0, -0.12 * this.currentScale, 0);
    _handOffsetR.set(0, -0.12 * this.currentScale, 0);

    const cL = new CANNON.PointToPointConstraint(
      this.parts.lowerArmL.body,
      _handOffsetL,
      targetBody,
      localAnchorL,
      190 * this.currentScale,
    );
    const cR = new CANNON.PointToPointConstraint(
      this.parts.lowerArmR.body,
      _handOffsetR,
      targetBody,
      localAnchorR,
      190 * this.currentScale,
    );
    this.world.addConstraint(cL);
    this.world.addConstraint(cR);
    this.clingConstraints = [cL, cR];
    this.clingBody = targetBody;
    this.isClinging = true;
    this.clingNormal.set(bestNormal.x, 0, bestNormal.z);
    if (this.clingNormal.lengthSq() > 0.01) {
      this.clingNormal.normalize();
      this.facingYaw = Math.atan2(this.clingNormal.x, this.clingNormal.z);
    } else {
      this.clingNormal.set(0, 0, 1);
    }
    // Arrest downward plunge slightly on hand catch
    pelvis.velocity.y *= 0.25;
    torso.velocity.y *= 0.25;
    return true;
  }

  public tryGrab(candidates: CANNON.Body[], maxDist?: number): CANNON.Body | null {
    if (this.isLimp) return null;
    if (this.grabbedBody) {
      this.throwGrabbed();
      return null;
    }

    const pelvisPos = this.parts.pelvis.body.position;
    let bestBody: CANNON.Body | null = null;
    let bestDist = (maxDist ?? 2.6) * this.currentScale;

    for (const b of candidates) {
      if (b.mass <= 0) continue;
      const dx = b.position.x - pelvisPos.x;
      const dy = b.position.y - pelvisPos.y;
      const dz = b.position.z - pelvisPos.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < bestDist) {
        bestDist = d;
        bestBody = b;
      }
    }

    if (!bestBody) return null;

    // Exclude ragdoll self-collision while object is held so crates/bosses never jam the player
    this.grabbedOriginalMask = bestBody.collisionFilterMask;
    bestBody.collisionFilterMask = bestBody.collisionFilterMask & ~GROUP_RAGDOLL;

    // Position safely in front of chest and link both hands
    const fx = -Math.sin(this.facingYaw);
    const fz = -Math.cos(this.facingYaw);
    const holdDist = (0.88 + Math.min(1.15, (bestBody.boundingRadius || 0.5) * 0.55)) * this.currentScale;
    bestBody.position.set(
      pelvisPos.x + fx * holdDist,
      pelvisPos.y + 0.55 * this.currentScale,
      pelvisPos.z + fz * holdDist,
    );
    bestBody.velocity.set(
      this.parts.pelvis.body.velocity.x,
      this.parts.pelvis.body.velocity.y,
      this.parts.pelvis.body.velocity.z,
    );
    bestBody.angularVelocity.set(0, 0, 0);

    _handOffsetL.set(0, -0.12 * this.currentScale, 0);
    _handOffsetR.set(0, -0.12 * this.currentScale, 0);
    const gripForce = Math.max(110, bestBody.mass * 12) * this.currentScale;

    const cL = new CANNON.PointToPointConstraint(
      this.parts.lowerArmL.body,
      _handOffsetL,
      bestBody,
      new CANNON.Vec3(-0.22, 0, 0.15),
      gripForce,
    );
    const cR = new CANNON.PointToPointConstraint(
      this.parts.lowerArmR.body,
      _handOffsetR,
      bestBody,
      new CANNON.Vec3(0.22, 0, 0.15),
      gripForce,
    );
    this.world.addConstraint(cL);
    this.world.addConstraint(cR);
    this.grabConstraints = [cL, cR];
    this.grabbedBody = bestBody;
    return bestBody;
  }

  public throwGrabbed(): boolean {
    if (!this.grabbedBody) return false;
    const body = this.grabbedBody;
    this.releaseGrab();

    const fx = -Math.sin(this.facingYaw);
    const fz = -Math.cos(this.facingYaw);
    const throwSpeed = 16.5 * Math.max(1, this.currentScale);
    body.velocity.set(
      this.parts.pelvis.body.velocity.x + fx * throwSpeed,
      5.5,
      this.parts.pelvis.body.velocity.z + fz * throwSpeed,
    );
    body.angularVelocity.set(Math.random() * 5, Math.random() * 5, Math.random() * 5);
    return true;
  }

  public releaseGrab(): void {
    for (const c of this.grabConstraints) {
      this.world.removeConstraint(c);
    }
    this.grabConstraints = [];
    if (this.grabbedBody && this.grabbedOriginalMask !== null) {
      this.grabbedBody.collisionFilterMask = this.grabbedOriginalMask;
    }
    this.grabbedBody = null;
    this.grabbedOriginalMask = null;
  }

  public triggerPunch(superStrength: boolean, dynamicTargets: CANNON.Body[]): boolean {
    if (this.isLimp || this.punchTimer > 0) return false;
    this.punchTimer = 0.28;
    const fx = -Math.sin(this.facingYaw);
    const fz = -Math.cos(this.facingYaw);

    // Lunge right arm and torso slightly
    const forceMult = superStrength ? 2.4 : 1.0;
    this.parts.lowerArmR.body.applyImpulse(
      new CANNON.Vec3(fx * 35 * forceMult, 8, fz * 35 * forceMult),
    );
    this.parts.torso.body.applyImpulse(
      new CANNON.Vec3(fx * 30 * forceMult, 5, fz * 30 * forceMult),
    );

    const origin = this.parts.torso.body.position;
    let hitSomething = false;
    for (const b of dynamicTargets) {
      if (b.mass <= 0) continue;
      const dx = b.position.x - origin.x;
      const dy = b.position.y - origin.y;
      const dz = b.position.z - origin.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 2.2 * this.currentScale) {
        const power = superStrength ? 260 : 85;
        b.applyImpulse(new CANNON.Vec3(fx * power, superStrength ? 110 : 35, fz * power));
        hitSomething = true;
      }
    }
    return hitSomething;
  }

  public applyExplosionImpulse(center: THREE.Vector3, radius: number, strength: number): void {
    for (const part of this.partList) {
      const dx = part.body.position.x - center.x;
      const dy = part.body.position.y - center.y + 0.4;
      const dz = part.body.position.z - center.z;
      const dist = Math.max(0.5, Math.hypot(dx, dy, dz));
      if (dist < radius) {
        const falloff = 1 - dist / radius;
        const mag = strength * falloff * (part.baseMass / 6);
        part.body.applyImpulse(
          new CANNON.Vec3((dx / dist) * mag, (dy / dist) * mag + mag * 0.45, (dz / dist) * mag),
        );
      }
    }
    this.stunTimer = Math.max(this.stunTimer, 0.75);
  }

  private sampleGround(
    x: number,
    y: number,
    z: number,
  ): { hit: boolean; y: number; body: CANNON.Body | null } {
    const offsets: [number, number][] = [
      [0, 0],
      [-0.18 * this.currentScale, 0],
      [0.18 * this.currentScale, 0],
      [0, -0.14 * this.currentScale],
    ];
    let bestY = -Infinity;
    let bestBody: CANNON.Body | null = null;
    const maxDrop = 1.2 * this.currentScale;

    for (const [ox, oz] of offsets) {
      _cannonRayFrom.set(x + ox, y, z + oz);
      _cannonRayTo.set(x + ox, y - maxDrop, z + oz);
      this.world.raycastAll(
        _cannonRayFrom,
        _cannonRayTo,
        {
          collisionFilterMask: GROUP_WORLD | GROUP_PROPS,
          skipBackfaces: true,
        },
        (res) => {
          if (!res.body || res.body === this.grabbedBody || !res.body.collisionResponse) return;
          if (res.hitPointWorld.y > bestY) {
            bestY = res.hitPointWorld.y;
            bestBody = res.body;
          }
        },
      );
    }

    return { hit: bestBody !== null, y: bestY, body: bestBody };
  }

  public step(
    dt: number,
    moveInput: { x: number; z: number },
    cameraYaw: number,
    jumpJustPressed: boolean,
    jumpHeld: boolean,
    lowGrav: boolean,
    surfaceFinder: (body: CANNON.Body) => 'normal' | 'ice' | 'trampoline' | 'bridge',
    speedMult = 1,
    jumpMult = 1,
  ): { jumped: boolean; bouncedTrampoline: boolean; grabbedWall: boolean; climbedWall: boolean } {
    if (this.stunTimer > 0) this.stunTimer = Math.max(0, this.stunTimer - dt);
    if (this.punchTimer > 0) this.punchTimer = Math.max(0, this.punchTimer - dt);
    if (this.justJumpedTimer > 0) this.justJumpedTimer = Math.max(0, this.justJumpedTimer - dt);
    if (this.clingCooldown > 0) this.clingCooldown = Math.max(0, this.clingCooldown - dt);
    if (jumpJustPressed) this.jumpBufferTimer = 0.14;
    else if (this.jumpBufferTimer > 0) this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);

    const pelvis = this.parts.pelvis.body;
    const torso = this.parts.torso.body;
    const head = this.parts.head.body;

    // If seated in a drivable vehicle, stabilize upper body & reach for steering wheel
    if (this.seatedVehicle) {
      this.grounded = false;
      this.coyoteTimer = 0;
      const vq = this.seatedVehicle.body.quaternion;
      _currQuat.set(vq.x, vq.y, vq.z, vq.w);
      _forward.set(0, 0, -1).applyQuaternion(_currQuat);
      this.facingYaw = Math.atan2(-_forward.x, -_forward.z);

      this.applyUprightTorque(pelvis, this.facingYaw, 0, 260, 22);
      this.applyUprightTorque(torso, this.facingYaw, -0.1, 280, 24);
      this.applyUprightTorque(head, this.facingYaw, 0, 220, 20);
      this.applyUprightTorque(this.parts.upperArmL.body, this.facingYaw, -1.05, 190, 16);
      this.applyUprightTorque(this.parts.upperArmR.body, this.facingYaw, -1.05, 190, 16);
      this.applyUprightTorque(this.parts.upperLegL.body, this.facingYaw, -1.15, 170, 16);
      this.applyUprightTorque(this.parts.upperLegR.body, this.facingYaw, -1.15, 170, 16);
      return { jumped: false, bouncedTrampoline: false, grabbedWall: false, climbedWall: false };
    }

    // If currently clinging to a wall/ledge/obstacle
    if (this.isClinging) {
      if (!this.clingBody || !this.world.bodies.includes(this.clingBody)) {
        this.releaseCling(false);
      } else {
        this.grounded = false;
        this.coyoteTimer = 0;
        if (jumpJustPressed) {
          this.releaseCling(true);
          return { jumped: false, bouncedTrampoline: false, grabbedWall: false, climbedWall: true };
        }

        // Raise arms overhead while clinging & allow slight leg kick/swing with WASD
        this.applyUprightTorque(pelvis, this.facingYaw, 0, 150, 18);
        this.applyUprightTorque(torso, this.facingYaw, 0.08, 170, 18);
        this.applyUprightTorque(head, this.facingYaw, 0, 150, 16);
        this.applyUprightTorque(this.parts.upperArmL.body, this.facingYaw, -2.55, 220, 18);
        this.applyUprightTorque(this.parts.upperArmR.body, this.facingYaw, -2.55, 220, 18);
        this.applyUprightTorque(this.parts.upperLegL.body, this.facingYaw, 0.25, 120, 14);
        this.applyUprightTorque(this.parts.upperLegR.body, this.facingYaw, -0.15, 120, 14);

        if (Math.abs(moveInput.x) > 0.05 || Math.abs(moveInput.z) > 0.05) {
          _forward.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
          _right.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
          const sx = _forward.x * -moveInput.z + _right.x * moveInput.x;
          const sz = _forward.z * -moveInput.z + _right.z * moveInput.x;
          pelvis.force.x += sx * 280 * this.currentScale;
          pelvis.force.z += sz * 280 * this.currentScale;
        }
        return { jumped: false, bouncedTrampoline: false, grabbedWall: false, climbedWall: false };
      }
    }

    // Multi-point ground raycast below pelvis (ignores held props & non-solid glass triggers)
    const groundHit = this.sampleGround(pelvis.position.x, pelvis.position.y, pelvis.position.z);

    let bouncedTrampoline = false;
    if (groundHit.hit && groundHit.body) {
      this.grounded = true;
      this.groundY = groundHit.y;
      this.coyoteTimer = 0.12;
      this.groundSurface = surfaceFinder(groundHit.body);
    } else {
      this.grounded = false;
      this.groundSurface = 'normal';
      if (this.coyoteTimer > 0) this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    // Fall-grab walls & obstacles automatically when falling!
    let grabbedWall = false;
    if (!this.grounded && this.tryFallWallOrObstacleGrab()) {
      grabbedWall = true;
      return { jumped: false, bouncedTrampoline: false, grabbedWall, climbedWall: false };
    }

    // Trampoline automatic mega-bounce check
    if (
      this.grounded &&
      this.groundSurface === 'trampoline' &&
      pelvis.velocity.y < 14 &&
      pelvis.position.y - this.groundY < 1.12 * this.currentScale
    ) {
      const bounceVel = 18.5 * (lowGrav ? 1.18 : 1);
      for (const p of this.partList) {
        p.body.velocity.y = Math.max(p.body.velocity.y, bounceVel);
      }
      bouncedTrampoline = true;
      this.coyoteTimer = 0;
      this.justJumpedTimer = 0.22;
    }

    let jumped = false;

    // Active Ragdoll stabilization & movement
    if (!this.isLimp && this.stunTimer <= 0) {
      let totalMass = 0;
      for (const p of this.partList) totalMass += p.body.mass;
      const gravityY = Math.abs(this.world.gravity.y);

      // Desired world move direction from cameraYaw
      _forward.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
      _right.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));

      const moveDirX = _forward.x * -moveInput.z + _right.x * moveInput.x;
      const moveDirZ = _forward.z * -moveInput.z + _right.z * moveInput.x;
      const inputLen = Math.hypot(moveDirX, moveDirZ);
      const nx = inputLen > 0.01 ? moveDirX / inputLen : 0;
      const nz = inputLen > 0.01 ? moveDirZ / inputLen : 0;

      if (inputLen > 0.05) {
        const desiredYaw = Math.atan2(-nx, -nz);
        let diff = desiredYaw - this.facingYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.facingYaw += diff * Math.min(1, dt * 14);
      }

      // Gravity-compensated ride-height PD spring when grounded and not ascending from jump
      if (this.grounded && this.justJumpedTimer <= 0 && pelvis.velocity.y < 5.0) {
        const targetY = this.groundY + 0.86 * this.currentScale;
        const heightErr = targetY - pelvis.position.y;
        const weightN = totalMass * gravityY;
        const springF = weightN + (heightErr * 42 - pelvis.velocity.y * 11) * totalMass;
        const clampedY = Math.min(weightN * 3.4, Math.max(-weightN * 0.2, springF));
        pelvis.force.y += clampedY * 0.55;
        torso.force.y += clampedY * 0.45;
      }

      // Horizontal run & steering PD velocity tracking
      const maxSpeed =
        (this.currentScale > 1.2 ? 11.2 : 12.6) *
        (this.groundSurface === 'ice' ? 1.35 : 1) *
        speedMult;

      if (inputLen > 0.05) {
        const targetVx = nx * maxSpeed;
        const targetVz = nz * maxSpeed;
        const gain = this.grounded ? (this.groundSurface === 'ice' ? 2.4 : 11.5) : 3.8;
        let fx = (targetVx - pelvis.velocity.x) * totalMass * gain;
        let fz = (targetVz - pelvis.velocity.z) * totalMass * gain;
        const maxF =
          totalMass * (this.grounded ? (this.groundSurface === 'ice' ? 14 : 58) : 22) * speedMult;
        const fMag = Math.hypot(fx, fz);
        if (fMag > maxF) {
          fx = (fx / fMag) * maxF;
          fz = (fz / fMag) * maxF;
        }
        pelvis.force.x += fx * 0.55;
        pelvis.force.z += fz * 0.55;
        torso.force.x += fx * 0.38;
        torso.force.z += fz * 0.38;
        head.force.x += fx * 0.07;
        head.force.z += fz * 0.07;
      } else if (this.grounded) {
        // Active stopping brake when no input
        const brakeGain = this.groundSurface === 'ice' ? 0.5 : 8.5;
        let fx = -pelvis.velocity.x * totalMass * brakeGain;
        let fz = -pelvis.velocity.z * totalMass * brakeGain;
        const maxBrake = totalMass * (this.groundSurface === 'ice' ? 8 : 42);
        const bMag = Math.hypot(fx, fz);
        if (bMag > maxBrake) {
          fx = (fx / bMag) * maxBrake;
          fz = (fz / bMag) * maxBrake;
        }
        pelvis.force.x += fx * 0.55;
        pelvis.force.z += fz * 0.55;
        torso.force.x += fx * 0.45;
        torso.force.z += fz * 0.45;
      }

      // Jump with coyote time & input buffering
      if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
        const jumpVel = (lowGrav ? 13.8 : 11.2) * Math.sqrt(this.currentScale) * jumpMult;
        for (const p of this.partList) {
          p.body.velocity.y = Math.max(p.body.velocity.y, jumpVel);
        }
        this.jumpBufferTimer = 0;
        this.coyoteTimer = 0;
        this.justJumpedTimer = 0.18;
        jumped = true;
      }

      // Variable jump height cut if jump released early while rising
      if (!jumpHeld && pelvis.velocity.y > 4.0 && !bouncedTrampoline && this.justJumpedTimer <= 0) {
        pelvis.velocity.y *= 0.93;
        torso.velocity.y *= 0.93;
      }

      // PD Upright & Facing Balance Torques on Pelvis, Torso, Head (inertia-scaled rad/s^2)
      const leanPitch = inputLen > 0.05 ? -0.18 : 0;
      this.applyUprightTorque(pelvis, this.facingYaw, leanPitch * 0.5, 280, 22);
      this.applyUprightTorque(torso, this.facingYaw, leanPitch, 300, 24);
      this.applyUprightTorque(head, this.facingYaw, 0, 240, 20);

      // Gait cycle synchronized to actual horizontal speed
      const horizSpeed = Math.hypot(pelvis.velocity.x, pelvis.velocity.z);
      if (this.grounded && horizSpeed > 0.6) {
        this.stridePhase += horizSpeed * dt * 2.1;
        const swing = Math.sin(this.stridePhase) * 0.65;
        this.applyUprightTorque(this.parts.upperLegL.body, this.facingYaw, swing, 220, 18);
        this.applyUprightTorque(this.parts.upperLegR.body, this.facingYaw, -swing, 220, 18);
        if (!this.grabbedBody) {
          this.applyUprightTorque(this.parts.upperArmL.body, this.facingYaw, -swing * 0.85, 160, 16);
          this.applyUprightTorque(this.parts.upperArmR.body, this.facingYaw, swing * 0.85, 160, 16);
        }
      } else if (!this.grounded) {
        // Slight mid-air tuck / flail
        this.applyUprightTorque(this.parts.upperLegL.body, this.facingYaw, 0.35, 140, 14);
        this.applyUprightTorque(this.parts.upperLegR.body, this.facingYaw, -0.2, 140, 14);
      } else {
        // Idle stance straight legs
        this.applyUprightTorque(this.parts.upperLegL.body, this.facingYaw, 0, 200, 18);
        this.applyUprightTorque(this.parts.upperLegR.body, this.facingYaw, 0, 200, 18);
      }

      // Hold arms forward (-Z) when grabbing an object
      if (this.grabbedBody) {
        this.applyUprightTorque(this.parts.upperArmL.body, this.facingYaw, -1.15, 220, 18);
        this.applyUprightTorque(this.parts.upperArmR.body, this.facingYaw, -1.15, 220, 18);
      }
    }

    return { jumped, bouncedTrampoline, grabbedWall, climbedWall: false };
  }

  private applyUprightTorque(
    body: CANNON.Body,
    yaw: number,
    pitch: number,
    stiffness: number,
    damping: number,
  ): void {
    _euler.set(pitch, yaw, 0, 'YXZ');
    _targetQuat.setFromEuler(_euler);
    _currQuat.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
    _deltaQuat.copy(_targetQuat).multiply(_currQuat.invert());
    if (_deltaQuat.w < 0) {
      _deltaQuat.set(-_deltaQuat.x, -_deltaQuat.y, -_deltaQuat.z, -_deltaQuat.w);
    }
    const w = Math.min(1, Math.max(-1, _deltaQuat.w));
    const angle = 2 * Math.acos(w);
    const s = Math.sqrt(Math.max(0.0001, 1 - w * w));

    let ax = -body.angularVelocity.x * damping;
    let ay = -body.angularVelocity.y * damping;
    let az = -body.angularVelocity.z * damping;

    if (angle > 0.004) {
      _axis.set(_deltaQuat.x / s, _deltaQuat.y / s, _deltaQuat.z / s);
      ax += _axis.x * angle * stiffness;
      ay += _axis.y * angle * stiffness;
      az += _axis.z * angle * stiffness;
    }

    // Clamp angular acceleration to keep joints calm under extreme collisions
    const maxAlpha = 420;
    const alphaMag = Math.hypot(ax, ay, az);
    if (alphaMag > maxAlpha) {
      const k = maxAlpha / alphaMag;
      ax *= k;
      ay *= k;
      az *= k;
    }

    body.torque.x += ax * body.inertia.x;
    body.torque.y += ay * body.inertia.y;
    body.torque.z += az * body.inertia.z;
  }

  public syncMeshes(): void {
    for (const part of this.partList) {
      part.mesh.position.set(
        part.body.position.x,
        part.body.position.y,
        part.body.position.z,
      );
      part.mesh.quaternion.set(
        part.body.quaternion.x,
        part.body.quaternion.y,
        part.body.quaternion.z,
        part.body.quaternion.w,
      );
    }
  }

  public getPosition(out: THREE.Vector3): THREE.Vector3 {
    const p = this.parts.pelvis.body.position;
    return out.set(p.x, p.y, p.z);
  }

  public getSpeed(): number {
    const v = this.parts.pelvis.body.velocity;
    return Math.hypot(v.x, v.y, v.z);
  }

  public getUpVector(out: THREE.Vector3): THREE.Vector3 {
    const q = this.parts.torso.body.quaternion;
    _currQuat.set(q.x, q.y, q.z, q.w);
    return out.copy(_up).applyQuaternion(_currQuat);
  }

  public dispose(): void {
    this.dismountVehicle(false);
    this.releaseCling(false);
    this.releaseGrab();
    for (const part of this.partList) {
      this.world.removeBody(part.body);
    }
    this.primaryMat.dispose();
    this.secondaryMat.dispose();
    this.accentMat.dispose();
    this.visorMat.dispose();
    this.whiteDetailMat.dispose();
  }
}
