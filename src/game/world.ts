import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { SoundEngine } from './audio';
import {
  createInitialCursor,
  generateChunkBatch,
  mulberry32,
  type LevelPlanCursor,
} from './levelGen';
import { getFriendDef, getSkinDef, getTrailDef, POWERUP_META } from './progression';
import {
  ActiveRagdoll,
  GROUP_PROPS,
  GROUP_RAGDOLL,
  GROUP_WORLD,
} from './ragdoll';
import { WipeoutReplaySystem } from './replay';
import { createToyBoxTextures, type ToyBoxTextures } from './textures';
import type {
  ActivePowerUpState,
  BossHudState,
  BossKind,
  ChunkBlueprint,
  FriendId,
  GamePhase,
  HudSnapshot,
  PowerUpType,
  SkinId,
  TrailId,
  VehicleKind,
} from './types';

interface PooledParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  life: number;
  maxLife: number;
  gravity: number;
  rotSpeed: number;
  rot: number;
  color: THREE.Color;
}

interface DynamicProp {
  id: number;
  kind: 'crate' | 'barrel' | 'cart' | 'cannonball';
  body: CANNON.Body;
  mesh: THREE.Group;
  exploded?: boolean;
  pendingExplode?: boolean;
  wheels?: THREE.Mesh[];
  ttl?: number;
}

interface BreakableGlass {
  body: CANNON.Body;
  mesh: THREE.Group;
  broken: boolean;
  x: number;
  y: number;
  z: number;
  h: number;
}

interface CollapsingTile {
  body: CANNON.Body;
  mesh: THREE.Mesh;
  triggered: boolean;
  timer: number;
  collapseDelay: number;
  fallen: boolean;
  basePos: THREE.Vector3;
}

interface KinematicHazard {
  kind: 'hammer' | 'spinner';
  body: CANNON.Body;
  mesh: THREE.Group;
  pivot: THREE.Vector3;
  armLength: number;
  speed: number;
  phase: number;
  amplitude: number;
}

interface CannonActor {
  group: THREE.Group;
  muzzleGlow: THREE.Mesh;
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  cooldown: number;
  interval: number;
  telegraphing: boolean;
}

interface CollectibleItem {
  kind: 'coin' | 'powerup' | 'heart';
  powerUpType?: PowerUpType;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  collected: boolean;
}

interface CheckpointGate {
  index: number;
  z: number;
  respawnPos: THREE.Vector3;
  archMesh: THREE.Group;
  flagMat: THREE.MeshStandardMaterial;
  activated: boolean;
}

interface VehicleActor {
  id: number;
  kind: VehicleKind;
  body: CANNON.Body;
  mesh: THREE.Group;
  wheels: THREE.Mesh[];
  thrusters: THREE.Mesh[];
  hopCooldown: number;
  steerVisual: number;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  origin: THREE.Vector3;
  radius: number;
  maxRadius: number;
  speed: number;
  hitPlayer: boolean;
  done: boolean;
}

interface BossActor {
  kind: BossKind;
  name: string;
  subtitle: string;
  hp: number;
  maxHp: number;
  body: CANNON.Body;
  headBody: CANNON.Body;
  armLBody: CANNON.Body;
  armRBody: CANNON.Body;
  constraints: CANNON.Constraint[];
  rotorBody?: CANNON.Body;
  mesh: THREE.Group;
  headMesh: THREE.Group;
  armLMesh: THREE.Group;
  armRMesh: THREE.Group;
  rotorMesh?: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  barrierBody: CANNON.Body;
  barrierMesh: THREE.Group;
  arenaCenter: THREE.Vector3;
  arenaHalfW: number;
  arenaHalfD: number;
  yaw: number;
  aiPhase: 'idle' | 'telegraph' | 'attack' | 'stunned';
  phaseTimer: number;
  attackCount: number;
  flashTimer: number;
  ragdollTimer: number;
  koTimer: number;
  defeated: boolean;
  shockwaves: ShockwaveRing[];
}

interface BuddyAlly {
  mesh: THREE.Group;
  visorMat: THREE.MeshStandardMaterial;
  shieldRing: THREE.Mesh;
  beamMesh: THREE.Mesh;
  beamMat: THREE.MeshBasicMaterial;
  beamTimer: number;
  beamFrom: THREE.Vector3;
  beamTo: THREE.Vector3;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  thrusterFlame: THREE.Object3D;
  pos: THREE.Vector3;
  zapCooldown: number;
  attackCooldown: number;
  pulseCooldown: number;
  healCooldown: number;
  rescueCooldown: number;
}

interface ChunkInstance {
  blueprint: ChunkBlueprint;
  group: THREE.Group;
  staticBodies: CANNON.Body[];
  surfaceTypes: Map<CANNON.Body, 'normal' | 'ice' | 'trampoline' | 'bridge'>;
  hazards: KinematicHazard[];
  collapsingTiles: CollapsingTile[];
  cannons: CannonActor[];
  glasses: BreakableGlass[];
  props: DynamicProp[];
  vehicles: VehicleActor[];
  boss?: BossActor;
  collectibles: CollectibleItem[];
  checkpointGate?: CheckpointGate;
  cameraColliders: THREE.Object3D[];
}

// Pre-allocated scratch math objects (zero GC in render loop)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3C = new THREE.Vector3();
const _vQuat = new THREE.Quaternion();
const _vQuatInv = new THREE.Quaternion();
const _vEuler = new THREE.Euler();
const _vTargetQuat = new THREE.Quaternion();
const _vDeltaQuat = new THREE.Quaternion();
const _vAxis = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _raycaster = new THREE.Raycaster();
const _rayDir = new THREE.Vector3();
const _vRayFrom = new CANNON.Vec3();
const _vRayTo = new CANNON.Vec3();

const PARTICLE_POOL_SIZE = 240;

export class GameWorld {
  private readonly container: HTMLElement;
  private readonly sound: SoundEngine;
  private readonly onHudUpdate: (snapshot: HudSnapshot) => void;
  private readonly onRunEnd: (summary: {
    distance: number;
    checkpoints: number;
    runCoins: number;
    peakWipeoutImpact: number;
  }) => void;

  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly textures: ToyBoxTextures;

  // Physics world & materials
  private readonly world: CANNON.World;
  private readonly defaultPhysMat = new CANNON.Material('default');
  private readonly ragdollPhysMat = new CANNON.Material('ragdoll');
  private readonly footPhysMat = new CANNON.Material('foot');
  private readonly icePhysMat = new CANNON.Material('ice');
  private readonly trampolinePhysMat = new CANNON.Material('trampoline');
  private readonly vehiclePhysMat = new CANNON.Material('vehicle');

  // Deferred post-step queues (never mutate world.bodies inside collide listeners)
  private pendingGlassBreaks: BreakableGlass[] = [];
  private pendingBarrelDetonations: DynamicProp[] = [];
  private physicsAccum = 0;

  private readonly sunLight: THREE.DirectionalLight;
  private readonly contactShadow: THREE.Mesh;
  private readonly skyCloudsGroup = new THREE.Group();

  // Particle InstancedMesh
  private readonly particleMesh: THREE.InstancedMesh;
  private readonly particles: PooledParticle[] = [];
  private particleCursor = 0;

  // Game & Ragdoll state
  private ragdoll: ActiveRagdoll;
  private readonly replay = new WipeoutReplaySystem();
  private phase: GamePhase = 'title';
  private skinId: SkinId;
  private trailId: TrailId;
  private friendId: FriendId;

  // Procedural level streaming
  private levelCursor: LevelPlanCursor = createInitialCursor(1337);
  private activeChunks: ChunkInstance[] = [];
  private bodySurfaceLookup = new Map<CANNON.Body, 'normal' | 'ice' | 'trampoline' | 'bridge'>();
  private propIdSeq = 1;

  // Run telemetry
  private maxZReached = 0;
  private checkpointsPassed = 0;
  private runCoins = 0;
  private totalCoins = 0;
  private bestDistance = 0;
  private bestCheckpoints = 0;
  private hearts = 3;
  private readonly maxHearts = 3;
  private respawnPoint = new THREE.Vector3(0, 1.4, 0);
  private invulnTimer = 0;
  private peakWipeoutImpact = 0;

  // Slow-mo & Powerups & Buddy NPC Ally
  private slowMoActive = false;
  private slowMoEnergy = 100;
  private activePowerUp: ActivePowerUpState | null = null;
  private bannerText: string | null = null;
  private bannerTimer = 0;
  private buddy: BuddyAlly;
  private buddyStatus: string | null = null;
  private buddyStatusTimer = 0;

  // Camera & Juice
  private firstPerson = false;
  private camYaw = 0;
  private camPitch = 0.34;
  private camDistance = 7.4;
  private camCurrentPos = new THREE.Vector3(0, 5.5, 9);
  private camCurrentTarget = new THREE.Vector3(0, 1.5, 0);
  private camShakeTrauma = 0;
  private hitstopTimer = 0;
  private titleTourAngle = 0;
  private trailTimer = 0;

  // Input state
  private keys = new Set<string>();
  private justPressed = new Set<string>();
  private pointerDragging = false;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Loop management
  private frameId = 0;
  private disposed = false;
  private lastTimestamp = performance.now();
  private hudEmitAccum = 0;
  private simTime = 0;

  // Shared geometries/materials for dynamic props
  private readonly crateGeo = new THREE.BoxGeometry(0.95, 0.95, 0.95);
  private readonly crateMat: THREE.MeshStandardMaterial;
  private readonly barrelBodyGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.95, 14);
  private readonly barrelRingGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.16, 14);
  private readonly barrelMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    roughness: 0.42,
    metalness: 0.25,
  });
  private readonly barrelHazardMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    roughness: 0.35,
    metalness: 0.15,
  });
  private readonly glassMat: THREE.MeshPhysicalMaterial;
  private readonly safeMat: THREE.MeshStandardMaterial;
  private readonly checkpointMat: THREE.MeshStandardMaterial;
  private readonly hazardStripeMat: THREE.MeshStandardMaterial;
  private readonly iceMat: THREE.MeshStandardMaterial;
  private readonly trampolineMat: THREE.MeshStandardMaterial;
  private readonly woodBridgeMat = new THREE.MeshStandardMaterial({
    color: 0xfb923c,
    roughness: 0.68,
    metalness: 0.05,
  });

  constructor(opts: {
    container: HTMLElement;
    sound: SoundEngine;
    skinId: SkinId;
    trailId: TrailId;
    friendId: FriendId;
    totalCoins: number;
    bestDistance: number;
    bestCheckpoints: number;
    onHudUpdate: (snapshot: HudSnapshot) => void;
    onRunEnd: (summary: {
      distance: number;
      checkpoints: number;
      runCoins: number;
      peakWipeoutImpact: number;
    }) => void;
  }) {
    this.container = opts.container;
    this.sound = opts.sound;
    this.skinId = opts.skinId;
    this.trailId = opts.trailId;
    this.friendId = opts.friendId;
    this.totalCoins = opts.totalCoins;
    this.bestDistance = opts.bestDistance;
    this.bestCheckpoints = opts.bestCheckpoints;
    this.onHudUpdate = opts.onHudUpdate;
    this.onRunEnd = opts.onRunEnd;

    // 1. Software WebGL detection
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    // 2. Renderer setup
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(this.container.clientWidth || window.innerWidth, this.container.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    // 3. Scene, Environment & Horizon Fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x60a5fa);
    this.scene.fog = new THREE.Fog(0x93c5fd, 46, 138);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(
      60,
      (this.container.clientWidth || window.innerWidth) /
        (this.container.clientHeight || window.innerHeight),
      0.15,
      200,
    );

    // 4. Studio Warm/Cool Lighting Rig
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x64748b, 0.9);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfffbeb, 1.8);
    this.sunLight.position.set(18, 32, 16);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 90;
    const d = 24;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // 5. Procedural Textures & Shared Materials
    this.textures = createToyBoxTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.safeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.safePlatformMap,
      bumpMap: this.textures.safeBumpMap,
      bumpScale: 0.04,
      roughness: 0.65,
      metalness: 0.05,
    });
    this.checkpointMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.checkpointMap,
      roughness: 0.55,
      metalness: 0.08,
    });
    this.hazardStripeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.hazardChevronMap,
      roughness: 0.35,
      metalness: 0.18,
    });
    this.iceMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: this.textures.iceMap,
      roughness: 0.08,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    this.trampolineMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.trampolineMap,
      roughness: 0.42,
      metalness: 0.08,
    });
    this.crateMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.woodCrateMap,
      roughness: 0.72,
      metalness: 0.04,
    });
    this.glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xbae6fd,
      roughness: 0.08,
      metalness: 0.05,
      transmission: this.isSoftwareGl ? 0 : 0.85,
      transparent: true,
      opacity: this.isSoftwareGl ? 0.48 : 0.85,
      ior: 1.45,
      thickness: 0.25,
      depthWrite: false,
    });

    // 6. Distant Toy-Box Sky Backdrop (fluffy cloud rings & floating toy islands)
    this.buildSkyBackdrop();

    // 7. Contact Shadow Disc under Player
    this.contactShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.68, 20),
      new THREE.MeshBasicMaterial({
        map: this.textures.contactShadowMap,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      }),
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.contactShadow);

    // 8. Pooled Particle System
    const partGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
    const partMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.35,
      metalness: 0.1,
    });
    this.particleMesh = new THREE.InstancedMesh(partGeo, partMat, PARTICLE_POOL_SIZE);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        size: 0,
        life: 0,
        maxLife: 1,
        gravity: 12,
        rotSpeed: 0,
        rot: 0,
        color: new THREE.Color(0xffffff),
      });
      _dummy.position.set(0, -999, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
      this.particleMesh.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.particleMesh);

    // 9. Physics World & ContactMaterials
    this.world = new CANNON.World({
      gravity: new CANNON.Vec3(0, -22, 0),
      allowSleep: false,
    });
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    (this.world.solver as CANNON.GSSolver).iterations = 10;

    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.defaultPhysMat, this.ragdollPhysMat, {
        friction: 0.28,
        restitution: 0.12,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.defaultPhysMat, this.footPhysMat, {
        friction: 0.0,
        restitution: 0.0,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.icePhysMat, this.footPhysMat, {
        friction: 0.0,
        restitution: 0.0,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.trampolinePhysMat, this.footPhysMat, {
        friction: 0.05,
        restitution: 0.25,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.icePhysMat, this.ragdollPhysMat, {
        friction: 0.015,
        restitution: 0.08,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.trampolinePhysMat, this.ragdollPhysMat, {
        friction: 0.4,
        restitution: 0.85,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.icePhysMat, this.defaultPhysMat, {
        friction: 0.02,
        restitution: 0.12,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.trampolinePhysMat, this.defaultPhysMat, {
        friction: 0.35,
        restitution: 0.85,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.defaultPhysMat, this.defaultPhysMat, {
        friction: 0.45,
        restitution: 0.25,
      }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.icePhysMat, this.icePhysMat, {
        friction: 0.015,
        restitution: 0.08,
      }),
    );
    for (const surfMat of [
      this.defaultPhysMat,
      this.icePhysMat,
      this.trampolinePhysMat,
      this.ragdollPhysMat,
      this.vehiclePhysMat,
    ]) {
      this.world.addContactMaterial(
        new CANNON.ContactMaterial(this.vehiclePhysMat, surfMat, {
          friction: 0.0,
          restitution: 0.08,
        }),
      );
    }

    // 10. Active Ragdoll Player & Loyal Buddy-Bot Defender NPC
    this.ragdoll = new ActiveRagdoll(
      this.world,
      this.ragdollPhysMat,
      getSkinDef(this.skinId),
      (speed, pos) => this.handleRagdollImpact(speed, pos),
      this.footPhysMat,
    );
    this.scene.add(this.ragdoll.rootGroup);
    this.buddy = this.buildBuddyAlly(this.friendId);

    // 11. Build initial procedural course
    this.resetCourse(1337);

    // Pre-warm shaders on GPU devices
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 12. Bind window/canvas events
    this.bindEvents();

    // 13. Render initial frame immediately & start loop
    this.update(0.017);
    this.renderer.render(this.scene, this.camera);
    this.emitHud();
    this.scheduleNextTick();
  }

  private buildSkyBackdrop(): void {
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0,
    });
    const islandTopMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      roughness: 0.78,
    });
    const islandRockMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.85,
    });

    // Stylized cloud clusters & distant floating toy islands for rich depth
    const rng = mulberry32(77);
    for (let i = 0; i < 18; i++) {
      const cloud = new THREE.Group();
      const puffs = 3 + Math.floor(rng() * 3);
      for (let p = 0; p < puffs; p++) {
        const r = 1.6 + rng() * 1.4;
        const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), cloudMat);
        puff.position.set((p - 1.5) * 1.8, (rng() - 0.5) * 0.8, (rng() - 0.5) * 1.2);
        puff.scale.set(1.2, 0.75, 1.0);
        cloud.add(puff);
      }
      const side = i % 2 === 0 ? -1 : 1;
      cloud.position.set(
        side * (24 + rng() * 34),
        6 + rng() * 16,
        15 - i * 16,
      );
      this.skyCloudsGroup.add(cloud);
    }

    for (let i = 0; i < 8; i++) {
      const island = new THREE.Group();
      const radius = 3.5 + rng() * 3;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, radius * 1.5, 6), islandRockMat);
      cone.rotation.x = Math.PI;
      cone.position.y = -radius * 0.75;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.04, radius, 0.8, 6), islandTopMat);
      island.add(cone, cap);
      const side = i % 2 === 0 ? -1 : 1;
      island.position.set(
        side * (28 + rng() * 22),
        -4 - rng() * 8,
        -10 - i * 26,
      );
      this.skyCloudsGroup.add(island);
    }

    this.scene.add(this.skyCloudsGroup);
  }

  private buildBuddyAlly(friendId: FriendId, initialPos?: THREE.Vector3): BuddyAlly {
    const def = getFriendDef(friendId);
    const mesh = new THREE.Group();
    const primaryMat = new THREE.MeshStandardMaterial({
      color: def.primaryColor,
      roughness: 0.3,
      metalness: 0.24,
    });
    const secondaryMat = new THREE.MeshStandardMaterial({
      color: def.secondaryColor,
      roughness: 0.36,
      metalness: 0.12,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: def.accentColor,
      roughness: 0.26,
      metalness: 0.38,
    });
    const visorMat = new THREE.MeshStandardMaterial({
      color: def.beamColor,
      emissive: def.beamColor,
      emissiveIntensity: 0.92,
      roughness: 0.16,
    });
    const flameMat = new THREE.MeshStandardMaterial({
      color: friendId === 'gravity_owl' ? 0xc084fc : friendId === 'heal_drone' ? 0x4ade80 : 0xf97316,
      emissive: friendId === 'gravity_owl' ? 0xc084fc : friendId === 'heal_drone' ? 0x4ade80 : 0xf97316,
      emissiveIntensity: 0.95,
      roughness: 0.2,
    });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.2 });

    // Core hover chassis (+Z is facing direction for Object3D.lookAt)
    const body = new THREE.Mesh(
      friendId === 'heal_drone'
        ? new THREE.CylinderGeometry(0.42, 0.36, 0.44, 14)
        : friendId === 'gravity_owl'
          ? new THREE.CylinderGeometry(0.32, 0.38, 0.62, 12)
          : new THREE.BoxGeometry(0.68, 0.56, 0.56),
      primaryMat,
    );
    body.castShadow = true;
    const faceplate = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.34, 0.08), secondaryMat);
    faceplate.position.set(0, 0.03, 0.28);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.08), visorMat);
    visor.position.set(0, 0.05, 0.31);
    const jetPod = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.12, 0.2, 10), secondaryMat);
    jetPod.position.set(0, -0.34, 0);
    const thrusterFlame = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.34, 8), flameMat);
    thrusterFlame.rotation.x = Math.PI;
    thrusterFlame.position.set(0, -0.54, 0);

    const armL = new THREE.Group();
    armL.position.set(-0.46, -0.02, 0.16);
    const armR = new THREE.Group();
    armR.position.set(0.46, -0.02, 0.16);

    // Distinct silhouette details per companion friend
    if (friendId === 'buddy_bot') {
      const antennaStem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.28, 8), secondaryMat);
      antennaStem.position.set(0, 0.4, 0);
      const antennaBulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), accentMat);
      antennaBulb.position.set(0, 0.54, 0);
      mesh.add(antennaStem, antennaBulb);
      armL.add(new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), accentMat));
      armR.add(new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), accentMat));
    } else if (friendId === 'shield_bear') {
      const earL = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), primaryMat);
      earL.position.set(-0.24, 0.34, 0.05);
      const earR = earL.clone();
      earR.position.x = 0.24;
      const snout = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.16), secondaryMat);
      snout.position.set(0, -0.06, 0.32);
      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), darkMat);
      nose.position.set(0, -0.02, 0.4);
      mesh.add(earL, earR, snout, nose);

      const shieldPlate = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.46, 0.36), accentMat);
      shieldPlate.position.set(-0.08, 0.02, 0.1);
      armL.add(shieldPlate);
      armR.add(new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 10), primaryMat));
    } else if (friendId === 'turbo_fox') {
      const earL = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.34, 6), primaryMat);
      earL.position.set(-0.22, 0.42, 0.05);
      earL.rotation.z = 0.2;
      const earR = earL.clone();
      earR.position.x = 0.22;
      earR.rotation.z = -0.2;
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.54, 8), secondaryMat);
      tail.position.set(0, -0.05, -0.45);
      tail.rotation.x = -Math.PI * 0.65;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, 0.35), accentMat);
      fin.position.set(0, 0.34, -0.08);
      mesh.add(earL, earR, tail, fin);

      armL.add(new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), secondaryMat));
      armR.add(new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), secondaryMat));
    } else if (friendId === 'heal_drone') {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8), secondaryMat);
      dome.position.set(0, 0.22, 0);
      const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.28, 0.06), accentMat);
      crossV.position.set(0, 0.04, 0.41);
      const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.11, 0.06), accentMat);
      crossH.position.set(0, 0.04, 0.41);
      mesh.add(dome, crossV, crossH);

      const rotorOffsets: [number, number][] = [
        [-0.45, -0.35],
        [0.45, -0.35],
        [-0.45, 0.35],
        [0.45, 0.35],
      ];
      for (const [rx, rz] of rotorOffsets) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.08), secondaryMat);
        arm.position.set(rx * 0.65, 0.18, rz * 0.65);
        const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.03, 10), accentMat);
        blade.position.set(rx, 0.24, rz);
        mesh.add(arm, blade);
      }
      armL.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.18), secondaryMat));
      armR.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.18), secondaryMat));
    } else if (friendId === 'bomber_pup') {
      const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52), accentMat);
      helmet.position.set(0, 0.18, 0);
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.44, 10), this.hazardStripeMat);
      pod.rotation.x = Math.PI / 2;
      pod.position.set(0.24, 0.38, 0.05);
      const pod2 = pod.clone();
      pod2.position.x = -0.24;
      mesh.add(helmet, pod, pod2);

      const earFlopL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 0.2), secondaryMat);
      earFlopL.rotation.z = 0.25;
      const earFlopR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 0.2), secondaryMat);
      earFlopR.rotation.z = -0.25;
      armL.add(earFlopL);
      armR.add(earFlopR);
    } else {
      // 'gravity_owl'
      const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 10), accentMat);
      eyeL.position.set(-0.15, 0.12, 0.32);
      const eyeR = eyeL.clone();
      eyeR.position.x = 0.15;
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.18, 6), accentMat);
      beak.rotation.x = Math.PI / 2;
      beak.position.set(0, 0.02, 0.4);
      const crestL = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.24, 6), secondaryMat);
      crestL.position.set(-0.2, 0.36, 0.08);
      crestL.rotation.z = 0.35;
      const crestR = crestL.clone();
      crestR.position.x = 0.2;
      crestR.rotation.z = -0.35;
      mesh.add(eyeL, eyeR, beak, crestL, crestR);

      const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.36, 0.42), secondaryMat);
      wingL.rotation.z = 0.3;
      const wingR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.36, 0.42), secondaryMat);
      wingR.rotation.z = -0.3;
      armL.add(wingL);
      armR.add(wingR);
    }

    const shieldRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.038, 8, 24),
      new THREE.MeshBasicMaterial({ color: def.beamColor, transparent: true, opacity: 0.72 }),
    );
    shieldRing.rotation.x = Math.PI / 2.3;

    mesh.add(body, faceplate, visor, jetPod, thrusterFlame, armL, armR, shieldRing);
    const startPos = initialPos ? initialPos.clone() : new THREE.Vector3(1.65, 1.55, -0.4);
    mesh.position.copy(startPos);
    this.scene.add(mesh);

    const beamGeo = new THREE.CylinderGeometry(0.08, 0.08, 1, 8);
    beamGeo.rotateX(Math.PI / 2);
    const beamMat = new THREE.MeshBasicMaterial({ color: def.beamColor, transparent: true, opacity: 0.9 });
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beamMesh.visible = false;
    this.scene.add(beamMesh);

    return {
      mesh,
      visorMat,
      shieldRing,
      beamMesh,
      beamMat,
      beamTimer: 0,
      beamFrom: new THREE.Vector3(),
      beamTo: new THREE.Vector3(),
      armL,
      armR,
      thrusterFlame,
      pos: startPos,
      zapCooldown: 0.25,
      attackCooldown: 0.5,
      pulseCooldown: 0.5,
      healCooldown: 8.0,
      rescueCooldown: 0,
    };
  }

  private handleRagdollImpact(speed: number, pos: THREE.Vector3): void {
    if (this.phase !== 'playing' || this.replay.isPlaying) return;
    this.sound.playBoneImpact(speed);
    this.replay.notifyImpact(speed);

    if (speed > this.peakWipeoutImpact) {
      this.peakWipeoutImpact = Math.round(speed * 10) / 10;
    }

    const burstCount = Math.min(20, Math.floor(speed * 1.1));
    this.spawnParticleBurst(pos.x, pos.y, pos.z, burstCount, [0xfacc15, 0xf97316, 0xffffff], 7);

    if (speed > 13.5) {
      this.camShakeTrauma = Math.min(1, this.camShakeTrauma + 0.55);
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.045);
      if (this.invulnTimer <= 0 && !this.ragdoll.isLimp) {
        // Heavy hazard hit knocks player down briefly
        this.ragdoll.stunTimer = 0.55;
      }
    }
  }

  public spawnParticleBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    palette: number[],
    speed: number,
    gravity = 16,
    size = 0.9,
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.4;
      p.y = y + (Math.random() - 0.5) * 0.4;
      p.z = z + (Math.random() - 0.5) * 0.4;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.65;
      const v = speed * (0.45 + Math.random() * 0.75);
      p.vx = Math.cos(theta) * Math.sin(phi) * v;
      p.vy = Math.cos(phi) * v + 2.2;
      p.vz = Math.sin(theta) * Math.sin(phi) * v;
      p.size = size * (0.7 + Math.random() * 0.6);
      p.maxLife = 0.45 + Math.random() * 0.45;
      p.life = p.maxLife;
      p.gravity = gravity;
      p.rot = Math.random() * Math.PI;
      p.rotSpeed = (Math.random() - 0.5) * 10;
      p.color.setHex(palette[Math.floor(Math.random() * palette.length)]);
    }
  }

  private resetCourse(seed: number): void {
    // Clear existing chunks & pending queues
    this.ragdoll.dismountVehicle(false);
    this.ragdoll.releaseCling(false);
    this.pendingGlassBreaks = [];
    this.pendingBarrelDetonations = [];
    this.physicsAccum = 0;

    for (const chunk of this.activeChunks) {
      this.disposeChunk(chunk);
    }
    this.activeChunks = [];
    this.bodySurfaceLookup.clear();

    this.levelCursor = createInitialCursor(seed);
    const { chunks, cursor } = generateChunkBatch(this.levelCursor, 7);
    this.levelCursor = cursor;
    for (const bp of chunks) {
      this.activeChunks.push(this.buildChunkInstance(bp));
    }

    this.respawnPoint.set(0, 0.05, 0);
    this.ragdoll.setScale(1);
    this.ragdoll.resetPose(0, 0.05, 0);
    this.ragdoll.setFirstPersonView(this.firstPerson);
    this.buddy.pos.set(1.65, 1.55, -0.4);
    this.buddy.mesh.position.copy(this.buddy.pos);
    this.buddy.beamTimer = 0;
    this.buddy.beamMesh.visible = false;
    this.buddy.zapCooldown = 0.25;
    this.buddy.attackCooldown = 0.5;
    this.buddy.pulseCooldown = 0.5;
    this.buddy.healCooldown = 8.0;
    this.buddy.rescueCooldown = 0;
    this.buddyStatus = null;
    this.buddyStatusTimer = 0;
    this.maxZReached = 0;
    this.checkpointsPassed = 0;
    this.runCoins = 0;
    this.hearts = this.maxHearts;
    this.slowMoActive = false;
    this.slowMoEnergy = 100;
    this.activePowerUp = null;
    this.world.gravity.set(0, this.getBaseGravityY(), 0);
    this.sound.setSlowMo(false);
    this.peakWipeoutImpact = 0;
    this.replay.clearAll();
    this.bannerText = null;
    this.bannerTimer = 0;
    this.camYaw = 0;
    this.camPitch = 0.34;
    this.camCurrentPos.set(0, 5.2, 8.2);
    this.camCurrentTarget.set(0, 1.6, -2);
  }

  private buildChunkInstance(bp: ChunkBlueprint): ChunkInstance {
    const group = new THREE.Group();
    const staticBodies: CANNON.Body[] = [];
    const surfaceTypes = new Map<CANNON.Body, 'normal' | 'ice' | 'trampoline' | 'bridge'>();
    const hazards: KinematicHazard[] = [];
    const collapsingTiles: CollapsingTile[] = [];
    const cannons: CannonActor[] = [];
    const glasses: BreakableGlass[] = [];
    const props: DynamicProp[] = [];
    const vehicles: VehicleActor[] = [];
    let boss: BossActor | undefined;
    const collectibles: CollectibleItem[] = [];
    const cameraColliders: THREE.Object3D[] = [];
    let checkpointGate: CheckpointGate | undefined;

    const rng = mulberry32(bp.seed);
    const zMid = (bp.zStart + bp.zEnd) / 2;

    const addPlatformBox = (
      cx: number,
      topY: number,
      cz: number,
      w: number,
      h: number,
      d: number,
      mat: THREE.Material,
      physMat: CANNON.Material,
      surfType: 'normal' | 'ice' | 'trampoline' | 'bridge',
      rotX = 0,
    ): { body: CANNON.Body; mesh: THREE.Mesh } => {
      const geo = new THREE.BoxGeometry(w, h, d);
      // Scale UVs cleanly so tile textures don't stretch
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * (w / 4), uv.getY(i) * (d / 4));
      }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(cx, topY - h / 2, cz);
      mesh.rotation.x = rotX;
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      group.add(mesh);
      cameraColliders.push(mesh);

      // Trim border rails on safe platforms for toy-box visual craft
      if (surfType === 'normal' && w >= 8) {
        const trimMat = new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          roughness: 0.38,
          metalness: 0.15,
        });
        const railGeo = new THREE.BoxGeometry(0.32, 0.24, d);
        const railL = new THREE.Mesh(railGeo, trimMat);
        railL.position.set(cx - w / 2 + 0.16, topY + 0.08, cz);
        const railR = new THREE.Mesh(railGeo, trimMat);
        railR.position.set(cx + w / 2 - 0.16, topY + 0.08, cz);
        group.add(railL, railR);
      }

      const body = new CANNON.Body({
        mass: 0,
        material: physMat,
        position: new CANNON.Vec3(cx, topY - h / 2, cz),
        collisionFilterGroup: GROUP_WORLD,
        collisionFilterMask: GROUP_RAGDOLL | GROUP_PROPS,
      });
      body.addShape(new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)));
      if (rotX !== 0) {
        body.quaternion.setFromEuler(rotX, 0, 0);
      }
      this.world.addBody(body);
      staticBodies.push(body);
      surfaceTypes.set(body, surfType);
      this.bodySurfaceLookup.set(body, surfType);
      return { body, mesh };
    };

    const addCrate = (x: number, y: number, z: number) => {
      const mesh = new THREE.Group();
      const box = new THREE.Mesh(this.crateGeo, this.crateMat);
      box.castShadow = true;
      box.receiveShadow = true;
      mesh.add(box);
      group.add(mesh);

      const body = new CANNON.Body({
        mass: 11,
        material: this.defaultPhysMat,
        position: new CANNON.Vec3(x, y, z),
        linearDamping: 0.15,
        angularDamping: 0.25,
        collisionFilterGroup: GROUP_PROPS,
        collisionFilterMask: GROUP_WORLD | GROUP_RAGDOLL | GROUP_PROPS,
      });
      body.addShape(new CANNON.Box(new CANNON.Vec3(0.475, 0.475, 0.475)));
      this.world.addBody(body);
      props.push({ id: this.propIdSeq++, kind: 'crate', body, mesh });
    };

    const addBarrel = (x: number, y: number, z: number) => {
      const mesh = new THREE.Group();
      const cyl = new THREE.Mesh(this.barrelBodyGeo, this.barrelMat);
      const band = new THREE.Mesh(this.barrelRingGeo, this.barrelHazardMat);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.08, 12), this.barrelHazardMat);
      cap.position.y = 0.49;
      cyl.castShadow = true;
      mesh.add(cyl, band, cap);
      group.add(mesh);

      const body = new CANNON.Body({
        mass: 12,
        material: this.defaultPhysMat,
        position: new CANNON.Vec3(x, y, z),
        linearDamping: 0.15,
        angularDamping: 0.25,
        collisionFilterGroup: GROUP_PROPS,
        collisionFilterMask: GROUP_WORLD | GROUP_RAGDOLL | GROUP_PROPS,
      });
      body.addShape(new CANNON.Cylinder(0.37, 0.37, 0.95, 10));
      const prop: DynamicProp = {
        id: this.propIdSeq++,
        kind: 'barrel',
        body,
        mesh,
        exploded: false,
      };
      body.addEventListener('collide', (ev: { contact: CANNON.ContactEquation }) => {
        if (prop.exploded || prop.pendingExplode) return;
        const relV = Math.abs(ev.contact.getImpactVelocityAlongNormal());
        if (relV > 6.8) {
          prop.pendingExplode = true;
          this.pendingBarrelDetonations.push(prop);
        }
      });
      this.world.addBody(body);
      props.push(prop);
    };

    const addVehicle = (x: number, y: number, z: number, kind: VehicleKind): VehicleActor => {
      const mesh = new THREE.Group();
      const wheels: THREE.Mesh[] = [];
      const thrusters: THREE.Mesh[] = [];

      const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.78 });
      const rimMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.3 });
      const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.25, metalness: 0.75 });

      const addWheel = (wx: number, wy: number, wz: number, r: number, w: number) => {
        const wGeo = new THREE.CylinderGeometry(r, r, w, 14);
        wGeo.rotateZ(Math.PI / 2);
        const tire = new THREE.Mesh(wGeo, wheelMat);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.5, r * 0.5, w + 0.03, 10), rimMat);
        hub.rotation.z = Math.PI / 2;
        tire.add(hub);
        tire.position.set(wx, wy, wz);
        tire.castShadow = true;
        mesh.add(tire);
        wheels.push(tire);
      };

      let halfExtents: [number, number, number];
      let mass = 38;

      if (kind === 'buggy') {
        const greenMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.35, metalness: 0.2 });
        const orangeMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.32, metalness: 0.25 });
        const bodyBase = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.38, 2.25), greenMat);
        bodyBase.castShadow = true;
        const bullbar = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.28, 0.24), orangeMat);
        bullbar.position.set(0, 0.05, -1.18);
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.42, 0.65), wheelMat);
        seat.position.set(0, 0.34, 0.25);
        const rollL = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.05, 8), orangeMat);
        rollL.position.set(-0.56, 0.62, 0.35);
        const rollR = rollL.clone();
        rollR.position.x = 0.56;
        const rollTop = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 8), orangeMat);
        rollTop.rotation.z = Math.PI / 2;
        rollTop.position.set(0, 1.12, 0.35);
        const steer = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.035, 8, 14), chromeMat);
        steer.position.set(0, 0.58, -0.45);
        steer.rotation.x = 0.45;
        mesh.add(bodyBase, bullbar, seat, rollL, rollR, rollTop, steer);
        addWheel(-0.84, -0.14, -0.78, 0.38, 0.26);
        addWheel(0.84, -0.14, -0.78, 0.38, 0.26);
        addWheel(-0.84, -0.14, 0.78, 0.42, 0.28);
        addWheel(0.84, -0.14, 0.78, 0.42, 0.28);
        halfExtents = [0.88, 0.44, 1.18];
        mass = 48;
      } else if (kind === 'jet_scooter') {
        const cyanMat = new THREE.MeshStandardMaterial({ color: 0x06b6d4, roughness: 0.28, metalness: 0.35 });
        const violetMat = new THREE.MeshStandardMaterial({ color: 0x8b5cf6, roughness: 0.32, metalness: 0.3 });
        const flameMat = new THREE.MeshStandardMaterial({
          color: 0xf97316,
          emissive: 0xf97316,
          emissiveIntensity: 0.9,
          roughness: 0.2,
        });
        const deck = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.22, 2.05), cyanMat);
        deck.castShadow = true;
        const nose = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.85, 6), violetMat);
        nose.rotation.x = -Math.PI / 2;
        nose.position.set(0, 0.06, -1.22);
        const handleStem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.75, 8), chromeMat);
        handleStem.position.set(0, 0.46, -0.62);
        const handleBar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.95, 8), rimMat);
        handleBar.rotation.z = Math.PI / 2;
        handleBar.position.set(0, 0.8, -0.62);
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.22, 0.65), wheelMat);
        seat.position.set(0, 0.22, 0.15);
        mesh.add(deck, nose, handleStem, handleBar, seat);

        [-0.3, 0.3].forEach((tx) => {
          const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.62, 10), violetMat);
          pod.rotation.x = Math.PI / 2;
          pod.position.set(tx, 0.14, 0.95);
          const flame = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.42, 8), flameMat.clone());
          flame.rotation.x = Math.PI / 2;
          flame.position.set(tx, 0.14, 1.42);
          mesh.add(pod, flame);
          thrusters.push(flame);
        });
        addWheel(-0.52, -0.15, -0.65, 0.22, 0.16);
        addWheel(0.52, -0.15, -0.65, 0.22, 0.16);
        addWheel(-0.52, -0.15, 0.68, 0.22, 0.16);
        addWheel(0.52, -0.15, 0.68, 0.22, 0.16);
        halfExtents = [0.64, 0.32, 1.05];
        mass = 30;
      } else {
        // 'kart' (Turbo Kart)
        const redMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.3, metalness: 0.28 });
        const deck = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.24, 2.05), redMat);
        deck.castShadow = true;
        const wing = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.12, 0.34), rimMat);
        wing.position.set(0, 0.06, -1.02);
        const spoilerPost = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.36, 0.12), wheelMat);
        spoilerPost.position.set(0, 0.28, 0.88);
        const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.1, 0.35), rimMat);
        spoiler.position.set(0, 0.5, 0.92);
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.36, 0.58), wheelMat);
        seat.position.set(0, 0.26, 0.2);
        const steer = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.035, 8, 14), chromeMat);
        steer.position.set(0, 0.48, -0.42);
        steer.rotation.x = 0.45;
        mesh.add(deck, wing, spoilerPost, spoiler, seat, steer);
        addWheel(-0.7, -0.13, -0.68, 0.27, 0.2);
        addWheel(0.7, -0.13, -0.68, 0.27, 0.2);
        addWheel(-0.7, -0.13, 0.68, 0.31, 0.24);
        addWheel(0.7, -0.13, 0.68, 0.31, 0.24);
        halfExtents = [0.76, 0.34, 1.08];
        mass = 38;
      }

      mesh.position.set(x, y, z);
      group.add(mesh);

      const body = new CANNON.Body({
        mass,
        material: this.vehiclePhysMat,
        position: new CANNON.Vec3(x, y, z),
        linearDamping: 0.14,
        angularDamping: 0.4,
        collisionFilterGroup: GROUP_PROPS,
        collisionFilterMask: GROUP_WORLD | GROUP_RAGDOLL | GROUP_PROPS,
      });
      body.addShape(new CANNON.Box(new CANNON.Vec3(halfExtents[0], halfExtents[1], halfExtents[2])));
      this.world.addBody(body);

      const actor: VehicleActor = {
        id: this.propIdSeq++,
        kind,
        body,
        mesh,
        wheels,
        thrusters,
        hopCooldown: 0,
        steerVisual: 0,
      };
      vehicles.push(actor);
      return actor;
    };

    const addGlassPanel = (x: number, y: number, z: number, w = 3.2, h = 2.6) => {
      const mesh = new THREE.Group();
      const pane = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.14), this.glassMat);
      const frameMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.3,
        metalness: 0.6,
      });
      const topFrame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, 0.14, 0.22), frameMat);
      topFrame.position.y = h / 2;
      const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.14, h, 0.22), frameMat);
      sideL.position.x = -w / 2;
      const sideR = sideL.clone();
      sideR.position.x = w / 2;
      mesh.add(pane, topFrame, sideL, sideR);
      mesh.position.set(x, y + h / 2, z);
      group.add(mesh);

      const body = new CANNON.Body({
        mass: 0,
        material: this.defaultPhysMat,
        position: new CANNON.Vec3(x, y + h / 2, z),
        collisionFilterGroup: GROUP_WORLD,
        collisionFilterMask: GROUP_RAGDOLL | GROUP_PROPS,
      });
      body.addShape(new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, 0.12)));
      // Let ragdoll/props shatter straight through glass panes without bouncing off like brick walls
      body.collisionResponse = false;

      const glassObj: BreakableGlass = { body, mesh, broken: false, x, y, z, h };
      body.addEventListener('collide', (ev: { contact: CANNON.ContactEquation }) => {
        if (glassObj.broken) return;
        const relV = Math.abs(ev.contact.getImpactVelocityAlongNormal());
        if (relV > 1.2) {
          glassObj.broken = true;
          this.pendingGlassBreaks.push(glassObj);
        }
      });

      this.world.addBody(body);
      glasses.push(glassObj);
    };

    const addCoin = (x: number, y: number, z: number) => {
      const coinGroup = new THREE.Group();
      const rimMat = new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        roughness: 0.2,
        metalness: 0.85,
        emissive: 0xca8a04,
        emissiveIntensity: 0.25,
      });
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.1, 14), rimMat);
      disc.rotation.x = Math.PI / 2;
      const star = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.16, 0),
        new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.2, metalness: 0.6 }),
      );
      coinGroup.add(disc, star);
      coinGroup.position.set(x, y, z);
      group.add(coinGroup);
      collectibles.push({
        kind: 'coin',
        mesh: coinGroup,
        pos: new THREE.Vector3(x, y, z),
        collected: false,
      });
    };

    const addPowerUp = (x: number, y: number, z: number, type: PowerUpType) => {
      const meta = POWERUP_META[type];
      const orbGroup = new THREE.Group();
      const coreMat = new THREE.MeshStandardMaterial({
        color: meta.colorNum,
        emissive: meta.colorNum,
        emissiveIntensity: 0.45,
        roughness: 0.15,
        metalness: 0.4,
      });
      const ringMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.25,
        metalness: 0.7,
      });
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), coreMat);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.06, 8, 20), ringMat);
      orbGroup.add(core, ring);
      orbGroup.position.set(x, y, z);
      group.add(orbGroup);
      collectibles.push({
        kind: 'powerup',
        powerUpType: type,
        mesh: orbGroup,
        pos: new THREE.Vector3(x, y, z),
        collected: false,
      });
    };

    const addHeart = (x: number, y: number, z: number) => {
      const hGroup = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({
        color: 0xf43f5e,
        emissive: 0xe11d48,
        emissiveIntensity: 0.35,
        roughness: 0.22,
        metalness: 0.15,
      });
      const sL = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), mat);
      sL.position.set(-0.15, 0.12, 0);
      const sR = sL.clone();
      sR.position.x = 0.15;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.46, 8), mat);
      tip.rotation.x = Math.PI;
      tip.position.y = -0.12;
      hGroup.add(sL, sR, tip);
      hGroup.position.set(x, y, z);
      group.add(hGroup);
      collectibles.push({
        kind: 'heart',
        mesh: hGroup,
        pos: new THREE.Vector3(x, y, z),
        collected: false,
      });
    };

    const addArch = (z: number, y: number, width: number, isStart: boolean) => {
      const arch = new THREE.Group();
      const pillarMat = new THREE.MeshStandardMaterial({
        color: isStart ? 0x3b82f6 : 0x10b981,
        roughness: 0.35,
        metalness: 0.2,
      });
      const flagMat = new THREE.MeshStandardMaterial({
        color: isStart ? 0xfacc15 : 0xf43f5e,
        roughness: 0.4,
        metalness: 0.15,
      });
      const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 4.6, 12), pillarMat);
      postL.position.set(-width / 2 + 1.2, y + 2.3, z);
      const postR = postL.clone();
      postR.position.x = width / 2 - 1.2;
      const cross = new THREE.Mesh(new THREE.BoxGeometry(width - 1.6, 0.8, 0.55), flagMat);
      cross.position.set(0, y + 4.4, z);
      const starL = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), flagMat);
      starL.position.set(-width / 2 + 1.2, y + 4.9, z);
      const starR = starL.clone();
      starR.position.x = width / 2 - 1.2;
      arch.add(postL, postR, cross, starL, starR);
      group.add(arch);
      return { arch, flagMat };
    };

    // Build chunk-specific layout
    const y = bp.yOffset;
    if (bp.kind === 'start') {
      addPlatformBox(0, y, zMid, bp.width, 1.4, bp.length, this.safeMat, this.defaultPhysMat, 'normal');
      addArch(bp.zEnd + 2.5, y, bp.width - 2, true);
      // Toy-block side parapet walls on edges (climbable & fall-grabbable)
      const wallMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.45, metalness: 0.1 });
      addPlatformBox(-bp.width / 2 + 0.35, y + 1.9, zMid - 2.5, 0.6, 1.9, 5.5, wallMat, this.defaultPhysMat, 'normal');
      addPlatformBox(bp.width / 2 - 0.35, y + 1.9, zMid - 2.5, 0.6, 1.9, 5.5, wallMat, this.defaultPhysMat, 'normal');
      // Starter interactive props & drivable Turbo Kart with clear forward lane
      addCrate(-3.2, y + 0.6, -4.5);
      addCrate(-2.1, y + 0.6, -4.5);
      addBarrel(4.4, y + 0.6, -7.2);
      addVehicle(2.0, y + 0.55, -2.4, 'kart');
      addCoin(0, y + 1.1, -4.5);
      addCoin(0, y + 1.1, -6.5);
      addCoin(0, y + 1.1, -8.5);
    } else if (bp.kind === 'checkpoint') {
      addPlatformBox(0, y, zMid, bp.width, 1.4, bp.length, this.checkpointMat, this.defaultPhysMat, 'normal');
      const { arch, flagMat } = addArch(zMid, y, bp.width - 1.5, false);
      checkpointGate = {
        index: bp.index,
        z: zMid,
        respawnPos: new THREE.Vector3(0, y + 0.05, zMid + 1.5),
        archMesh: arch,
        flagMat,
        activated: false,
      };
      addHeart(-2.5, y + 1.1, zMid - 1.5);
      const pTypes: PowerUpType[] = ['low_grav', 'super_punch', 'giant', 'mini'];
      addPowerUp(2.5, y + 1.2, zMid - 1.5, pTypes[Math.floor(rng() * pTypes.length)]);
      addCoin(0, y + 1.1, zMid - 3);
    } else if (bp.kind === 'hammers') {
      addPlatformBox(0, y, zMid, bp.width, 1.4, bp.length, this.safeMat, this.defaultPhysMat, 'normal');
      const hammerCount = 2 + Math.min(2, bp.difficulty.hazardCountBonus);
      for (let i = 0; i < hammerCount; i++) {
        const hz = bp.zStart - 4.5 - i * ((bp.length - 8) / Math.max(1, hammerCount - 1));
        const pivot = new THREE.Vector3(0, y + 6.2, hz);
        // Gantry frame
        const frameMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.4 });
        const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 6.4, 10), frameMat);
        legL.position.set(-bp.width / 2 + 0.5, y + 3.2, hz);
        const legR = legL.clone();
        legR.position.x = bp.width / 2 - 0.5;
        const beam = new THREE.Mesh(new THREE.BoxGeometry(bp.width, 0.45, 0.45), frameMat);
        beam.position.copy(pivot);
        group.add(legL, legR, beam);

        // Composite pendulum hammer
        const hGroup = new THREE.Group();
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 4.7, 10), frameMat);
        shaft.position.y = -2.35;
        const headCore = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 2.3, 14), this.hazardStripeMat);
        headCore.rotation.z = Math.PI / 2;
        headCore.position.y = -4.65;
        const capMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.35 });
        const capL = new THREE.Mesh(new THREE.SphereGeometry(0.64, 12, 10), capMat);
        capL.position.set(-1.15, -4.65, 0);
        const capR = capL.clone();
        capR.position.x = 1.15;
        hGroup.add(shaft, headCore, capL, capR);
        hGroup.position.copy(pivot);
        group.add(hGroup);

        const hBody = new CANNON.Body({
          mass: 0,
          type: CANNON.Body.KINEMATIC,
          material: this.defaultPhysMat,
          position: new CANNON.Vec3(pivot.x, pivot.y - 4.65, pivot.z),
          collisionFilterGroup: GROUP_WORLD,
          collisionFilterMask: GROUP_RAGDOLL | GROUP_PROPS,
        });
        hBody.addShape(new CANNON.Box(new CANNON.Vec3(1.65, 0.65, 0.65)));
        this.world.addBody(hBody);

        hazards.push({
          kind: 'hammer',
          body: hBody,
          mesh: hGroup,
          pivot,
          armLength: 4.65,
          speed: (2.1 + rng() * 0.5) * bp.difficulty.hazardSpeedMult,
          phase: i * 1.7,
          amplitude: 1.05,
        });
      }
      addCrate(-3.2, y + 0.6, zMid + 2);
      addBarrel(3.0, y + 0.6, zMid - 2);
      addCoin(0, y + 1.1, zMid);
    } else if (bp.kind === 'wipeout_bars') {
      addPlatformBox(0, y, zMid, bp.width, 1.4, bp.length, this.safeMat, this.defaultPhysMat, 'normal');
      const spinCount = bp.difficulty.checkpoint >= 2 ? 2 : 1;
      for (let i = 0; i < spinCount; i++) {
        const sz = spinCount === 1 ? zMid : bp.zStart - 6 - i * 8;
        const hubPos = new THREE.Vector3(0, y + 0.85, sz);
        const hubMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.25 });
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 1.5, 14), hubMat);
        hub.position.set(hubPos.x, y + 0.75, hubPos.z);
        group.add(hub);

        const hubBody = new CANNON.Body({
          mass: 0,
          material: this.defaultPhysMat,
          position: new CANNON.Vec3(hubPos.x, y + 0.75, hubPos.z),
          collisionFilterGroup: GROUP_WORLD,
          collisionFilterMask: GROUP_RAGDOLL | GROUP_PROPS,
        });
        hubBody.addShape(new CANNON.Cylinder(0.88, 0.95, 1.5, 10));
        this.world.addBody(hubBody);
        staticBodies.push(hubBody);

        const spinGroup = new THREE.Group();
        const barLen = bp.width - 1.8;
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, barLen, 12), this.hazardStripeMat);
        bar.rotation.z = Math.PI / 2;
        const padL = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 10), this.barrelMat);
        padL.position.x = -barLen / 2;
        const padR = padL.clone();
        padR.position.x = barLen / 2;
        spinGroup.add(bar, padL, padR);
        spinGroup.position.copy(hubPos);
        group.add(spinGroup);

        const sBody = new CANNON.Body({
          mass: 0,
          type: CANNON.Body.KINEMATIC,
          material: this.defaultPhysMat,
          position: new CANNON.Vec3(hubPos.x, hubPos.y, hubPos.z),
          collisionFilterGroup: GROUP_WORLD,
          collisionFilterMask: GROUP_RAGDOLL | GROUP_PROPS,
        });
        sBody.addShape(new CANNON.Box(new CANNON.Vec3(barLen / 2, 0.32, 0.32)));
        this.world.addBody(sBody);

        hazards.push({
          kind: 'spinner',
          body: sBody,
          mesh: spinGroup,
          pivot: hubPos,
          armLength: barLen / 2,
          speed: (i % 2 === 0 ? 1 : -1) * 1.9 * bp.difficulty.hazardSpeedMult,
          phase: i * 1.2,
          amplitude: 1,
        });
      }
      addPowerUp(-4.2, y + 1.2, zMid, rng() < 0.5 ? 'low_grav' : 'giant');
      addCoin(4.2, y + 1.1, zMid);
      addCoin(0, y + 2.2, zMid);
    } else if (bp.kind === 'collapsing_bridge') {
      // Safe entry & exit decks
      addPlatformBox(0, y, bp.zStart - 2.2, bp.width, 1.4, 4.4, this.safeMat, this.defaultPhysMat, 'normal');
      addPlatformBox(0, y, bp.zEnd + 2.2, bp.width, 1.4, 4.4, this.safeMat, this.defaultPhysMat, 'normal');

      // 3 lanes x 5 rows of collapsing tiles
      const rows = 5;
      const tileD = 2.4;
      const tileW = 2.6;
      for (let r = 0; r < rows; r++) {
        const tz = bp.zStart - 5.8 - r * 2.55;
        for (let c = -1; c <= 1; c++) {
          const tx = c * 3.0;
          const tileMesh = new THREE.Mesh(
            new THREE.BoxGeometry(tileW, 0.45, tileD),
            this.woodBridgeMat.clone(),
          );
          tileMesh.position.set(tx, y - 0.225, tz);
          tileMesh.castShadow = true;
          tileMesh.receiveShadow = true;
          group.add(tileMesh);

          const tileBody = new CANNON.Body({
            mass: 0,
            material: this.defaultPhysMat,
            position: new CANNON.Vec3(tx, y - 0.225, tz),
            collisionFilterGroup: GROUP_WORLD,
            collisionFilterMask: GROUP_RAGDOLL | GROUP_PROPS,
          });
          tileBody.addShape(new CANNON.Box(new CANNON.Vec3(tileW / 2, 0.225, tileD / 2)));

          const tileObj: CollapsingTile = {
            body: tileBody,
            mesh: tileMesh,
            triggered: false,
            timer: 0,
            collapseDelay: bp.difficulty.bridgeCollapseDelay,
            fallen: false,
            basePos: new THREE.Vector3(tx, y - 0.225, tz),
          };
          tileBody.addEventListener('collide', (ev: { body: CANNON.Body }) => {
            if (!tileObj.triggered && (ev.body.collisionFilterGroup & GROUP_RAGDOLL) !== 0) {
              tileObj.triggered = true;
            }
          });

          this.world.addBody(tileBody);
          staticBodies.push(tileBody);
          surfaceTypes.set(tileBody, 'bridge');
          this.bodySurfaceLookup.set(tileBody, 'bridge');
          collapsingTiles.push(tileObj);
        }
        addCoin((r % 3 - 1) * 3.0, y + 1.0, tz);
      }
    } else if (bp.kind === 'trampoline_gap') {
      // Entry deck + giant trampoline (low lip so feet glide onto it cleanly)
      addPlatformBox(0, y, bp.zStart - 3.5, bp.width, 1.4, 7.0, this.safeMat, this.defaultPhysMat, 'normal');
      addPlatformBox(0, y + 0.08, bp.zStart - 5.2, 5.2, 0.36, 4.6, this.trampolineMat, this.trampolinePhysMat, 'trampoline');

      // Mid-air floating island + breakable glass window!
      addPlatformBox(0, y + 0.8, zMid - 1.5, 7.8, 1.0, 5.4, this.safeMat, this.defaultPhysMat, 'normal');
      addGlassPanel(0, y + 0.8, zMid - 1.5, 5.4, 2.8);
      addCoin(0, y + 4.0, bp.zStart - 8.5);
      addCoin(0, y + 4.4, bp.zStart - 10.5);

      // Second trampoline to exit ledge (+1.5m higher)
      addPlatformBox(0, y + 0.88, zMid - 3.0, 4.6, 0.36, 4.0, this.trampolineMat, this.trampolinePhysMat, 'trampoline');
      addPlatformBox(0, bp.yExit, bp.zEnd + 3.0, bp.width, 1.4, 6.0, this.safeMat, this.defaultPhysMat, 'normal');
      addPowerUp(0, bp.yExit + 1.2, bp.zEnd + 3.0, 'low_grav');
    } else if (bp.kind === 'cannon_gauntlet') {
      addPlatformBox(0, y, zMid, bp.width, 1.4, bp.length, this.safeMat, this.defaultPhysMat, 'normal');
      const cannonMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.55 });
      const glowMat = new THREE.MeshStandardMaterial({
        color: 0xf97316,
        emissive: 0xf97316,
        emissiveIntensity: 0.2,
        roughness: 0.3,
      });

      const count = 3;
      for (let i = 0; i < count; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const cz = bp.zStart - 5 - i * 6.5;
        const cx = side * (bp.width / 2 + 1.4);

        // Side perch
        addPlatformBox(cx, y, cz, 2.6, 1.2, 2.8, this.safeMat, this.defaultPhysMat, 'normal');

        const cGroup = new THREE.Group();
        const base = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.6, 1.4), this.barrelHazardMat);
        base.position.y = 0.3;
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 1.7, 14), cannonMat);
        barrel.rotation.z = side * (Math.PI / 2 - 0.16);
        barrel.position.set(-side * 0.25, 0.95, 0);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.08, 8, 16), this.barrelMat);
        ring.rotation.y = Math.PI / 2;
        ring.position.set(-side * 0.95, 1.08, 0);
        const muzzleGlow = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 10), glowMat.clone());
        muzzleGlow.position.set(-side * 1.05, 1.1, 0);
        cGroup.add(base, barrel, ring, muzzleGlow);
        cGroup.position.set(cx, y, cz);
        group.add(cGroup);

        cannons.push({
          group: cGroup,
          muzzleGlow,
          origin: new THREE.Vector3(cx - side * 1.2, y + 1.15, cz),
          dir: new THREE.Vector3(-side, 0.18, 0).normalize(),
          cooldown: 0.9 + i * 0.65,
          interval: 2.2 / bp.difficulty.cannonRateMult,
          telegraphing: false,
        });
      }
      addVehicle(0, y + 0.55, bp.zStart - 3.0, 'buggy');
      addCrate(1.8, y + 0.6, zMid);
      addCoin(0, y + 1.1, zMid - 3);
    } else if (bp.kind === 'ice_slide') {
      // Tilted downhill ice ramp connecting y to bp.yExit (-3.2m)
      const dy = bp.yExit - y;
      const slopeLen = Math.hypot(bp.length, dy);
      const angle = Math.atan2(-dy, bp.length); // positive rotation around X tilts -Z down
      addPlatformBox(
        0,
        (y + bp.yExit) / 2,
        zMid,
        bp.width,
        1.2,
        slopeLen + 0.5,
        this.iceMat,
        this.icePhysMat,
        'ice',
        -angle,
      );
      // Low icy side curbs so high-speed slalom stays on course
      const curbX = bp.width / 2 - 0.22;
      addPlatformBox(-curbX, (y + bp.yExit) / 2 + 0.45, zMid, 0.44, 0.55, slopeLen + 0.5, this.iceMat, this.icePhysMat, 'ice', -angle);
      addPlatformBox(curbX, (y + bp.yExit) / 2 + 0.45, zMid, 0.44, 0.55, slopeLen + 0.5, this.iceMat, this.icePhysMat, 'ice', -angle);

      // Slalom bumper pillars + barrels along the slope
      for (let i = 0; i < 4; i++) {
        const t = (i + 1) / 5;
        const bz = THREE.MathUtils.lerp(bp.zStart, bp.zEnd, t);
        const by = THREE.MathUtils.lerp(y, bp.yExit, t);
        const bx = (i % 2 === 0 ? -1 : 1) * 2.1;

        const pillarMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(0.55, 0.65, 1.8, 12),
          this.hazardStripeMat,
        );
        pillarMesh.position.set(bx, by + 0.9, bz);
        pillarMesh.castShadow = true;
        group.add(pillarMesh);

        const pBody = new CANNON.Body({
          mass: 0,
          material: this.defaultPhysMat,
          position: new CANNON.Vec3(bx, by + 0.9, bz),
          collisionFilterGroup: GROUP_WORLD,
          collisionFilterMask: GROUP_RAGDOLL | GROUP_PROPS,
        });
        pBody.addShape(new CANNON.Cylinder(0.6, 0.65, 1.8, 10));
        this.world.addBody(pBody);
        staticBodies.push(pBody);

        addBarrel(-bx * 0.8, by + 0.7, bz);
        addCoin(0, by + 1.0, bz);
      }
    } else if (bp.kind === 'vehicle_speedway') {
      // Wide toy-box speedway packed with drivable vehicles, jump pads, breakable glass & barrels
      addPlatformBox(0, y, zMid, bp.width, 1.4, bp.length, this.safeMat, this.defaultPhysMat, 'normal');
      const railMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4, metalness: 0.15 });
      addPlatformBox(-bp.width / 2 + 0.35, y + 1.5, zMid, 0.6, 1.5, bp.length - 4, railMat, this.defaultPhysMat, 'normal');
      addPlatformBox(bp.width / 2 - 0.35, y + 1.5, zMid, 0.6, 1.5, bp.length - 4, railMat, this.defaultPhysMat, 'normal');

      addVehicle(-2.6, y + 0.55, bp.zStart - 3.2, 'kart');
      addVehicle(2.6, y + 0.55, bp.zStart - 3.2, rng() < 0.5 ? 'jet_scooter' : 'buggy');

      addGlassPanel(-2.4, y, zMid + 2, 4.4, 2.5);
      addGlassPanel(2.4, y, zMid - 2.5, 4.4, 2.5);
      addPlatformBox(0, y + 0.08, zMid - 6.5, 5.2, 0.36, 3.6, this.trampolineMat, this.trampolinePhysMat, 'trampoline');

      addBarrel(-3.5, y + 0.6, zMid - 3);
      addBarrel(3.5, y + 0.6, zMid + 3);
      for (let i = 0; i < 5; i++) {
        addCoin(0, y + 1.1, bp.zStart - 6 - i * 3.5);
      }
    } else if (bp.kind === 'boss_arena') {
      addPlatformBox(0, y, zMid, bp.width, 1.4, bp.length, this.safeMat, this.defaultPhysMat, 'normal');

      // Sturdy arena perimeter walls (great cover & wall-grabbable when launched!)
      const arenaWallMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.35 });
      addPlatformBox(-bp.width / 2 + 0.4, y + 3.0, zMid, 0.8, 3.0, bp.length, arenaWallMat, this.defaultPhysMat, 'normal');
      addPlatformBox(bp.width / 2 - 0.4, y + 3.0, zMid, 0.8, 3.0, bp.length, arenaWallMat, this.defaultPhysMat, 'normal');

      // Side trampoline pads + cover pillars + props + drivable vehicle + extra supplies
      addPlatformBox(-4.8, y + 0.08, zMid + 3.5, 3.0, 0.36, 3.0, this.trampolineMat, this.trampolinePhysMat, 'trampoline');
      addPlatformBox(4.8, y + 0.08, zMid - 3.5, 3.0, 0.36, 3.0, this.trampolineMat, this.trampolinePhysMat, 'trampoline');
      const arenaVehicles: VehicleKind[] = ['buggy', 'kart', 'jet_scooter'];
      addVehicle(-4.2, y + 0.55, bp.zStart - 4.0, arenaVehicles[Math.floor(bp.index / 4) % arenaVehicles.length]);
      addBarrel(-3.6, y + 0.6, zMid + 2.2);
      addBarrel(3.6, y + 0.6, zMid + 2.2);
      addBarrel(0, y + 0.6, zMid + 4.0);
      addCrate(4.5, y + 0.6, bp.zStart - 4.2);
      addCrate(-4.5, y + 0.6, zMid - 4.5);
      addCrate(3.8, y + 0.6, zMid - 5.5);
      addHeart(4.5, y + 1.1, bp.zStart - 2.4);
      const bossPowCycle: PowerUpType[] = ['super_punch', 'giant', 'low_grav'];
      addPowerUp(0, y + 1.2, bp.zStart - 4.5, bossPowCycle[Math.floor(rng() * bossPowCycle.length)]);

      // Exit Laser Forcefield Barrier (unlocks on boss defeat)
      const barrierGroup = new THREE.Group();
      const postMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.3, metalness: 0.4 });
      const beamMat = new THREE.MeshStandardMaterial({
        color: 0xf43f5e,
        emissive: 0xf43f5e,
        emissiveIntensity: 0.85,
        transparent: true,
        opacity: 0.72,
      });
      const bPostL = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 4.2, 10), postMat);
      bPostL.position.set(-bp.width / 2 + 1.2, y + 2.1, bp.zEnd + 1.1);
      const bPostR = bPostL.clone();
      bPostR.position.x = bp.width / 2 - 1.2;
      barrierGroup.add(bPostL, bPostR);
      for (let r = 0; r < 4; r++) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(bp.width - 2.4, 0.22, 0.22), beamMat);
        bar.position.set(0, y + 0.7 + r * 0.9, bp.zEnd + 1.1);
        barrierGroup.add(bar);
      }
      group.add(barrierGroup);

      const barrierBody = new CANNON.Body({
        mass: 0,
        material: this.defaultPhysMat,
        position: new CANNON.Vec3(0, y + 2.1, bp.zEnd + 1.1),
        collisionFilterGroup: GROUP_WORLD,
        collisionFilterMask: GROUP_RAGDOLL | GROUP_PROPS,
      });
      barrierBody.addShape(new CANNON.Box(new CANNON.Vec3(bp.width / 2 - 0.5, 2.1, 0.35)));
      this.world.addBody(barrierBody);

      // Build 6 Articulated Ragdollable Boss Variants with High HP & Stronger Attacks
      const bossKinds: BossKind[] = [
        'hammerbot',
        'cannonbelly',
        'king_wipeout',
        'frost_titan',
        'turbo_bull',
        'hyper_dragon',
      ];
      const bKind = bossKinds[Math.floor(bp.index / 4) % bossKinds.length];
      const loopBonus = Math.floor(bp.index / 24) * 3;
      const bodyColor =
        bKind === 'hammerbot'
          ? 0xdc2626
          : bKind === 'cannonbelly'
            ? 0x1d4ed8
            : bKind === 'king_wipeout'
              ? 0x7c3aed
              : bKind === 'frost_titan'
                ? 0x0284c7
                : bKind === 'turbo_bull'
                  ? 0xea580c
                  : 0x059669;
      const bossBodyMat = new THREE.MeshStandardMaterial({
        color: bodyColor,
        roughness: 0.32,
        metalness: 0.28,
      });
      const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.25, metalness: 0.45 });
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45, metalness: 0.5 });
      const eyeMat = new THREE.MeshStandardMaterial({
        color: bKind === 'frost_titan' ? 0xbae6fd : 0xfef08a,
        emissive: bKind === 'frost_titan' ? 0x38bdf8 : 0xfacc15,
        emissiveIntensity: 0.95,
      });

      const bossPos = new THREE.Vector3(0, y, zMid - 2.0);
      const bossMesh = new THREE.Group();
      const headMesh = new THREE.Group();
      const armLMesh = new THREE.Group();
      const armRMesh = new THREE.Group();

      // Torso + Legs (relative to bossBody center at y + 1.55)
      const torso = new THREE.Mesh(new THREE.BoxGeometry(2.55, 2.1, 1.9), bossBodyMat);
      torso.position.set(0, 0.42, 0);
      torso.castShadow = true;
      const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.5, 0.92, 10), darkMat);
      legL.position.set(-0.72, -1.08, 0);
      const legR = legL.clone();
      legR.position.x = 0.72;
      bossMesh.add(torso, legL, legR);

      // Head (relative to headBody center at y + 3.65)
      const head = new THREE.Mesh(new THREE.BoxGeometry(1.62, 1.15, 1.4), darkMat);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.34, 0.25), eyeMat);
      visor.position.set(0, 0.05, 0.68);
      headMesh.add(head, visor);

      // Base Arms (relative to armLBody/armRBody at y + 2.15)
      const baseArmL = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.45, 10), darkMat);
      baseArmL.castShadow = true;
      const fistL = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 10), bossBodyMat);
      fistL.position.set(0, -0.78, 0);
      armLMesh.add(baseArmL, fistL);

      const baseArmR = baseArmL.clone();
      const fistR = fistL.clone();
      armRMesh.add(baseArmR, fistR);

      let rotorBody: CANNON.Body | undefined;
      let rotorMesh: THREE.Group | undefined;

      if (bKind === 'hammerbot') {
        const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.9, 8), goldMat);
        hornL.position.set(-0.7, 0.78, 0);
        const hornR = hornL.clone();
        hornR.position.x = 0.7;
        headMesh.add(hornL, hornR);

        const malL = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 1.45, 12), this.hazardStripeMat);
        malL.rotation.z = Math.PI / 2;
        malL.position.set(0, -0.82, 0.35);
        armLMesh.add(malL);
        armRMesh.add(malL.clone());
      } else if (bKind === 'cannonbelly') {
        const cannonMouth = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.74, 1.2, 14), darkMat);
        cannonMouth.rotation.x = Math.PI / 2;
        cannonMouth.position.set(0, 0.25, 1.15);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.1, 8, 16), goldMat);
        rim.position.set(0, 0.25, 1.72);
        bossMesh.add(cannonMouth, rim);

        const crest = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.44, 0.44), goldMat);
        crest.position.set(0, 0.72, 0);
        headMesh.add(crest);

        const mortar = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 1.05, 12), darkMat);
        mortar.rotation.x = Math.PI / 2;
        mortar.position.set(0, 0.55, 0.38);
        armLMesh.add(mortar);
        armRMesh.add(mortar.clone());
      } else if (bKind === 'king_wipeout') {
        const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.62, 0.75, 6), goldMat);
        crown.position.set(0, 0.88, 0);
        headMesh.add(crown);

        rotorMesh = new THREE.Group();
        const rBar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 10.6, 12), this.hazardStripeMat);
        rBar.rotation.z = Math.PI / 2;
        const capA = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 10), goldMat);
        capA.position.x = -5.3;
        const capB = capA.clone();
        capB.position.x = 5.3;
        rotorMesh.add(rBar, capA, capB);
        rotorMesh.position.set(0, y + 1.05, zMid - 2.0);
        group.add(rotorMesh);

        rotorBody = new CANNON.Body({
          mass: 0,
          type: CANNON.Body.KINEMATIC,
          material: this.defaultPhysMat,
          position: new CANNON.Vec3(0, y + 1.05, zMid - 2.0),
          collisionFilterGroup: GROUP_WORLD,
          collisionFilterMask: GROUP_RAGDOLL | GROUP_PROPS,
        });
        rotorBody.addShape(new CANNON.Box(new CANNON.Vec3(5.3, 0.32, 0.32)));
        this.world.addBody(rotorBody);
      } else if (bKind === 'frost_titan') {
        const iceMatBoss = new THREE.MeshStandardMaterial({
          color: 0xbae6fd,
          emissive: 0x0284c7,
          emissiveIntensity: 0.35,
          roughness: 0.14,
          metalness: 0.2,
        });
        const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.72, 0), eyeMat);
        core.position.set(0, 0.4, 1.04);
        bossMesh.add(core);

        const iceCrown = new THREE.Mesh(new THREE.ConeGeometry(0.64, 1.12, 6), iceMatBoss);
        iceCrown.position.set(0, 0.96, 0);
        headMesh.add(iceCrown);

        const shardL = new THREE.Mesh(new THREE.ConeGeometry(0.46, 1.45, 6), iceMatBoss);
        shardL.position.set(-0.15, 0.55, 0);
        shardL.rotation.z = 0.42;
        const shardR = shardL.clone();
        shardR.position.x = 0.15;
        shardR.rotation.z = -0.42;
        armLMesh.add(shardL);
        armRMesh.add(shardR);
      } else if (bKind === 'turbo_bull') {
        const nitroL = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 1.35, 12), darkMat);
        nitroL.position.set(-0.75, 0.55, -1.08);
        const nitroR = nitroL.clone();
        nitroR.position.x = 0.75;
        bossMesh.add(nitroL, nitroR);

        const hornBaseL = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.4, 10), goldMat);
        hornBaseL.position.set(-1.05, 0.48, 0.35);
        hornBaseL.rotation.z = 0.85;
        hornBaseL.rotation.x = 0.4;
        const hornBaseR = hornBaseL.clone();
        hornBaseR.position.x = 1.05;
        hornBaseR.rotation.z = -0.85;
        const noseRing = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.08, 8, 16), goldMat);
        noseRing.position.set(0, -0.32, 0.82);
        headMesh.add(hornBaseL, hornBaseR, noseRing);
      } else {
        // 'hyper_dragon'
        const wingMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.25, metalness: 0.4 });
        const emberCore = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.68, 0),
          new THREE.MeshStandardMaterial({
            color: 0xf97316,
            emissive: 0xf97316,
            emissiveIntensity: 0.95,
          }),
        );
        emberCore.position.set(0, 0.36, 1.02);
        bossMesh.add(emberCore);

        const snout = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.7, 1.05), bossBodyMat);
        snout.position.set(0, -0.1, 0.92);
        const crestL = new THREE.Mesh(new THREE.ConeGeometry(0.24, 1.08, 8), goldMat);
        crestL.position.set(-0.58, 0.82, -0.18);
        crestL.rotation.x = -0.4;
        const crestR = crestL.clone();
        crestR.position.x = 0.58;
        headMesh.add(snout, crestL, crestR);

        const wingL = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.15, 0.18), wingMat);
        wingL.position.set(-0.65, 0.45, -0.45);
        wingL.rotation.y = 0.32;
        wingL.rotation.z = 0.22;
        const wingR = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.15, 0.18), wingMat);
        wingR.position.set(0.65, 0.45, -0.45);
        wingR.rotation.y = -0.32;
        wingR.rotation.z = -0.22;
        armLMesh.add(wingL);
        armRMesh.add(wingR);
      }

      // Dynamic articulated ragdoll physics bodies for Boss
      const bossBody = new CANNON.Body({
        mass: 38,
        material: this.defaultPhysMat,
        position: new CANNON.Vec3(bossPos.x, bossPos.y + 1.55, bossPos.z),
        linearDamping: 0.12,
        angularDamping: 0.24,
        collisionFilterGroup: GROUP_PROPS,
        collisionFilterMask: GROUP_WORLD | GROUP_RAGDOLL | GROUP_PROPS,
      });
      bossBody.addShape(new CANNON.Box(new CANNON.Vec3(1.28, 1.55, 1.02)));
      bossBody.allowSleep = false;

      const headBody = new CANNON.Body({
        mass: 6,
        material: this.defaultPhysMat,
        position: new CANNON.Vec3(bossPos.x, bossPos.y + 3.65, bossPos.z),
        linearDamping: 0.12,
        angularDamping: 0.26,
        collisionFilterGroup: GROUP_PROPS,
        collisionFilterMask: GROUP_WORLD | GROUP_RAGDOLL | GROUP_PROPS,
      });
      headBody.addShape(new CANNON.Sphere(0.75));
      headBody.allowSleep = false;

      const armLBody = new CANNON.Body({
        mass: 4.5,
        material: this.defaultPhysMat,
        position: new CANNON.Vec3(bossPos.x - 1.85, bossPos.y + 2.15, bossPos.z),
        linearDamping: 0.12,
        angularDamping: 0.26,
        collisionFilterGroup: GROUP_PROPS,
        collisionFilterMask: GROUP_WORLD | GROUP_RAGDOLL | GROUP_PROPS,
      });
      armLBody.addShape(new CANNON.Sphere(0.55));
      armLBody.allowSleep = false;

      const armRBody = new CANNON.Body({
        mass: 4.5,
        material: this.defaultPhysMat,
        position: new CANNON.Vec3(bossPos.x + 1.85, bossPos.y + 2.15, bossPos.z),
        linearDamping: 0.12,
        angularDamping: 0.26,
        collisionFilterGroup: GROUP_PROPS,
        collisionFilterMask: GROUP_WORLD | GROUP_RAGDOLL | GROUP_PROPS,
      });
      armRBody.addShape(new CANNON.Sphere(0.55));
      armRBody.allowSleep = false;

      this.world.addBody(bossBody);
      this.world.addBody(headBody);
      this.world.addBody(armLBody);
      this.world.addBody(armRBody);

      const neckJoint = new CANNON.ConeTwistConstraint(bossBody, headBody, {
        pivotA: new CANNON.Vec3(0, 1.55, 0),
        pivotB: new CANNON.Vec3(0, -0.55, 0),
        axisA: new CANNON.Vec3(0, 1, 0),
        axisB: new CANNON.Vec3(0, 1, 0),
        angle: 0.55,
        twistAngle: 0.45,
        collideConnected: false,
      });
      const shoulderLJoint = new CANNON.ConeTwistConstraint(bossBody, armLBody, {
        pivotA: new CANNON.Vec3(-1.45, 0.92, 0),
        pivotB: new CANNON.Vec3(0, 0.52, 0),
        axisA: new CANNON.Vec3(0, 1, 0),
        axisB: new CANNON.Vec3(0, 1, 0),
        angle: 1.3,
        twistAngle: 0.75,
        collideConnected: false,
      });
      const shoulderRJoint = new CANNON.ConeTwistConstraint(bossBody, armRBody, {
        pivotA: new CANNON.Vec3(1.45, 0.92, 0),
        pivotB: new CANNON.Vec3(0, 0.52, 0),
        axisA: new CANNON.Vec3(0, 1, 0),
        axisB: new CANNON.Vec3(0, 1, 0),
        angle: 1.3,
        twistAngle: 0.75,
        collideConnected: false,
      });
      this.world.addConstraint(neckJoint);
      this.world.addConstraint(shoulderLJoint);
      this.world.addConstraint(shoulderRJoint);

      bossMesh.position.set(bossBody.position.x, bossBody.position.y, bossBody.position.z);
      headMesh.position.set(headBody.position.x, headBody.position.y, headBody.position.z);
      armLMesh.position.set(armLBody.position.x, armLBody.position.y, armLBody.position.z);
      armRMesh.position.set(armRBody.position.x, armRBody.position.y, armRBody.position.z);
      group.add(bossMesh, headMesh, armLMesh, armRMesh);

      const baseHp =
        bKind === 'hammerbot'
          ? 14
          : bKind === 'cannonbelly'
            ? 16
            : bKind === 'king_wipeout'
              ? 18
              : bKind === 'frost_titan'
                ? 20
                : bKind === 'turbo_bull'
                  ? 22
                  : 25;
      const maxHp = baseHp + loopBonus;

      const bossNames: Record<BossKind, { name: string; subtitle: string }> = {
        hammerbot: {
          name: 'HAMMERBOT 9000',
          subtitle: 'Ragdollable Titan · Punch, Throw, Bomb, or Ram!',
        },
        cannonbelly: {
          name: 'CAPTAIN CANNONBELLY',
          subtitle: '5-Way Heavy Salvos · Ragdoll & Grab When Knocked!',
        },
        king_wipeout: {
          name: 'KING WIPEOUT',
          subtitle: 'Sweeper Blades & Dash Slams · Ragdoll Launch Ready!',
        },
        frost_titan: {
          name: 'FROST TITAN',
          subtitle: 'Cryo Shockwaves · Slam & Toss Over the Ledge!',
        },
        turbo_bull: {
          name: 'TURBO BULL MECH',
          subtitle: 'Nitro Bull-Rush · Knock Loose & Grab!',
        },
        hyper_dragon: {
          name: 'HYPER DRAGON',
          subtitle: 'Fireball Barrage & Wing Quakes · Ultimate Ragdoll Boss!',
        },
      };

      boss = {
        kind: bKind,
        name: bossNames[bKind].name,
        subtitle: bossNames[bKind].subtitle,
        hp: maxHp,
        maxHp,
        body: bossBody,
        headBody,
        armLBody,
        armRBody,
        constraints: [neckJoint, shoulderLJoint, shoulderRJoint],
        rotorBody,
        mesh: bossMesh,
        headMesh,
        armLMesh,
        armRMesh,
        rotorMesh,
        bodyMat: bossBodyMat,
        barrierBody,
        barrierMesh: barrierGroup,
        arenaCenter: new THREE.Vector3(0, y, zMid),
        arenaHalfW: bp.width / 2 - 2.2,
        arenaHalfD: bp.length / 2 - 4.2,
        yaw: 0,
        aiPhase: 'idle',
        phaseTimer: 1.35,
        attackCount: 0,
        flashTimer: 0,
        ragdollTimer: 0,
        koTimer: 0,
        defeated: false,
        shockwaves: [],
      };
    } else {
      // prop_playground
      addPlatformBox(0, y, zMid, bp.width, 1.4, bp.length, this.safeMat, this.defaultPhysMat, 'normal');
      addGlassPanel(-2.6, y, zMid + 2, 4.2, 2.5);
      addGlassPanel(2.6, y, zMid - 2, 4.2, 2.5);
      addBarrel(0, y + 0.6, zMid + 2.5);
      addCrate(-1.5, y + 0.6, zMid - 3);
      addCrate(-0.4, y + 0.6, zMid - 3);
      addVehicle(2.5, y + 0.55, zMid + 3, 'jet_scooter');
      addPowerUp(0, y + 1.2, zMid - 5, rng() < 0.5 ? 'super_punch' : 'mini');
      addCoin(0, y + 1.1, zMid);
    }

    this.scene.add(group);
    return {
      blueprint: bp,
      group,
      staticBodies,
      surfaceTypes,
      hazards,
      collapsingTiles,
      cannons,
      glasses,
      props,
      vehicles,
      boss,
      collectibles,
      checkpointGate,
      cameraColliders,
    };
  }

  private detonateBarrel(prop: DynamicProp): void {
    if (prop.exploded) return;
    prop.exploded = true;
    const pos = _vec3A.set(prop.body.position.x, prop.body.position.y, prop.body.position.z);
    this.world.removeBody(prop.body);
    prop.mesh.visible = false;

    this.sound.playExplosion();
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.055);
    this.camShakeTrauma = Math.min(1, this.camShakeTrauma + 0.85);
    this.spawnParticleBurst(
      pos.x,
      pos.y + 0.4,
      pos.z,
      28,
      [0xef4444, 0xf97316, 0xfacc15, 0x334155],
      14,
      10,
      1.35,
    );

    if (this.ragdoll.grabbedBody === prop.body) {
      this.ragdoll.releaseGrab();
    }

    // Apply blast impulse to ragdoll, nearby props & any boss in range
    this.ragdoll.applyExplosionImpulse(pos, 7.5, 95);
    for (const chunk of this.activeChunks) {
      if (chunk.boss && !chunk.boss.defeated) {
        const b = chunk.boss;
        const bx = b.body.position.x - pos.x;
        const bz = b.body.position.z - pos.z;
        const d = Math.hypot(bx, bz);
        if (d < 7.5) {
          this.triggerBossRagdoll(b, bx, bz, 2.6, 360);
          this.damageBoss(chunk, b, 2, 'Bomb Blast!');
          if (!b.defeated) {
            b.aiPhase = 'stunned';
            b.phaseTimer = 2.6;
          }
        }
      }
      for (const other of chunk.props) {
        if (other === prop || other.exploded) continue;
        const dx = other.body.position.x - pos.x;
        const dy = other.body.position.y - pos.y + 0.3;
        const dz = other.body.position.z - pos.z;
        const dist = Math.max(0.5, Math.hypot(dx, dy, dz));
        if (dist < 7.5) {
          const mag = (1 - dist / 7.5) * 180;
          other.body.applyImpulse(new CANNON.Vec3((dx / dist) * mag, (dy / dist) * mag + 45, (dz / dist) * mag));
        }
      }
    }
  }

  private fireCannon(chunk: ChunkInstance, cannon: CannonActor): void {
    this.sound.playCannon();
    this.spawnParticleBurst(
      cannon.origin.x,
      cannon.origin.y,
      cannon.origin.z,
      10,
      [0xf97316, 0xfacc15, 0xe2e8f0],
      6,
      6,
      0.8,
    );

    const ballGroup = new THREE.Group();
    const ballMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.28,
      metalness: 0.75,
    });
    const bandMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 0.35,
      roughness: 0.3,
    });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.45, 14, 12), ballMat);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.05, 8, 16), bandMat);
    ballGroup.add(sphere, band);
    chunk.group.add(ballGroup);

    const body = new CANNON.Body({
      mass: 16,
      material: this.defaultPhysMat,
      position: new CANNON.Vec3(cannon.origin.x, cannon.origin.y, cannon.origin.z),
      collisionFilterGroup: GROUP_PROPS,
      collisionFilterMask: GROUP_WORLD | GROUP_RAGDOLL | GROUP_PROPS,
    });
    body.addShape(new CANNON.Sphere(0.45));
    const speed = 15.5;
    body.velocity.set(cannon.dir.x * speed, cannon.dir.y * speed + 2.5, cannon.dir.z * speed);
    this.world.addBody(body);

    chunk.props.push({
      id: this.propIdSeq++,
      kind: 'cannonball',
      body,
      mesh: ballGroup,
      ttl: 5.5,
    });
  }

  private disposeChunk(chunk: ChunkInstance): void {
    this.scene.remove(chunk.group);
    for (const b of chunk.staticBodies) {
      this.world.removeBody(b);
      this.bodySurfaceLookup.delete(b);
    }
    for (const h of chunk.hazards) this.world.removeBody(h.body);
    for (const g of chunk.glasses) {
      if (!g.broken) this.world.removeBody(g.body);
    }
    for (const p of chunk.props) {
      if (!p.exploded) this.world.removeBody(p.body);
    }
    for (const v of chunk.vehicles) {
      if (this.ragdoll.seatedVehicle?.body === v.body) {
        this.ragdoll.dismountVehicle(false);
      }
      this.world.removeBody(v.body);
    }
    if (chunk.boss) {
      this.cleanupBossPhysics(chunk.boss, true);
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('wheel', this.handleWheel, { passive: true });
    dom.addEventListener('contextmenu', this.preventContext);
  }

  private preventContext = (e: Event) => e.preventDefault();

  private handleResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      if (this.phase === 'playing') e.preventDefault();
    }
    if (!this.keys.has(e.code)) {
      this.justPressed.add(e.code);
    }
    this.keys.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private handleWindowBlur = () => {
    this.keys.clear();
    this.justPressed.clear();
    this.pointerDragging = false;
  };

  private handleVisibilityChange = () => {
    if (document.hidden) {
      this.keys.clear();
      this.justPressed.clear();
      this.pointerDragging = false;
    }
  };

  private handlePointerDown = (e: PointerEvent) => {
    this.sound.unlock();
    if (this.phase !== 'playing') return;
    if (e.button === 0 || e.button === 2) {
      this.pointerDragging = true;
      this.pointerDownX = e.clientX;
      this.pointerDownY = e.clientY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    }
  };

  private handlePointerMove = (e: PointerEvent) => {
    if (!this.pointerDragging || this.phase !== 'playing') return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.camYaw -= dx * 0.0055;
    const minPitch = this.firstPerson ? -0.85 : 0.08;
    const maxPitch = this.firstPerson ? 0.95 : 1.05;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.0045, minPitch, maxPitch);
  };

  private handlePointerUp = (e: PointerEvent) => {
    if (this.pointerDragging) {
      this.pointerDragging = false;
    }
    // Quick left tap/click with zero drag triggers punch/throw
    if (e.button === 0 && this.phase === 'playing' && !this.replay.isPlaying) {
      const moved =
        Math.abs(e.clientX - this.pointerDownX) + Math.abs(e.clientY - this.pointerDownY);
      if (moved < 5) {
        this.performPunchOrThrow();
      }
    }
  };

  private handleWheel = (e: WheelEvent) => {
    if (this.phase !== 'playing') return;
    this.camDistance = THREE.MathUtils.clamp(this.camDistance + e.deltaY * 0.004, 4.2, 13);
  };

  // Public API for React UI
  public startNewRun(): void {
    this.sound.unlock();
    this.resetCourse(Math.floor(Math.random() * 100000) + 1);
    this.phase = 'playing';
    this.keys.clear();
    this.justPressed.clear();
    this.sound.startMusic();
    this.emitHud();
  }

  public resumeGame(): void {
    if (this.phase === 'paused') {
      this.phase = 'playing';
      this.keys.clear();
      this.justPressed.clear();
      this.sound.startMusic();
      this.emitHud();
    }
  }

  public pauseGame(): void {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.replay.stopPlayback();
      this.keys.clear();
      this.sound.stopMusic();
      this.emitHud();
    }
  }

  public returnToTitle(): void {
    this.replay.stopPlayback();
    this.sound.stopMusic();
    this.firstPerson = false;
    this.ragdoll.setFirstPersonView(false);
    this.resetCourse(1337);
    this.phase = 'title';
    this.emitHud();
  }

  public setSkin(skinId: SkinId): void {
    this.skinId = skinId;
    this.ragdoll.applySkin(getSkinDef(skinId));
  }

  public setTrail(trailId: TrailId): void {
    this.trailId = trailId;
  }

  public setFriend(friendId: FriendId): void {
    this.friendId = friendId;
    const prevPos = this.buddy.pos.clone();
    this.scene.remove(this.buddy.mesh);
    this.scene.remove(this.buddy.beamMesh);
    this.buddy = this.buildBuddyAlly(friendId, prevPos);
    const def = getFriendDef(friendId);
    this.buddyStatus = `${def.name} Ready!`;
    this.buddyStatusTimer = 2.0;
    this.world.gravity.set(0, this.getBaseGravityY(), 0);
    this.emitHud();
  }

  private getFriendSpeedMult(): number {
    return this.friendId === 'turbo_fox' ? 1.22 : 1.0;
  }

  private getFriendJumpMult(): number {
    return this.friendId === 'gravity_owl' ? 1.14 : 1.0;
  }

  private getBaseGravityY(): number {
    if (this.activePowerUp?.type === 'low_grav') return -11.5;
    if (this.friendId === 'gravity_owl') return -17.2;
    return -22;
  }

  public syncSaveTotals(coins: number, bestDist: number, bestCp: number): void {
    this.totalCoins = coins;
    this.bestDistance = bestDist;
    this.bestCheckpoints = bestCp;
  }

  public toggleRagdollAction(): void {
    if (this.phase !== 'playing' || this.replay.isPlaying) return;
    const limp = this.ragdoll.toggleLimp();
    this.sound.playRagdollToggle(limp);
    this.emitHud();
  }

  public toggleSlowMoAction(): void {
    if (this.phase !== 'playing' || this.replay.isPlaying) return;
    if (!this.slowMoActive && this.slowMoEnergy > 12) {
      this.slowMoActive = true;
    } else {
      this.slowMoActive = false;
    }
    this.sound.setSlowMo(this.slowMoActive);
    this.emitHud();
  }

  public toggleFirstPersonAction(): void {
    if (this.phase !== 'playing' || this.replay.isPlaying) return;
    this.firstPerson = !this.firstPerson;
    this.ragdoll.setFirstPersonView(this.firstPerson);
    this.camPitch = this.firstPerson
      ? THREE.MathUtils.clamp(this.camPitch, -0.35, 0.35)
      : THREE.MathUtils.clamp(this.camPitch, 0.18, 0.85);
    this.sound.playCameraToggle();
    this.showBanner(this.firstPerson ? '1st Person View' : '3rd Person View');
    this.emitHud();
  }

  public toggleReplayAction(): void {
    if (this.replay.isPlaying) {
      this.replay.stopPlayback();
      this.ragdoll.setFirstPersonView(this.firstPerson);
      this.ragdoll.syncMeshes();
    } else if (this.replay.hasClip()) {
      this.ragdoll.setFirstPersonView(false);
      this.replay.startPlayback();
    }
    this.emitHud();
  }

  private performPunchOrThrow(): void {
    if (this.ragdoll.grabbedBody) {
      const thrownBoss = this.activeChunks.find((c) => c.boss?.body === this.ragdoll.grabbedBody)?.boss;
      this.ragdoll.throwGrabbed();
      if (thrownBoss) {
        thrownBoss.ragdollTimer = Math.max(thrownBoss.ragdollTimer, 2.2);
        this.showBanner(`Launched ${thrownBoss.name}!`);
      }
      this.sound.playPunch();
      return;
    }
    const allProps: CANNON.Body[] = [];
    for (const c of this.activeChunks) {
      for (const p of c.props) {
        if (!p.exploded) allProps.push(p.body);
      }
      for (const g of c.glasses) {
        if (!g.broken) allProps.push(g.body);
      }
      for (const v of c.vehicles) {
        allProps.push(v.body);
      }
      if (c.boss && !c.boss.defeated) {
        allProps.push(c.boss.body);
      }
    }
    const isSuper = this.activePowerUp?.type === 'super_punch';
    const hit = this.ragdoll.triggerPunch(isSuper, allProps);
    this.sound.playPunch();

    // Check melee punch against active Boss (triggers boss ragdoll!)
    const pPos = this.ragdoll.parts.torso.body.position;
    let hitBoss = false;
    for (const c of this.activeChunks) {
      const b = c.boss;
      if (!b || b.defeated) continue;
      const dx = b.body.position.x - pPos.x;
      const dz = b.body.position.z - pPos.z;
      const dist = Math.hypot(dx, (b.body.position.y - pPos.y) * 0.4, dz);
      if (dist < 3.6 * this.ragdoll.currentScale) {
        this.triggerBossRagdoll(b, dx, dz, isSuper ? 2.6 : 1.5, isSuper ? 440 : 220);
        this.damageBoss(c, b, isSuper ? 2 : 1, isSuper ? 'SUPER PUNCH RAGDOLL!' : 'Punch Knockdown!');
        hitBoss = true;
      }
    }

    if ((hit || hitBoss) && isSuper) {
      this.camShakeTrauma = Math.min(1, this.camShakeTrauma + 0.45);
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.04);
    }
  }

  private performGrabOrThrow(): void {
    if (this.ragdoll.isClinging) {
      this.ragdoll.releaseCling(false);
      this.emitHud();
      return;
    }
    if (this.ragdoll.seatedVehicle) {
      this.ragdoll.dismountVehicle(true);
      this.sound.playJump();
      this.emitHud();
      return;
    }
    if (this.ragdoll.grabbedBody) {
      const thrownBoss = this.activeChunks.find((c) => c.boss?.body === this.ragdoll.grabbedBody)?.boss;
      this.ragdoll.throwGrabbed();
      if (thrownBoss) {
        thrownBoss.ragdollTimer = Math.max(thrownBoss.ragdollTimer, 2.2);
        this.showBanner(`Tossed ${thrownBoss.name}!`);
      }
      this.sound.playPunch();
      this.emitHud();
      return;
    }

    // Check nearest drivable vehicle first
    const pelvisPos = this.ragdoll.parts.pelvis.body.position;
    let bestVehicle: VehicleActor | null = null;
    let bestVDist = 3.0 * this.ragdoll.currentScale;
    for (const c of this.activeChunks) {
      for (const v of c.vehicles) {
        const d = Math.hypot(
          v.body.position.x - pelvisPos.x,
          v.body.position.y - pelvisPos.y,
          v.body.position.z - pelvisPos.z,
        );
        if (d < bestVDist) {
          bestVDist = d;
          bestVehicle = v;
        }
      }
    }
    if (bestVehicle) {
      this.ragdoll.mountVehicle(bestVehicle.body, bestVehicle.kind);
      this.sound.playVehicleBoost();
      const label =
        bestVehicle.kind === 'kart'
          ? 'Turbo Kart'
          : bestVehicle.kind === 'buggy'
            ? 'Monster Buggy'
            : 'Jet Hover Sled';
      this.showBanner(`Mounted ${label}!`);
      this.emitHud();
      return;
    }

    // Check ragdolled/stunned boss in grab reach first, then movable props
    const ragdollBosses: CANNON.Body[] = [];
    for (const c of this.activeChunks) {
      if (c.boss && !c.boss.defeated && (c.boss.ragdollTimer > 0 || c.boss.aiPhase === 'stunned')) {
        ragdollBosses.push(c.boss.body);
      }
    }
    if (ragdollBosses.length > 0) {
      const grabbedBossBody = this.ragdoll.tryGrab(ragdollBosses, 3.6);
      if (grabbedBossBody) {
        this.sound.playJump();
        this.showBanner('Grabbed Boss! Click or [E] to Throw!');
        this.emitHud();
        return;
      }
    }

    const grabbable: CANNON.Body[] = [];
    for (const c of this.activeChunks) {
      for (const p of c.props) {
        if (!p.exploded && p.kind !== 'cannonball') grabbable.push(p.body);
      }
    }
    const grabbed = this.ragdoll.tryGrab(grabbable);
    if (grabbed) {
      this.sound.playJump();
    }
    this.emitHud();
  }

  private scheduleNextTick(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(this.tick, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTimestamp) / 1000;
    this.lastTimestamp = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    this.update(dt);
    this.renderer.render(this.scene, this.camera);
    this.scheduleNextTick();
  };

  private update(dt: number): void {
    // Decay camera shake, banner, and Buddy-Bot HUD toast in real time
    this.camShakeTrauma = Math.max(0, this.camShakeTrauma - dt * 1.9);
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerText = null;
    }
    if (this.buddyStatusTimer > 0) {
      this.buddyStatusTimer -= dt;
      if (this.buddyStatusTimer <= 0) this.buddyStatus = null;
    }

    // Handle Replay Mode
    if (this.replay.isPlaying) {
      this.replay.stepPlayback(dt, this.ragdoll, this.camera, (spd) => {
        this.sound.playBoneImpact(spd);
      });
      this.updateParticles(dt * 0.6);
      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.1) {
        this.hudEmitAccum = 0;
        this.emitHud();
      }
      return;
    }

    // Title Screen Live World Camera Tour
    if (this.phase === 'title') {
      this.simTime += dt;
      this.titleTourAngle += dt * 0.25;
      const FIXED_DT = 1 / 60;
      this.physicsAccum = Math.min(this.physicsAccum + dt, FIXED_DT * 4);
      while (this.physicsAccum >= FIXED_DT) {
        this.physicsAccum -= FIXED_DT;
        this.stepChunkKinematics(FIXED_DT);
        this.ragdoll.step(FIXED_DT, { x: 0, z: 0 }, 0, false, false, false, (b) =>
          this.bodySurfaceLookup.get(b) ?? 'normal',
        );
        this.world.step(FIXED_DT);
        this.flushPendingWorldMutations();
      }
      this.ragdoll.syncMeshes();
      this.stepBuddyAlly(dt);
      this.updateContactShadow();
      this.updateParticles(dt);

      const tourX = Math.sin(this.titleTourAngle) * 11;
      const tourZ = 6 + Math.cos(this.titleTourAngle) * 6;
      this.camera.position.set(tourX, 6.2 + Math.sin(this.titleTourAngle * 1.5) * 1.0, tourZ);
      this.camera.lookAt(0, 1.8, -10);
      return;
    }

    if (this.phase === 'paused' || this.phase === 'gameover') {
      this.updateParticles(dt * 0.4);
      return;
    }

    // Process one-shot keyboard actions during playing
    if (this.justPressed.has('KeyF')) {
      this.toggleRagdollAction();
    }
    if (this.justPressed.has('KeyQ')) {
      this.toggleSlowMoAction();
    }
    if (this.justPressed.has('KeyR')) {
      this.toggleFirstPersonAction();
    }
    if (this.justPressed.has('KeyE')) {
      this.performGrabOrThrow();
    }
    if (this.justPressed.has('KeyV')) {
      this.performPunchOrThrow();
    }
    if (this.justPressed.has('KeyC')) {
      this.toggleReplayAction();
    }

    let jumpTrigger = this.justPressed.has('Space');
    this.justPressed.clear();

    // Hitstop pauses simulation physics briefly for meaty impacts
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.updateParticles(dt);
      this.updateThirdPersonCamera(dt);
      return;
    }

    // Slow-motion energy drain/recharge (Astro Owl gives 2x recharge!)
    if (this.slowMoActive) {
      this.slowMoEnergy = Math.max(0, this.slowMoEnergy - dt * 28);
      if (this.slowMoEnergy <= 0) {
        this.slowMoActive = false;
        this.sound.setSlowMo(false);
      }
    } else {
      const rechargeRate = this.friendId === 'gravity_owl' ? 32 : 16;
      this.slowMoEnergy = Math.min(100, this.slowMoEnergy + dt * rechargeRate);
    }

    // Active Power-Up expiration
    if (this.activePowerUp) {
      this.activePowerUp.remaining -= dt;
      if (this.activePowerUp.remaining <= 0) {
        this.activePowerUp = null;
        this.world.gravity.set(0, this.getBaseGravityY(), 0);
        this.ragdoll.setScale(1);
      }
    }

    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);

    const timeScale = this.slowMoActive ? 0.34 : 1.0;
    const simDt = dt * timeScale;
    this.simTime += simDt;

    // Input vector
    let mx = 0;
    let mz = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) mz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) mz += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;

    // Fixed 1/60Hz physics loop so active ragdoll forces & kinematics run on every single physics tick
    const FIXED_DT = 1 / 60;
    this.physicsAccum = Math.min(this.physicsAccum + simDt, FIXED_DT * 4);
    const lowGrav = this.activePowerUp?.type === 'low_grav';
    const jumpHeld = this.keys.has('Space');
    const speedMult = this.getFriendSpeedMult();
    const jumpMult = this.getFriendJumpMult();
    let anyJump = false;
    let anyBounce = false;
    let anyWallGrab = false;
    let anyWallClimb = false;

    while (this.physicsAccum >= FIXED_DT) {
      this.physicsAccum -= FIXED_DT;
      this.stepChunkKinematics(FIXED_DT);
      if (this.ragdoll.seatedVehicle) {
        this.stepVehicleDriving(FIXED_DT, mx, mz, jumpTrigger);
      }
      this.stepBosses(FIXED_DT);
      const stepRes = this.ragdoll.step(
        FIXED_DT,
        { x: mx, z: mz },
        this.camYaw,
        this.ragdoll.seatedVehicle ? false : jumpTrigger,
        jumpHeld,
        lowGrav,
        (b) => this.bodySurfaceLookup.get(b) ?? 'normal',
        speedMult,
        jumpMult,
      );
      jumpTrigger = false;
      if (stepRes.jumped) anyJump = true;
      if (stepRes.bouncedTrampoline) anyBounce = true;
      if (stepRes.grabbedWall) anyWallGrab = true;
      if (stepRes.climbedWall) anyWallClimb = true;

      this.world.step(FIXED_DT);
      this.flushPendingWorldMutations();
      this.replay.recordStep(FIXED_DT, this.ragdoll);
    }

    if (anyJump || anyWallClimb) this.sound.playJump();
    if (anyWallGrab) {
      this.sound.playWallGrab();
      const p = this.ragdoll.getPosition(_vec3A);
      this.spawnParticleBurst(p.x, p.y + 0.6, p.z, 8, [0x38bdf8, 0xfacc15, 0xffffff], 5);
      this.emitHud();
    }
    if (anyWallClimb) {
      const p = this.ragdoll.getPosition(_vec3A);
      this.spawnParticleBurst(p.x, p.y, p.z, 8, [0x10b981, 0xffffff], 5);
      this.emitHud();
    }
    if (anyBounce) {
      this.sound.playBoing();
      const p = this.ragdoll.getPosition(_vec3A);
      this.spawnParticleBurst(p.x, p.y - 0.5, p.z, 10, [0x38bdf8, 0xfacc15, 0xffffff], 6);
    }

    this.ragdoll.syncMeshes();

    // Sync props, Buddy-Bot NPC ally, vehicles, collectibles, checkpoints, falling tiles, and trail particles
    this.stepBuddyAlly(simDt);
    this.stepPropsAndCollectibles(simDt);
    this.updateContactShadow();
    this.updateTrail(dt);
    this.updateParticles(dt);

    // Track distance & streaming infinite chunks
    const playerPos = this.ragdoll.getPosition(_vec3A);
    const dist = Math.max(0, -playerPos.z);
    if (dist > this.maxZReached) {
      this.maxZReached = dist;
    }

    // Stream new chunks ahead and recycle old chunks far behind
    const lastChunk = this.activeChunks[this.activeChunks.length - 1];
    if (lastChunk && playerPos.z - lastChunk.blueprint.zEnd < 78) {
      const { chunks, cursor } = generateChunkBatch(this.levelCursor, 3);
      this.levelCursor = cursor;
      for (const bp of chunks) {
        this.activeChunks.push(this.buildChunkInstance(bp));
      }
    }
    while (this.activeChunks.length > 9) {
      const oldest = this.activeChunks[0];
      if (oldest.blueprint.zEnd > playerPos.z + 28 && oldest.blueprint.zEnd > this.respawnPoint.z + 18) {
        this.activeChunks.shift();
        this.disposeChunk(oldest);
      } else {
        break;
      }
    }

    // Medic Drone Void Rescue before lethal void fall
    if (
      playerPos.y < this.respawnPoint.y - 7.5 &&
      this.friendId === 'heal_drone' &&
      this.buddy.rescueCooldown <= 0
    ) {
      this.buddy.rescueCooldown = 22;
      const rx = this.respawnPoint.x - playerPos.x;
      const rz = this.respawnPoint.z - playerPos.z;
      const rLen = Math.max(1, Math.hypot(rx, rz));
      for (const part of this.ragdoll.partList) {
        part.body.velocity.y = 18.5;
        part.body.velocity.x = (rx / rLen) * Math.min(9, rLen * 0.9);
        part.body.velocity.z = (rz / rLen) * Math.min(9, rLen * 0.9);
      }
      this.buddy.beamTo.copy(playerPos);
      this.buddy.beamTimer = 0.45;
      this.buddy.beamMesh.visible = true;
      this.sound.playPowerUp();
      this.spawnParticleBurst(playerPos.x, playerPos.y, playerPos.z, 16, [0x4ade80, 0xffffff], 8);
      this.buddyStatus = 'Medic Void Rescue!';
      this.buddyStatusTimer = 2.4;
      this.showBanner('Medic Drone Void Rescue!');
      this.emitHud();
    }

    // Fall into void check
    if (playerPos.y < this.respawnPoint.y - 13) {
      this.handleVoidFall();
    }

    // Update sun shadow frustum around player
    this.sunLight.position.set(playerPos.x + 16, playerPos.y + 30, playerPos.z + 14);
    this.sunLight.target.position.set(playerPos.x, playerPos.y, playerPos.z - 6);
    this.sunLight.target.updateMatrixWorld();

    // Update smooth collision-aware third-person orbital camera
    this.updateThirdPersonCamera(dt);

    // Throttled HUD updates (~10Hz)
    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.1) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  private flushPendingWorldMutations(): void {
    while (this.pendingGlassBreaks.length > 0) {
      const glassObj = this.pendingGlassBreaks.pop()!;
      this.world.removeBody(glassObj.body);
      glassObj.mesh.visible = false;
      this.sound.playGlassShatter();
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.03);
      this.spawnParticleBurst(
        glassObj.x,
        glassObj.y + glassObj.h * 0.5,
        glassObj.z,
        18,
        [0xbae6fd, 0xe0f2fe, 0xffffff],
        9,
        18,
        1.1,
      );
    }

    while (this.pendingBarrelDetonations.length > 0) {
      const prop = this.pendingBarrelDetonations.pop()!;
      this.detonateBarrel(prop);
    }
  }

  private stepChunkKinematics(simDt: number): void {
    for (const chunk of this.activeChunks) {
      // Swinging hammers & spinning wipeout bars
      for (const h of chunk.hazards) {
        h.phase += simDt * h.speed;
        if (h.kind === 'hammer') {
          const swingAngle = Math.sin(h.phase) * h.amplitude;
          h.mesh.rotation.z = swingAngle;
          const hx = h.pivot.x + Math.sin(swingAngle) * h.armLength;
          const hy = h.pivot.y - Math.cos(swingAngle) * h.armLength;
          h.body.position.set(hx, hy, h.pivot.z);
          h.body.quaternion.setFromEuler(0, 0, swingAngle);
          // Give kinematic velocity so collisions launch ragdoll realistically!
          const angVel = Math.cos(h.phase) * h.amplitude * h.speed;
          h.body.velocity.set(
            Math.cos(swingAngle) * h.armLength * angVel,
            Math.sin(swingAngle) * h.armLength * angVel,
            0,
          );
          h.body.angularVelocity.set(0, 0, angVel);
        } else {
          h.mesh.rotation.y = h.phase;
          h.body.quaternion.setFromEuler(0, h.phase, 0);
          h.body.angularVelocity.set(0, h.speed, 0);
        }
      }

      // Collapsing bridge tiles
      for (const tile of chunk.collapsingTiles) {
        if (tile.triggered && !tile.fallen) {
          tile.timer += simDt;
          // Warning wobble before dropping
          const shake = Math.sin(tile.timer * 48) * 0.08;
          tile.mesh.position.set(tile.basePos.x + shake, tile.basePos.y, tile.basePos.z);
          (tile.mesh.material as THREE.MeshStandardMaterial).color.setHex(0xef4444);
          if (tile.timer >= tile.collapseDelay) {
            tile.fallen = true;
            tile.body.type = CANNON.Body.DYNAMIC;
            tile.body.mass = 15;
            tile.body.updateMassProperties();
            tile.body.wakeUp();
            tile.body.velocity.set(0, -2, 0);
            tile.body.angularVelocity.set((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 3);
          }
        } else if (tile.fallen) {
          tile.mesh.position.set(tile.body.position.x, tile.body.position.y, tile.body.position.z);
          tile.mesh.quaternion.set(
            tile.body.quaternion.x,
            tile.body.quaternion.y,
            tile.body.quaternion.z,
            tile.body.quaternion.w,
          );
        }
      }

      // Cannons (only fire during playing)
      if (this.phase === 'playing') {
        for (const c of chunk.cannons) {
          c.cooldown -= simDt;
          const glowMat = c.muzzleGlow.material as THREE.MeshStandardMaterial;
          if (c.cooldown <= 0.45 && c.cooldown > 0) {
            c.telegraphing = true;
            glowMat.emissiveIntensity = 1.6;
            c.muzzleGlow.scale.setScalar(1.3);
          } else if (c.cooldown <= 0) {
            c.telegraphing = false;
            glowMat.emissiveIntensity = 0.2;
            c.muzzleGlow.scale.setScalar(1.0);
            c.cooldown = c.interval;
            this.fireCannon(chunk, c);
          }
        }
      }
    }
  }

  private stepVehicleDriving(simDt: number, mx: number, mz: number, jumpJustPressed: boolean): void {
    const seated = this.ragdoll.seatedVehicle;
    if (!seated) return;

    let vehicle: VehicleActor | null = null;
    for (const c of this.activeChunks) {
      for (const v of c.vehicles) {
        if (v.body === seated.body) {
          vehicle = v;
          break;
        }
      }
      if (vehicle) break;
    }
    if (!vehicle) return;

    if (vehicle.hopCooldown > 0) {
      vehicle.hopCooldown = Math.max(0, vehicle.hopCooldown - simDt);
    }

    const body = vehicle.body;
    body.wakeUp();
    _vQuat.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
    _vEuler.setFromQuaternion(_vQuat, 'YXZ');

    // Ground contact probe beneath chassis (ignores ragdoll parts)
    const probeDepth = vehicle.kind === 'buggy' ? 0.92 : 0.78;
    _vRayFrom.set(body.position.x, body.position.y, body.position.z);
    _vRayTo.set(body.position.x, body.position.y - probeDepth, body.position.z);
    let onGround = false;
    this.world.raycastAll(
      _vRayFrom,
      _vRayTo,
      { collisionFilterMask: GROUP_WORLD | GROUP_PROPS, skipBackfaces: true },
      (res) => {
        if (res.body && res.body !== body && res.body.collisionResponse) {
          onGround = true;
        }
      },
    );

    // Keep vehicle chassis upright (zero pitch/roll) while letting yaw steer freely
    _vEuler.set(0, _vEuler.y, 0, 'YXZ');
    _vTargetQuat.setFromEuler(_vEuler);
    _vQuatInv.copy(_vQuat).invert();
    _vDeltaQuat.copy(_vTargetQuat).multiply(_vQuatInv);
    if (_vDeltaQuat.w < 0) {
      _vDeltaQuat.set(-_vDeltaQuat.x, -_vDeltaQuat.y, -_vDeltaQuat.z, -_vDeltaQuat.w);
    }
    const w = Math.min(1, Math.max(-1, _vDeltaQuat.w));
    const angle = 2 * Math.acos(w);
    const s = Math.sqrt(Math.max(0.0001, 1 - w * w));
    let ax = -body.angularVelocity.x * 18;
    let az = -body.angularVelocity.z * 18;
    if (angle > 0.005) {
      _vAxis.set(_vDeltaQuat.x / s, _vDeltaQuat.y / s, _vDeltaQuat.z / s);
      ax += _vAxis.x * angle * 210;
      az += _vAxis.z * angle * 210;
    }
    body.torque.x += Math.max(-360, Math.min(360, ax)) * body.inertia.x;
    body.torque.z += Math.max(-360, Math.min(360, az)) * body.inertia.z;

    // Forward direction (-Z in local vehicle frame)
    _vec3A.set(0, 0, -1).applyQuaternion(_vQuat);
    _vec3A.y = 0;
    if (_vec3A.lengthSq() > 0.0001) _vec3A.normalize();

    const speedMult = this.getFriendSpeedMult();
    const maxFwd =
      (vehicle.kind === 'jet_scooter' ? 27.5 : vehicle.kind === 'kart' ? 23.5 : 20.5) * speedMult;
    const accel =
      (onGround
        ? vehicle.kind === 'jet_scooter'
          ? 56
          : vehicle.kind === 'kart'
            ? 48
            : 44
        : 14) * speedMult;
    const throttle = -mz; // W -> mz=-1 -> throttle=+1

    const fwdSpeed = body.velocity.x * _vec3A.x + body.velocity.z * _vec3A.z;
    if (Math.abs(throttle) > 0.05) {
      const targetSpd = throttle > 0 ? maxFwd : -11.5;
      const diff = targetSpd - fwdSpeed;
      const push = Math.max(-accel * 1.4, Math.min(accel, diff * 7.5)) * body.mass;
      body.force.x += _vec3A.x * push;
      body.force.z += _vec3A.z * push;
    } else if (onGround) {
      body.force.x += -body.velocity.x * body.mass * 2.8;
      body.force.z += -body.velocity.z * body.mass * 2.8;
    }

    // Crisp lateral tire grip when grounded so vehicles carve turns instead of skidding
    if (onGround) {
      _vec3B.set(-_vec3A.z, 0, _vec3A.x);
      const latSpeed = body.velocity.x * _vec3B.x + body.velocity.z * _vec3B.z;
      body.force.x += -_vec3B.x * latSpeed * body.mass * 9.0;
      body.force.z += -_vec3B.z * latSpeed * body.mass * 9.0;
    }

    // Responsive arcade steering (flips cleanly when reversing)
    const reverseSign = fwdSpeed < -1.5 ? -1 : 1;
    const steerRate =
      (vehicle.kind === 'jet_scooter' ? 3.2 : 2.8) * (onGround ? 1.0 : 0.55) * reverseSign;
    const targetYawVel = -mx * steerRate;
    body.angularVelocity.y += (targetYawVel - body.angularVelocity.y) * Math.min(1, simDt * 14);
    vehicle.steerVisual = -mx;

    // Hydraulic boost hop on Space
    if (jumpJustPressed && vehicle.hopCooldown <= 0) {
      vehicle.hopCooldown = 0.85;
      body.velocity.y = Math.max(body.velocity.y, 11.0);
      body.velocity.x += _vec3A.x * 8.5;
      body.velocity.z += _vec3A.z * 8.5;
      this.sound.playVehicleBoost();
      this.spawnParticleBurst(
        body.position.x - _vec3A.x * 1.2,
        body.position.y + 0.1,
        body.position.z - _vec3A.z * 1.2,
        12,
        [0xf97316, 0xfacc15, 0x38bdf8],
        8,
      );
    }

    // Hover thruster flare for Jet Hover Sled
    if (vehicle.thrusters.length > 0) {
      const pulse = Math.abs(throttle) > 0.05 ? 1.35 + Math.sin(this.simTime * 28) * 0.25 : 0.7;
      for (const fl of vehicle.thrusters) {
        fl.scale.set(1, pulse, 1);
      }
    }
  }

  private triggerBossRagdoll(
    boss: BossActor,
    dirX: number,
    dirZ: number,
    duration: number,
    impulseMag: number,
  ): void {
    boss.ragdollTimer = Math.max(boss.ragdollTimer, duration);
    const len = Math.max(0.1, Math.hypot(dirX, dirZ));
    const nx = dirX / len;
    const nz = dirZ / len;
    boss.body.wakeUp();
    boss.headBody.wakeUp();
    boss.armLBody.wakeUp();
    boss.armRBody.wakeUp();
    boss.body.applyImpulse(new CANNON.Vec3(nx * impulseMag, impulseMag * 0.45, nz * impulseMag));
    boss.headBody.applyImpulse(
      new CANNON.Vec3(nx * impulseMag * 0.25, impulseMag * 0.25, nz * impulseMag * 0.25),
    );
    boss.body.angularVelocity.set(
      (Math.random() - 0.5) * 6,
      (Math.random() - 0.5) * 5,
      (Math.random() - 0.5) * 6,
    );
  }

  private cleanupBossPhysics(b: BossActor, removeBarrier: boolean): void {
    for (const c of b.constraints) {
      this.world.removeConstraint(c);
    }
    b.constraints = [];
    this.world.removeBody(b.body);
    this.world.removeBody(b.headBody);
    this.world.removeBody(b.armLBody);
    this.world.removeBody(b.armRBody);
    if (b.rotorBody) this.world.removeBody(b.rotorBody);
    if (removeBarrier && !b.defeated) this.world.removeBody(b.barrierBody);
  }

  private applyBossUprightTorque(
    body: CANNON.Body,
    yaw: number,
    pitch: number,
    stiffness: number,
    damping: number,
  ): void {
    _vEuler.set(pitch, yaw, 0, 'YXZ');
    _vTargetQuat.setFromEuler(_vEuler);
    _vQuat.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
    _vDeltaQuat.copy(_vTargetQuat).multiply(_vQuat.invert());
    if (_vDeltaQuat.w < 0) {
      _vDeltaQuat.set(-_vDeltaQuat.x, -_vDeltaQuat.y, -_vDeltaQuat.z, -_vDeltaQuat.w);
    }
    const w = Math.min(1, Math.max(-1, _vDeltaQuat.w));
    const angle = 2 * Math.acos(w);
    const s = Math.sqrt(Math.max(0.0001, 1 - w * w));

    let ax = -body.angularVelocity.x * damping;
    let ay = -body.angularVelocity.y * damping;
    let az = -body.angularVelocity.z * damping;

    if (angle > 0.004) {
      _vAxis.set(_vDeltaQuat.x / s, _vDeltaQuat.y / s, _vDeltaQuat.z / s);
      ax += _vAxis.x * angle * stiffness;
      ay += _vAxis.y * angle * stiffness;
      az += _vAxis.z * angle * stiffness;
    }

    const maxAlpha = 320;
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

  private damageBoss(_chunk: ChunkInstance, boss: BossActor, amount: number, reason: string): void {
    if (boss.defeated) return;
    boss.hp = Math.max(0, boss.hp - amount);
    boss.flashTimer = 0.24;
    this.sound.playBossHit();
    this.camShakeTrauma = Math.min(1, this.camShakeTrauma + 0.55);
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.045);

    const bx = boss.body.position.x;
    const by = boss.body.position.y + 0.6;
    const bz = boss.body.position.z;
    this.spawnParticleBurst(bx, by, bz, 18, [0xfacc15, 0xf97316, 0xffffff], 10);

    if (boss.hp <= 0) {
      boss.defeated = true;
      boss.ragdollTimer = 2.0;
      boss.koTimer = 1.6;
      if (this.ragdoll.grabbedBody === boss.body) {
        this.ragdoll.releaseGrab();
      }
      if (boss.rotorBody) this.world.removeBody(boss.rotorBody);
      this.world.removeBody(boss.barrierBody);
      if (boss.rotorMesh) boss.rotorMesh.visible = false;
      boss.barrierMesh.visible = false;
      for (const sw of boss.shockwaves) {
        sw.mesh.visible = false;
      }
      boss.shockwaves = [];

      // Hilarious KO Ragdoll cartwheel launch
      boss.body.velocity.set((Math.random() - 0.5) * 12, 13.5, -14);
      boss.body.angularVelocity.set(6, 5, (Math.random() - 0.5) * 9);

      this.runCoins += 25;
      this.totalCoins += 25;
      this.sound.playBossDefeat();
      this.showBanner(`${boss.name} RAGDOLL KO! +25 Coins`);
      this.spawnParticleBurst(
        bx,
        by + 1,
        bz,
        36,
        [0xfacc15, 0x10b981, 0x38bdf8, 0xf43f5e, 0xffffff],
        15,
        10,
        1.4,
      );
    } else {
      this.showBanner(`${reason} (${boss.hp}/${boss.maxHp} HP)`);
    }
    this.emitHud();
  }

  private spawnBossShockwave(
    chunk: ChunkInstance,
    boss: BossActor,
    colorHex: number,
    speed: number,
    maxRadius: number,
  ): void {
    const ringGeo = new THREE.RingGeometry(0.85, 1.2, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: colorHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
      }),
    );
    ringMesh.position.set(boss.body.position.x, boss.arenaCenter.y + 0.14, boss.body.position.z);
    chunk.group.add(ringMesh);
    boss.shockwaves.push({
      mesh: ringMesh,
      origin: new THREE.Vector3(boss.body.position.x, boss.arenaCenter.y, boss.body.position.z),
      radius: 1.5,
      maxRadius,
      speed,
      hitPlayer: false,
      done: false,
    });
  }

  private stepBuddyAlly(simDt: number): void {
    const playerPos = this.ragdoll.getPosition(_vec3A);
    const rightX = Math.cos(this.camYaw);
    const rightZ = -Math.sin(this.camYaw);
    const fwdX = -Math.sin(this.camYaw);
    const fwdZ = -Math.cos(this.camYaw);

    // Stay beside player in 3P; slightly forward-right in 1P so player sees Friend defending!
    const forwardBias = this.firstPerson ? 1.05 : -0.35;
    const targetX = playerPos.x + rightX * 1.55 + fwdX * forwardBias;
    const targetY = playerPos.y + 1.35 * this.ragdoll.currentScale + Math.sin(this.simTime * 4.2) * 0.16;
    const targetZ = playerPos.z + rightZ * 1.55 + fwdZ * forwardBias;

    _vec3B.set(targetX, targetY, targetZ);
    this.buddy.pos.lerp(_vec3B, 1 - Math.exp(-8 * simDt));
    this.buddy.mesh.position.copy(this.buddy.pos);

    const flamePulse = 0.85 + Math.sin(this.simTime * 26) * 0.25;
    this.buddy.thrusterFlame.scale.set(1, flamePulse, 1);
    this.buddy.shieldRing.rotation.z += simDt * 2.4;
    this.buddy.armL.position.z = 0.16 + Math.sin(this.simTime * 5) * 0.04;
    this.buddy.armR.position.z = 0.16 - Math.sin(this.simTime * 5) * 0.04;

    if (this.buddy.beamTimer > 0) {
      this.buddy.beamTimer -= simDt;
      if (this.buddy.beamTimer <= 0) {
        this.buddy.beamMesh.visible = false;
      } else {
        _vec3C.addVectors(this.buddy.pos, this.buddy.beamTo).multiplyScalar(0.5);
        const beamLen = Math.max(0.1, this.buddy.pos.distanceTo(this.buddy.beamTo));
        this.buddy.beamMesh.position.copy(_vec3C);
        this.buddy.beamMesh.lookAt(this.buddy.beamTo);
        this.buddy.beamMesh.scale.set(1, 1, beamLen);
      }
    }

    if (this.phase !== 'playing' || this.replay.isPlaying) {
      _vec3C.set(playerPos.x + fwdX * 6, playerPos.y + 1.2, playerPos.z + fwdZ * 6);
      this.buddy.mesh.lookAt(_vec3C);
      return;
    }

    if (this.buddy.zapCooldown > 0) this.buddy.zapCooldown = Math.max(0, this.buddy.zapCooldown - simDt);
    if (this.buddy.attackCooldown > 0) this.buddy.attackCooldown = Math.max(0, this.buddy.attackCooldown - simDt);
    if (this.buddy.pulseCooldown > 0) this.buddy.pulseCooldown = Math.max(0, this.buddy.pulseCooldown - simDt);
    if (this.buddy.healCooldown > 0) this.buddy.healCooldown = Math.max(0, this.buddy.healCooldown - simDt);
    if (this.buddy.rescueCooldown > 0) this.buddy.rescueCooldown = Math.max(0, this.buddy.rescueCooldown - simDt);

    const def = getFriendDef(this.friendId);

    // 0. Medic Drone Auto-Heal power
    if (this.friendId === 'heal_drone' && this.buddy.healCooldown <= 0 && this.hearts < this.maxHearts) {
      this.hearts = Math.min(this.maxHearts, this.hearts + 1);
      this.buddy.healCooldown = 18;
      this.buddy.beamTo.copy(playerPos);
      this.buddy.beamTimer = 0.35;
      this.buddy.beamMesh.visible = true;
      this.sound.playPowerUp();
      this.spawnParticleBurst(playerPos.x, playerPos.y + 0.8, playerPos.z, 14, [0x4ade80, 0xf43f5e, 0xffffff], 7);
      this.buddyStatus = 'Medic Healed +1 Heart!';
      this.buddyStatusTimer = 2.2;
      this.emitHud();
    }

    // 1. Intercept incoming cannonballs near player
    if (this.buddy.zapCooldown <= 0) {
      let bestShot: DynamicProp | null = null;
      let bestDist = 7.8;
      for (const chunk of this.activeChunks) {
        for (const prop of chunk.props) {
          if (prop.exploded || prop.kind !== 'cannonball') continue;
          const d = Math.hypot(
            prop.body.position.x - playerPos.x,
            prop.body.position.y - playerPos.y,
            prop.body.position.z - playerPos.z,
          );
          if (d < bestDist) {
            bestDist = d;
            bestShot = prop;
          }
        }
      }
      if (bestShot) {
        this.buddy.beamTo.set(bestShot.body.position.x, bestShot.body.position.y, bestShot.body.position.z);
        bestShot.exploded = true;
        this.world.removeBody(bestShot.body);
        bestShot.mesh.visible = false;
        this.buddy.mesh.lookAt(this.buddy.beamTo);
        this.buddy.beamTimer = 0.22;
        this.buddy.beamMesh.visible = true;
        this.buddy.zapCooldown = this.friendId === 'turbo_fox' ? 0.32 : 0.5;
        if (this.friendId === 'bomber_pup') {
          this.sound.playExplosion();
          this.spawnParticleBurst(this.buddy.beamTo.x, this.buddy.beamTo.y, this.buddy.beamTo.z, 16, [0xf97316, 0xfacc15, 0xef4444], 10);
        } else {
          this.sound.playBuddyZap();
          this.spawnParticleBurst(this.buddy.beamTo.x, this.buddy.beamTo.y, this.buddy.beamTo.z, 12, [def.beamColor, 0xffffff, 0xfacc15], 8);
        }
        this.buddyStatus = `${def.name} Blocked Shot!`;
        this.buddyStatusTimer = 2.0;
        this.emitHud();
      }
    }

    // 2. Defend against fast loose props (and Shield Bear shoves lunging bosses!)
    if (this.buddy.pulseCooldown <= 0) {
      let pushed = false;
      const pushRadius = this.friendId === 'shield_bear' ? 5.2 : 3.4;

      if (this.friendId === 'shield_bear') {
        for (const chunk of this.activeChunks) {
          const b = chunk.boss;
          if (!b || b.defeated || b.ragdollTimer > 0) continue;
          const dx = b.body.position.x - playerPos.x;
          const dz = b.body.position.z - playerPos.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 4.5 && dist > 0.1) {
            this.triggerBossRagdoll(b, dx, dz, 2.4, 280);
            this.buddy.beamTo.set(b.body.position.x, b.body.position.y, b.body.position.z);
            this.buddy.beamTimer = 0.24;
            this.buddy.beamMesh.visible = true;
            this.buddy.pulseCooldown = 3.0;
            this.sound.playBuddyZap();
            this.spawnParticleBurst(b.body.position.x, b.body.position.y, b.body.position.z, 14, [def.beamColor, 0xffffff], 8);
            this.buddyStatus = 'Shield Bear Shoved Boss!';
            this.buddyStatusTimer = 2.0;
            pushed = true;
            this.emitHud();
            break;
          }
        }
      }

      if (!pushed) {
        for (const chunk of this.activeChunks) {
          for (const prop of chunk.props) {
            if (prop.exploded || prop.kind === 'cannonball' || prop.body === this.ragdoll.grabbedBody) continue;
            const pSpd = Math.hypot(prop.body.velocity.x, prop.body.velocity.y, prop.body.velocity.z);
            if (pSpd < 4.5) continue;
            const dx = prop.body.position.x - playerPos.x;
            const dz = prop.body.position.z - playerPos.z;
            const dist = Math.hypot(dx, prop.body.position.y - playerPos.y, dz);
            if (dist < pushRadius && dist > 0.05) {
              const forceVel = this.friendId === 'shield_bear' ? 14 : 10;
              prop.body.velocity.set((dx / dist) * forceVel, 5.2, (dz / dist) * forceVel);
              this.buddy.beamTo.set(prop.body.position.x, prop.body.position.y, prop.body.position.z);
              this.buddy.beamTimer = 0.18;
              this.buddy.beamMesh.visible = true;
              this.buddy.pulseCooldown = 2.0;
              this.sound.playBuddyZap();
              this.spawnParticleBurst(playerPos.x, playerPos.y + 0.8, playerPos.z, 10, [def.beamColor, 0xffffff], 6);
              this.buddyStatus = `${def.name} Shield Push!`;
              this.buddyStatusTimer = 1.8;
              pushed = true;
              break;
            }
          }
          if (pushed) break;
        }
      }
    }

    // 3. Help attack active boss inside boss arena with Friend-specific powers
    let lookedAtThreat = false;
    for (const chunk of this.activeChunks) {
      const b = chunk.boss;
      if (!b || b.defeated) continue;
      if (playerPos.z < chunk.blueprint.zStart + 2 && playerPos.z > chunk.blueprint.zEnd - 4) {
        this.buddy.beamTo.set(b.body.position.x, b.body.position.y, b.body.position.z);
        this.buddy.mesh.lookAt(this.buddy.beamTo);
        lookedAtThreat = true;
        if (this.buddy.attackCooldown <= 0) {
          this.buddy.beamTimer = 0.3;
          this.buddy.beamMesh.visible = true;
          const dx = b.body.position.x - this.buddy.pos.x;
          const dz = b.body.position.z - this.buddy.pos.z;

          if (this.friendId === 'bomber_pup') {
            this.buddy.attackCooldown = 3.2;
            this.sound.playExplosion();
            this.triggerBossRagdoll(b, dx, dz, 2.8, 360);
            this.spawnParticleBurst(b.body.position.x, b.body.position.y, b.body.position.z, 22, [0xf97316, 0xfacc15, 0xef4444], 12);
            this.damageBoss(chunk, b, 2, 'Boomer Rocket Ragdoll!');
            this.buddyStatus = 'Boomer Rocket Ragdoll!';
          } else if (this.friendId === 'shield_bear') {
            this.buddy.attackCooldown = 3.2;
            this.sound.playBuddyZap();
            this.triggerBossRagdoll(b, dx, dz, 2.5, 310);
            this.damageBoss(chunk, b, 2, 'Shield Bear Heavy Slam!');
            this.buddyStatus = 'Shield Bear Slam!';
          } else if (this.friendId === 'gravity_owl') {
            this.buddy.attackCooldown = 3.0;
            this.sound.playBuddyZap();
            this.triggerBossRagdoll(b, dx, dz, 2.4, 240);
            b.body.velocity.y = Math.max(b.body.velocity.y, 8.5);
            this.damageBoss(chunk, b, 1, 'Astro Owl Gravity Slam!');
            this.buddyStatus = 'Astro Owl Lift!';
          } else if (this.friendId === 'turbo_fox') {
            this.buddy.attackCooldown = 2.3;
            this.sound.playBuddyZap();
            this.damageBoss(chunk, b, 1, 'Turbo Fox Rapid Zap!');
            this.buddyStatus = 'Turbo Fox Rapid Zap!';
          } else if (this.friendId === 'heal_drone') {
            this.buddy.attackCooldown = 3.4;
            this.sound.playBuddyZap();
            this.damageBoss(chunk, b, 1, 'Medic Laser Strike!');
            this.buddyStatus = 'Medic Laser Strike!';
          } else {
            this.buddy.attackCooldown = 2.8;
            this.sound.playBuddyZap();
            if (b.aiPhase === 'stunned') {
              this.triggerBossRagdoll(b, dx, dz, 1.4, 180);
            }
            this.damageBoss(chunk, b, 1, 'Buddy Laser Strike!');
            this.buddyStatus = 'Buddy Struck Boss!';
          }
          this.buddyStatusTimer = 2.0;
          this.emitHud();
        }
        break;
      }
    }

    if (!lookedAtThreat && this.buddy.beamTimer <= 0) {
      _vec3C.set(playerPos.x + fwdX * 8, playerPos.y + 1.2, playerPos.z + fwdZ * 8);
      this.buddy.mesh.lookAt(_vec3C);
    }
  }

  private syncBossMeshes(b: BossActor): void {
    b.mesh.position.set(b.body.position.x, b.body.position.y, b.body.position.z);
    b.mesh.quaternion.set(
      b.body.quaternion.x,
      b.body.quaternion.y,
      b.body.quaternion.z,
      b.body.quaternion.w,
    );
    b.headMesh.position.set(b.headBody.position.x, b.headBody.position.y, b.headBody.position.z);
    b.headMesh.quaternion.set(
      b.headBody.quaternion.x,
      b.headBody.quaternion.y,
      b.headBody.quaternion.z,
      b.headBody.quaternion.w,
    );
    b.armLMesh.position.set(b.armLBody.position.x, b.armLBody.position.y, b.armLBody.position.z);
    b.armLMesh.quaternion.set(
      b.armLBody.quaternion.x,
      b.armLBody.quaternion.y,
      b.armLBody.quaternion.z,
      b.armLBody.quaternion.w,
    );
    b.armRMesh.position.set(b.armRBody.position.x, b.armRBody.position.y, b.armRBody.position.z);
    b.armRMesh.quaternion.set(
      b.armRBody.quaternion.x,
      b.armRBody.quaternion.y,
      b.armRBody.quaternion.z,
      b.armRBody.quaternion.w,
    );
  }

  private stepBosses(simDt: number): void {
    const pPos = this.ragdoll.getPosition(_vec3A);

    for (const chunk of this.activeChunks) {
      const b = chunk.boss;
      if (!b) continue;

      // Ragdoll KO tumble countdown after defeat
      if (b.defeated) {
        if (b.koTimer > 0) {
          b.koTimer -= simDt;
          this.syncBossMeshes(b);
          if (b.koTimer <= 0) {
            this.cleanupBossPhysics(b, false);
            b.mesh.visible = false;
            b.headMesh.visible = false;
            b.armLMesh.visible = false;
            b.armRMesh.visible = false;
          }
        }
        continue;
      }

      // Hit flash visual feedback
      if (b.flashTimer > 0) {
        b.flashTimer = Math.max(0, b.flashTimer - simDt);
        b.bodyMat.emissive.setHex(b.flashTimer > 0 ? 0xfacc15 : 0x000000);
        b.bodyMat.emissiveIntensity = b.flashTimer > 0 ? 0.65 : 0;
      }

      // Spin King Wipeout rotor continuously
      if (b.rotorBody && b.rotorMesh) {
        const rSpeed = b.ragdollTimer > 0 ? 0.4 : b.aiPhase === 'attack' ? 3.8 : b.aiPhase === 'stunned' ? 0.6 : 2.15;
        b.rotorBody.position.set(b.body.position.x, b.arenaCenter.y + 1.05, b.body.position.z);
        const curRotY = (b.rotorMesh.rotation.y + simDt * rSpeed) % (Math.PI * 2);
        b.rotorBody.quaternion.setFromEuler(0, curRotY, 0);
        b.rotorBody.angularVelocity.set(0, rSpeed, 0);
        b.rotorMesh.position.set(b.rotorBody.position.x, b.rotorBody.position.y, b.rotorBody.position.z);
        b.rotorMesh.rotation.y = curRotY;
      }

      // Update expanding seismic shockwaves
      for (const sw of b.shockwaves) {
        if (sw.done) continue;
        sw.radius += sw.speed * simDt;
        sw.mesh.scale.setScalar(sw.radius);
        const distXZ = Math.hypot(pPos.x - sw.origin.x, pPos.z - sw.origin.z);
        if (
          !sw.hitPlayer &&
          Math.abs(distXZ - sw.radius) < 1.05 &&
          pPos.y < b.arenaCenter.y + 1.45
        ) {
          sw.hitPlayer = true;
          this.ragdoll.applyExplosionImpulse(sw.origin, sw.maxRadius + 2, 84);
          this.sound.playBoneImpact(13);
          this.camShakeTrauma = Math.min(1, this.camShakeTrauma + 0.55);
        }
        if (sw.radius >= sw.maxRadius) {
          sw.done = true;
          sw.mesh.visible = false;
        }
      }

      // Ring-out safety: if living ragdolled boss is tossed off the platform, deal Ring-Out slam & bounce back!
      if (b.body.position.y < b.arenaCenter.y - 7.5) {
        if (this.ragdoll.grabbedBody === b.body) {
          this.ragdoll.releaseGrab();
        }
        this.damageBoss(chunk, b, 5, 'RING-OUT SLAM!');
        if (!b.defeated) {
          b.body.position.set(b.arenaCenter.x, b.arenaCenter.y + 5.2, b.arenaCenter.z);
          b.headBody.position.set(b.arenaCenter.x, b.arenaCenter.y + 7.2, b.arenaCenter.z);
          b.armLBody.position.set(b.arenaCenter.x - 1.8, b.arenaCenter.y + 5.6, b.arenaCenter.z);
          b.armRBody.position.set(b.arenaCenter.x + 1.8, b.arenaCenter.y + 5.6, b.arenaCenter.z);
          b.body.velocity.set(0, 3, 0);
          b.headBody.velocity.set(0, 3, 0);
          b.armLBody.velocity.set(0, 3, 0);
          b.armRBody.velocity.set(0, 3, 0);
          b.ragdollTimer = 1.2;
        }
        this.syncBossMeshes(b);
        continue;
      }

      // Check active player arena entry
      const bp = chunk.blueprint;
      if (this.phase !== 'playing' || pPos.z > bp.zStart - 1.5 || pPos.z < bp.zEnd - 4) {
        if (b.ragdollTimer <= 0) {
          this.applyBossUprightTorque(b.body, b.yaw, 0, 180, 22);
          this.applyBossUprightTorque(b.headBody, b.yaw, 0, 140, 18);
          this.applyBossUprightTorque(b.armLBody, b.yaw, 0, 100, 14);
          this.applyBossUprightTorque(b.armRBody, b.yaw, 0, 100, 14);
        }
        this.syncBossMeshes(b);
        continue;
      }

      // Keep boss ragdolled while held by player
      if (this.ragdoll.grabbedBody === b.body) {
        b.ragdollTimer = Math.max(b.ragdollTimer, 0.45);
      }

      // 1. High-speed vehicle ram damage + ragdoll against boss
      if (this.ragdoll.seatedVehicle) {
        const vb = this.ragdoll.seatedVehicle.body;
        const vSpeed = Math.hypot(vb.velocity.x, vb.velocity.z);
        const dx = b.body.position.x - vb.position.x;
        const dz = b.body.position.z - vb.position.z;
        const dist = Math.hypot(dx, dz);
        if (vSpeed > 6.2 && dist < 3.4) {
          const len = Math.max(0.1, dist);
          vb.velocity.set((-dx / len) * 9.5, 5.5, (-dz / len) * 9.5);
          this.triggerBossRagdoll(b, dx, dz, 2.5, 380);
          this.damageBoss(chunk, b, 2, 'Vehicle Ram Ragdoll!');
          if (b.defeated) {
            this.syncBossMeshes(b);
            continue;
          }
        }
      }

      // 2. Fast thrown crates / cannonballs hitting boss
      for (const prop of chunk.props) {
        if (prop.exploded) continue;
        if (prop.kind !== 'crate' && prop.kind !== 'cannonball') continue;
        const pSpd = Math.hypot(prop.body.velocity.x, prop.body.velocity.y, prop.body.velocity.z);
        if (pSpd < 6.5) continue;
        const dx = b.body.position.x - prop.body.position.x;
        const dz = b.body.position.z - prop.body.position.z;
        const dist = Math.hypot(dx, (prop.body.position.y - b.body.position.y) * 0.5, dz);
        if (dist < 2.85) {
          prop.body.velocity.scale(-0.4, prop.body.velocity);
          this.triggerBossRagdoll(b, dx, dz, 1.8, 240);
          this.damageBoss(chunk, b, 1, 'Direct Hit Ragdoll!');
          if (b.defeated) break;
        }
      }
      if (b.defeated) {
        this.syncBossMeshes(b);
        continue;
      }

      // 3. Boss body contact slam knockback (only when upright and not stunned/ragdolled)
      const closeDist = Math.hypot(pPos.x - b.body.position.x, pPos.z - b.body.position.z);
      if (
        !this.ragdoll.seatedVehicle &&
        b.aiPhase !== 'stunned' &&
        b.ragdollTimer <= 0 &&
        this.invulnTimer <= 0 &&
        closeDist < 2.25 &&
        Math.abs(pPos.y - b.arenaCenter.y) < 3.2
      ) {
        _vec3B.set(b.body.position.x, b.arenaCenter.y, b.body.position.z);
        this.ragdoll.applyExplosionImpulse(_vec3B, 5.2, 56);
        this.sound.playBoneImpact(11);
        this.invulnTimer = 0.65;
      }

      // 4. Full Limp Ragdoll vs Active Upright Boss Stabilization & AI
      if (b.ragdollTimer > 0) {
        b.ragdollTimer = Math.max(0, b.ragdollTimer - simDt);
        if (b.ragdollTimer <= 0) {
          // Recover back upright onto feet!
          b.body.velocity.y = Math.max(b.body.velocity.y, 4.5);
          b.aiPhase = 'idle';
          b.phaseTimer = 0.9;
        }
        this.syncBossMeshes(b);
        continue;
      }

      // Active upright balance & arena stay-bounds
      const toPlayerX = pPos.x - b.body.position.x;
      const toPlayerZ = pPos.z - b.body.position.z;
      const targetYaw = Math.atan2(toPlayerX, toPlayerZ);
      let yawDiff = targetYaw - b.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      b.yaw += yawDiff * Math.min(1, simDt * 8);

      // Gentle arena boundary pushback while upright so boss doesn't walk off edge
      const relX = b.body.position.x - b.arenaCenter.x;
      const relZ = b.body.position.z - b.arenaCenter.z;
      if (Math.abs(relX) > b.arenaHalfW) {
        b.body.velocity.x += -Math.sign(relX) * 18 * simDt;
      }
      if (Math.abs(relZ) > b.arenaHalfD) {
        b.body.velocity.z += -Math.sign(relZ) * 18 * simDt;
      }

      const armPitch =
        b.aiPhase === 'telegraph' ? -2.2 : b.aiPhase === 'attack' ? 0.85 : Math.sin(this.simTime * 4) * 0.25;
      const dizzyRoll = b.aiPhase === 'stunned' ? Math.sin(this.simTime * 11) * 0.22 : 0;
      this.applyBossUprightTorque(b.body, b.yaw, dizzyRoll, 210, 24);
      this.applyBossUprightTorque(b.headBody, b.yaw, dizzyRoll * 1.4, 150, 18);
      this.applyBossUprightTorque(b.armLBody, b.yaw, armPitch, 110, 14);
      this.applyBossUprightTorque(b.armRBody, b.yaw, -armPitch * 0.4 + (b.aiPhase === 'telegraph' ? -2.2 : 0), 110, 14);

      b.phaseTimer -= simDt;
      if (b.aiPhase === 'idle') {
        const moveSpd =
          b.kind === 'turbo_bull'
            ? 3.8
            : b.kind === 'king_wipeout' || b.kind === 'hyper_dragon'
              ? 3.45
              : 2.9;
        const dist = Math.hypot(toPlayerX, toPlayerZ);
        if (dist > 3.0) {
          const tvx = (toPlayerX / dist) * moveSpd;
          const tvz = (toPlayerZ / dist) * moveSpd;
          b.body.force.x += (tvx - b.body.velocity.x) * b.body.mass * 5.5;
          b.body.force.z += (tvz - b.body.velocity.z) * b.body.mass * 5.5;
        }
        if (b.phaseTimer <= 0) {
          b.aiPhase = 'telegraph';
          b.phaseTimer = 0.62;
        }
      } else if (b.aiPhase === 'telegraph') {
        b.bodyMat.emissive.setHex(0xf97316);
        b.bodyMat.emissiveIntensity = 0.5 + Math.sin(this.simTime * 30) * 0.35;
        if (b.phaseTimer <= 0) {
          b.bodyMat.emissive.setHex(0x000000);
          b.bodyMat.emissiveIntensity = 0;
          b.aiPhase = 'attack';
          b.phaseTimer = 0.85;
          b.attackCount++;

          const baseAng = Math.atan2(toPlayerX, toPlayerZ);
          const fireSpread = (offsets: number[]) => {
            offsets.forEach((offset) => {
              const ang = baseAng + offset;
              this.fireCannon(chunk, {
                group: b.mesh,
                muzzleGlow: b.mesh.children[0] as THREE.Mesh,
                origin: new THREE.Vector3(
                  b.body.position.x + Math.sin(ang) * 2.0,
                  b.arenaCenter.y + 1.75,
                  b.body.position.z + Math.cos(ang) * 2.0,
                ),
                dir: new THREE.Vector3(Math.sin(ang), 0.14, Math.cos(ang)).normalize(),
                cooldown: 1,
                interval: 2,
                telegraphing: false,
              });
            });
          };

          if (b.kind === 'hammerbot') {
            this.spawnBossShockwave(chunk, b, 0xfacc15, 12.6, 13.5);
            this.spawnBossShockwave(chunk, b, 0xf97316, 9.2, 12.0);
            this.sound.playExplosion();
            this.camShakeTrauma = Math.min(1, this.camShakeTrauma + 0.5);
          } else if (b.kind === 'cannonbelly') {
            fireSpread([-0.42, -0.21, 0, 0.21, 0.42]);
          } else if (b.kind === 'king_wipeout') {
            const dist = Math.max(0.1, Math.hypot(toPlayerX, toPlayerZ));
            b.body.velocity.set((toPlayerX / dist) * 10.5, 3.2, (toPlayerZ / dist) * 10.5);
            this.spawnBossShockwave(chunk, b, 0xa855f7, 11.5, 11.5);
            this.sound.playVehicleBoost();
          } else if (b.kind === 'frost_titan') {
            if (b.attackCount % 2 === 1) {
              fireSpread([-0.36, -0.12, 0.12, 0.36]);
            } else {
              this.spawnBossShockwave(chunk, b, 0x38bdf8, 13.5, 14.0);
              this.sound.playExplosion();
            }
          } else if (b.kind === 'turbo_bull') {
            const dist = Math.max(0.1, Math.hypot(toPlayerX, toPlayerZ));
            b.body.velocity.set((toPlayerX / dist) * 13.5, 2.8, (toPlayerZ / dist) * 13.5);
            this.spawnParticleBurst(
              b.body.position.x,
              b.arenaCenter.y + 1.0,
              b.body.position.z,
              18,
              [0xf97316, 0xfacc15, 0xef4444],
              10,
            );
            this.spawnBossShockwave(chunk, b, 0xf97316, 12.2, 12.0);
            this.sound.playVehicleBoost();
          } else {
            // 'hyper_dragon'
            fireSpread([-0.42, -0.2, 0, 0.2, 0.42]);
            this.spawnBossShockwave(chunk, b, 0x10b981, 14.2, 14.5);
            this.sound.playExplosion();
          }
        }
      } else if (b.aiPhase === 'attack') {
        if (b.phaseTimer <= 0) {
          if (b.attackCount % 2 === 0) {
            b.aiPhase = 'stunned';
            b.phaseTimer = 1.85;
          } else {
            b.aiPhase = 'idle';
            b.phaseTimer = 1.05;
          }
        }
      } else if (b.aiPhase === 'stunned') {
        if (b.phaseTimer <= 0) {
          b.aiPhase = 'idle';
          b.phaseTimer = 1.1;
        }
      }

      // Sync all articulated boss part meshes to their dynamic physics bodies
      this.syncBossMeshes(b);
    }
  }

  private stepPropsAndCollectibles(simDt: number): void {
    const playerPos = this.ragdoll.getPosition(_vec3A);

    for (const chunk of this.activeChunks) {
      // Sync vehicles & spinning wheels (signed speed matches forward/reverse spin)
      for (const v of chunk.vehicles) {
        v.mesh.position.set(v.body.position.x, v.body.position.y, v.body.position.z);
        v.mesh.quaternion.set(
          v.body.quaternion.x,
          v.body.quaternion.y,
          v.body.quaternion.z,
          v.body.quaternion.w,
        );
        _vQuat.set(v.body.quaternion.x, v.body.quaternion.y, v.body.quaternion.z, v.body.quaternion.w);
        _vec3B.set(0, 0, -1).applyQuaternion(_vQuat);
        const signedSpd = v.body.velocity.x * _vec3B.x + v.body.velocity.z * _vec3B.z;
        for (const w of v.wheels) {
          w.rotation.x -= signedSpd * simDt * 2.5;
        }
      }

      // Sync dynamic props & cart wheels
      for (const prop of chunk.props) {
        if (prop.exploded) continue;
        if (prop.ttl !== undefined) {
          prop.ttl -= simDt;
          if (prop.ttl <= 0) {
            prop.exploded = true;
            this.world.removeBody(prop.body);
            prop.mesh.visible = false;
            continue;
          }
        }
        prop.mesh.position.set(prop.body.position.x, prop.body.position.y, prop.body.position.z);
        prop.mesh.quaternion.set(
          prop.body.quaternion.x,
          prop.body.quaternion.y,
          prop.body.quaternion.z,
          prop.body.quaternion.w,
        );
        if (prop.wheels) {
          const spd = Math.hypot(prop.body.velocity.x, prop.body.velocity.z);
          for (const w of prop.wheels) {
            w.rotation.x -= spd * simDt * 2.2;
          }
        }
      }

      // Collectibles (with Turbo Fox Coin & Power-Up Magnet!)
      for (const item of chunk.collectibles) {
        if (item.collected) continue;
        item.mesh.rotation.y += simDt * 2.6;

        if (this.friendId === 'turbo_fox' && item.kind !== 'heart') {
          const dMag = playerPos.distanceTo(item.pos);
          if (dMag < 7.5 && dMag > 0.05) {
            item.pos.lerp(playerPos, 1 - Math.exp(-9.5 * simDt));
            item.mesh.position.x = item.pos.x;
            item.mesh.position.z = item.pos.z;
          }
        }

        item.mesh.position.y = item.pos.y + Math.sin(this.simTime * 3.5 + item.pos.z) * 0.16;

        const dist = playerPos.distanceTo(item.mesh.position);
        if (dist < 1.45 * this.ragdoll.currentScale) {
          item.collected = true;
          item.mesh.visible = false;
          if (item.kind === 'coin') {
            this.runCoins += 2;
            this.totalCoins += 2;
            this.sound.playCoin();
            this.spawnParticleBurst(item.pos.x, item.pos.y, item.pos.z, 8, [0xfacc15, 0xffffff], 5);
          } else if (item.kind === 'heart') {
            this.hearts = Math.min(this.maxHearts, this.hearts + 1);
            this.sound.playPowerUp();
            this.showBanner('Extra Heart!');
            this.spawnParticleBurst(item.pos.x, item.pos.y, item.pos.z, 12, [0xf43f5e, 0xffffff], 6);
          } else if (item.kind === 'powerup' && item.powerUpType) {
            this.activatePowerUp(item.powerUpType);
          }
          this.emitHud();
        }
      }

      // Checkpoint activation
      const gate = chunk.checkpointGate;
      if (gate && !gate.activated && playerPos.z <= gate.z + 2.5) {
        gate.activated = true;
        this.checkpointsPassed++;
        this.runCoins += 5;
        this.totalCoins += 5;
        this.respawnPoint.copy(gate.respawnPos);
        gate.flagMat.color.setHex(0xfacc15);
        this.sound.playCheckpoint();
        this.showBanner(`Checkpoint ${this.checkpointsPassed}!`);
        this.spawnParticleBurst(
          gate.respawnPos.x,
          gate.respawnPos.y + 2,
          gate.respawnPos.z,
          24,
          [0xfacc15, 0x10b981, 0x38bdf8, 0xffffff],
          10,
        );
        this.emitHud();
      }
    }
  }

  private activatePowerUp(type: PowerUpType): void {
    const meta = POWERUP_META[type];
    this.activePowerUp = {
      type,
      label: meta.label,
      remaining: meta.duration,
      duration: meta.duration,
      colorHex: meta.colorHex,
    };

    // Reset gravity & scale first before applying new modifier
    this.world.gravity.set(0, this.getBaseGravityY(), 0);
    this.ragdoll.setScale(1);

    if (type === 'low_grav') {
      this.world.gravity.set(0, -11.5, 0);
    } else if (type === 'giant') {
      this.ragdoll.setScale(1.55);
    } else if (type === 'mini') {
      this.ragdoll.setScale(0.62);
    }

    this.sound.playPowerUp();
    this.showBanner(`${meta.label} Active!`);
    const p = this.ragdoll.getPosition(_vec3A);
    this.spawnParticleBurst(p.x, p.y + 0.8, p.z, 16, [meta.colorNum, 0xffffff], 8);
  }

  private handleVoidFall(): void {
    this.hearts--;
    this.sound.playBoneImpact(14);
    if (this.hearts <= 0) {
      this.phase = 'gameover';
      this.sound.stopMusic();
      this.onRunEnd({
        distance: Math.round(this.maxZReached),
        checkpoints: this.checkpointsPassed,
        runCoins: this.runCoins,
        peakWipeoutImpact: this.peakWipeoutImpact,
      });
      this.emitHud();
    } else {
      this.ragdoll.resetPose(this.respawnPoint.x, this.respawnPoint.y, this.respawnPoint.z);
      this.invulnTimer = 1.5;
      this.showBanner('Respawned at Checkpoint');
      this.emitHud();
    }
  }

  private showBanner(text: string): void {
    this.bannerText = text;
    this.bannerTimer = 2.0;
  }

  private updateContactShadow(): void {
    const p = this.ragdoll.getPosition(_vec3A);
    if (this.ragdoll.grounded) {
      this.contactShadow.visible = true;
      this.contactShadow.position.set(p.x, this.ragdoll.groundY + 0.02, p.z);
      const heightRatio = Math.max(0.35, 1 - Math.abs(p.y - this.ragdoll.groundY) * 0.25);
      this.contactShadow.scale.setScalar(this.ragdoll.currentScale * heightRatio);
    } else {
      this.contactShadow.visible = false;
    }
  }

  private updateTrail(dt: number): void {
    const speed = this.ragdoll.getSpeed();
    if (speed < 3.2) return;
    this.trailTimer += dt;
    if (this.trailTimer < 0.045) return;
    this.trailTimer = 0;

    const trail = getTrailDef(this.trailId);
    const p = this.ragdoll.getPosition(_vec3A);
    this.spawnParticleBurst(
      p.x,
      p.y - 0.15,
      p.z,
      1,
      trail.colors,
      1.6,
      2,
      0.75 * this.ragdoll.currentScale,
    );
  }

  private updateParticles(dt: number): void {
    let anyChanged = false;
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyChanged = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _dummy.position.set(0, -999, 0);
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rot += p.rotSpeed * dt;

      const s = p.size * (p.life / p.maxLife);
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(p.rot, p.rot * 0.7, 0);
      _dummy.scale.setScalar(s);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
      this.particleMesh.setColorAt(i, p.color);
    }
    if (anyChanged) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) {
        this.particleMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  private updateThirdPersonCamera(dt: number): void {
    // Gently auto-follow behind the vehicle's heading while driving (unless user is dragging orbit)
    if (this.ragdoll.seatedVehicle && !this.pointerDragging) {
      const vq = this.ragdoll.seatedVehicle.body.quaternion;
      _vQuat.set(vq.x, vq.y, vq.z, vq.w);
      _vec3C.set(0, 0, -1).applyQuaternion(_vQuat);
      const targetYaw = Math.atan2(-_vec3C.x, -_vec3C.z);
      let diff = targetYaw - this.camYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.camYaw += diff * (1 - Math.exp(-3.8 * dt));
    }

    if (this.firstPerson) {
      const headPos = this.ragdoll.parts.head.body.position;
      const scale = this.ragdoll.currentScale;
      const cosP = Math.cos(this.camPitch);
      const fwdX = -Math.sin(this.camYaw) * cosP;
      const fwdY = -Math.sin(this.camPitch);
      const fwdZ = -Math.cos(this.camYaw) * cosP;

      const eyeX = headPos.x - Math.sin(this.camYaw) * 0.15 * scale;
      const eyeY = headPos.y + 0.06 * scale;
      const eyeZ = headPos.z - Math.cos(this.camYaw) * 0.15 * scale;
      _vec3C.set(eyeX, eyeY, eyeZ);

      this.camCurrentPos.lerp(_vec3C, 1 - Math.exp(-26 * dt));
      this.camera.position.copy(this.camCurrentPos);

      if (this.camShakeTrauma > 0.01) {
        const shake = this.camShakeTrauma * this.camShakeTrauma * 0.25;
        this.camera.position.x += (Math.random() - 0.5) * shake;
        this.camera.position.y += (Math.random() - 0.5) * shake;
      }

      const targetFov = this.slowMoActive ? 60 : Math.min(84, 72 + this.ragdoll.getSpeed() * 0.4);
      if (Math.abs(this.camera.fov - targetFov) > 0.1) {
        this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-8 * dt));
        this.camera.updateProjectionMatrix();
      }

      this.camCurrentTarget.set(
        this.camCurrentPos.x + fwdX * 12,
        this.camCurrentPos.y + fwdY * 12,
        this.camCurrentPos.z + fwdZ * 12,
      );
      this.camera.lookAt(this.camCurrentTarget);
      return;
    }

    const playerPos = this.ragdoll.getPosition(_vec3A);
    const desiredTarget = _vec3B.set(playerPos.x, playerPos.y + 0.9 * this.ragdoll.currentScale, playerPos.z);

    // Desired orbital camera offset
    const effectiveDist = this.ragdoll.seatedVehicle ? this.camDistance * 1.12 : this.camDistance;
    const horizDist = Math.cos(this.camPitch) * effectiveDist;
    const vertDist = Math.sin(this.camPitch) * effectiveDist + 1.1;
    const desiredCamPos = _vec3C.set(
      desiredTarget.x + Math.sin(this.camYaw) * horizDist,
      desiredTarget.y + vertDist,
      desiredTarget.z + Math.cos(this.camYaw) * horizDist,
    );

    // Collision-aware pull-in against platform geometry
    _rayDir.copy(desiredCamPos).sub(desiredTarget);
    const maxRayLen = _rayDir.length();
    if (maxRayLen > 0.2) {
      _rayDir.divideScalar(maxRayLen);
      _raycaster.set(desiredTarget, _rayDir);
      _raycaster.far = maxRayLen;
      // Collect active platform meshes
      const colliders: THREE.Object3D[] = [];
      for (const c of this.activeChunks) {
        for (const obj of c.cameraColliders) colliders.push(obj);
      }
      const hits = _raycaster.intersectObjects(colliders, false);
      if (hits.length > 0 && hits[0].distance > 1.2) {
        desiredCamPos.copy(desiredTarget).addScaledVector(_rayDir, hits[0].distance - 0.35);
      }
    }

    const dampK = 1 - Math.exp(-10 * dt);
    this.camCurrentPos.lerp(desiredCamPos, dampK);
    this.camCurrentTarget.lerp(desiredTarget, 1 - Math.exp(-14 * dt));

    this.camera.position.copy(this.camCurrentPos);

    // Trauma camera shake & dynamic FOV kick
    if (this.camShakeTrauma > 0.01) {
      const shake = this.camShakeTrauma * this.camShakeTrauma * 0.45;
      this.camera.position.x += (Math.random() - 0.5) * shake;
      this.camera.position.y += (Math.random() - 0.5) * shake;
    }

    const targetFov = this.slowMoActive ? 54 : Math.min(72, 60 + this.ragdoll.getSpeed() * 0.45);
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-6 * dt));
      this.camera.updateProjectionMatrix();
    }

    this.camera.lookAt(this.camCurrentTarget);
  }

  private getActiveBossHud(): BossHudState | null {
    const playerPos = this.ragdoll.getPosition(_vec3A);
    for (const c of this.activeChunks) {
      const b = c.boss;
      if (!b || b.defeated) continue;
      if (playerPos.z < c.blueprint.zStart + 2 && playerPos.z > c.blueprint.zEnd - 4) {
        return {
          name: b.name,
          subtitle: b.subtitle,
          hp: b.hp,
          maxHp: b.maxHp,
          stunned: b.aiPhase === 'stunned',
          ragdolling: b.ragdollTimer > 0,
        };
      }
    }
    return null;
  }

  private getGrabPrompt(): string | null {
    if (this.ragdoll.isClinging) return 'Hanging On! [Space] Climb Up · [E / F] Drop';
    if (this.ragdoll.seatedVehicle) return 'WASD Drive · [Space] Boost Hop · [E] Exit · [F] Eject';
    if (this.ragdoll.grabbedBody) return 'Throw [E / Click]';
    if (this.ragdoll.isLimp) return null;
    const p = this.ragdoll.parts.pelvis.body.position;
    for (const c of this.activeChunks) {
      if (c.boss && !c.boss.defeated && (c.boss.ragdollTimer > 0 || c.boss.aiPhase === 'stunned')) {
        const db = Math.hypot(
          c.boss.body.position.x - p.x,
          c.boss.body.position.y - p.y,
          c.boss.body.position.z - p.z,
        );
        if (db < 3.6 * this.ragdoll.currentScale) {
          return `Grab ${c.boss.name} [E]`;
        }
      }
      for (const v of c.vehicles) {
        const d = Math.hypot(v.body.position.x - p.x, v.body.position.y - p.y, v.body.position.z - p.z);
        if (d < 3.0 * this.ragdoll.currentScale) {
          const name =
            v.kind === 'kart' ? 'Turbo Kart' : v.kind === 'buggy' ? 'Monster Buggy' : 'Jet Sled';
          return `Drive ${name} [E]`;
        }
      }
      for (const prop of c.props) {
        if (prop.exploded || prop.kind === 'cannonball') continue;
        const d = Math.hypot(
          prop.body.position.x - p.x,
          prop.body.position.y - p.y,
          prop.body.position.z - p.z,
        );
        if (d < 2.6 * this.ragdoll.currentScale) {
          const label = prop.kind === 'barrel' ? 'Barrel' : prop.kind === 'cart' ? 'Cart' : 'Crate';
          return `Grab ${label} [E]`;
        }
      }
    }
    return null;
  }

  private emitHud(): void {
    this.onHudUpdate({
      phase: this.phase,
      distance: Math.round(this.maxZReached),
      checkpoints: this.checkpointsPassed,
      runCoins: this.runCoins,
      totalCoins: this.totalCoins,
      hearts: this.hearts,
      maxHearts: this.maxHearts,
      isLimp: this.ragdoll.isLimp,
      isClinging: this.ragdoll.isClinging,
      isSlowMo: this.slowMoActive,
      isFirstPerson: this.firstPerson,
      slowMoEnergy: Math.round(this.slowMoEnergy),
      isGrabbing: Boolean(this.ragdoll.grabbedBody),
      drivingVehicle: this.ragdoll.seatedVehicle?.kind ?? null,
      grabPrompt: this.getGrabPrompt(),
      isReplayActive: this.replay.isPlaying,
      hasReplayClip: this.replay.hasClip(),
      replayProgress: 0,
      peakWipeoutImpact: this.peakWipeoutImpact,
      activePowerUp: this.activePowerUp ? { ...this.activePowerUp } : null,
      boss: this.getActiveBossHud(),
      buddyStatus: this.buddyStatus,
      bannerText: this.bannerText,
      bestDistance: Math.max(this.bestDistance, Math.round(this.maxZReached)),
      bestCheckpoints: Math.max(this.bestCheckpoints, this.checkpointsPassed),
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('wheel', this.handleWheel);
    dom.removeEventListener('contextmenu', this.preventContext);

    for (const c of this.activeChunks) this.disposeChunk(c);
    this.scene.remove(this.buddy.mesh);
    this.scene.remove(this.buddy.beamMesh);
    this.ragdoll.dispose();
    this.textures.dispose();
    this.crateGeo.dispose();
    this.crateMat.dispose();
    this.barrelBodyGeo.dispose();
    this.barrelRingGeo.dispose();
    this.barrelMat.dispose();
    this.barrelHazardMat.dispose();
    this.glassMat.dispose();
    this.safeMat.dispose();
    this.checkpointMat.dispose();
    this.hazardStripeMat.dispose();
    this.iceMat.dispose();
    this.trampolineMat.dispose();
    this.woodBridgeMat.dispose();

    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
